import { query, queryOne, exec } from "@/lib/db";
import { fullName } from "@/lib/utils";
import { getInvitationByToken, getGroupByRsvpToken } from "@/lib/models/invitees";
import { getEventById } from "@/lib/models/events";
import { getTicketingSummary } from "@/lib/models/ticketing";
import { hasLevel, type Permissions } from "@/lib/team-access";
import { listPickupItems, loadPickupGuests, listCollections, computeEntries, type PickupEntry } from "@/lib/models/pickups";

/** Guest check-in: invitees.checked_in_at / checked_in_by, written from the Check-in tab or a support
 * team's no-login check-in link. Who can see tables and balances follows the viewer's own Seating /
 * Tickets access, so a door team without Tickets access never sees what anyone owes. */

type RsvpStatus = "attending" | "declined" | "maybe";

export interface CheckinGuest {
  id: string;
  name: string;
  groupId: string | null;
  groupName: string | null;
  clone: string | null;
  status: RsvpStatus | null;
  partySize: number;            // attending: their party (min 1); anyone else: 1
  checkedInAt: string | null;
  checkedInBy: string | null;
  table: string | null;         // only with Seating access
  balanceCents: number | null;  // their party's balance (household if grouped) — only with Tickets access
}

export interface CheckinData {
  eventName: string;
  guests: CheckinGuest[];
  shows: { tables: boolean; balances: boolean };
  canCheckIn: boolean;
  /** Items to hand out (Overview → Pickups): per-guest entries by invitee id, per-household entries
   * by party key (group id, or the invitee id when ungrouped). Null when the event has none. */
  pickups: { byGuest: Record<string, PickupEntry[]>; byParty: Record<string, PickupEntry[]> } | null;
}

export async function loadCheckin(eventId: string, assemblyId: string | null, perms: Permissions): Promise<CheckinData> {
  const event = (await getEventById(eventId))!;
  const tables = hasLevel(perms, "seating", "view");
  const balances = hasLevel(perms, "tickets", "view") && !!event.ticketing_enabled;
  const rows = await query<{
    id: string; first_name: string; last_name: string; group_id: string | null; group_name: string | null; clone: string | null;
    checked_in_at: string | null; checked_in_by: string | null; rsvp_status: RsvpStatus | null; num_attending: number | null; table_label: string | null;
  }>(
    `SELECT iv.id, iv.first_name, iv.last_name, iv.group_id, g.name as group_name, a.name as clone,
       iv.checked_in_at, iv.checked_in_by, lr.rsvp_status, lr.num_attending, t.label as table_label
     FROM invitees iv
     LEFT JOIN groups g ON g.id = iv.group_id
     LEFT JOIN assemblies a ON a.id = iv.assembly_id
     LEFT JOIN seating_assignments sa ON sa.invitee_id = iv.id
     LEFT JOIN seating_items t ON t.id = sa.table_id
     LEFT JOIN LATERAL (
       SELECT r.rsvp_status, r.num_attending FROM rsvp_responses r JOIN invitations i ON i.id = r.invitation_id
       WHERE i.invitee_id = iv.id ORDER BY r.responded_at DESC LIMIT 1
     ) lr ON true
     WHERE iv.event_id = ? AND iv.active = 1 ${assemblyId ? "AND iv.assembly_id = ?" : ""}
     ORDER BY lower(iv.first_name), lower(iv.last_name)`,
    assemblyId ? [eventId, assemblyId] : [eventId]
  );

  let balanceOf: (id: string, groupId: string | null) => number | null = () => null;
  if (balances) {
    const summary = await getTicketingSummary(eventId, assemblyId);
    if (summary.fieldLabel) {
      const byGroup = new Map(summary.groups.map((g) => [g.groupId, g.balanceCents]));
      const byInvitee = new Map(summary.invitees.map((i) => [i.inviteeId, i.balanceCents]));
      balanceOf = (id, groupId) => (groupId && byGroup.has(groupId) ? byGroup.get(groupId)! : byInvitee.get(id) ?? null);
    }
  }

  const items = await listPickupItems(eventId, { activeOnly: true });
  let pickups: CheckinData["pickups"] = null;
  if (items.length) {
    const [pg, collections] = await Promise.all([loadPickupGuests(eventId, assemblyId), listCollections(eventId)]);
    const { byGuest, byParty } = computeEntries(items, pg, collections);
    pickups = { byGuest: Object.fromEntries(byGuest), byParty: Object.fromEntries(byParty) };
  }

  return {
    eventName: event.name,
    pickups,
    shows: { tables, balances },
    canCheckIn: hasLevel(perms, "checkin", "edit"),
    guests: rows.map((r) => ({
      id: r.id,
      name: fullName(r.first_name, r.last_name),
      groupId: r.group_id,
      groupName: r.group_name,
      clone: r.clone,
      status: r.rsvp_status,
      partySize: r.rsvp_status === "attending" ? Math.max(1, Number(r.num_attending) || 1) : 1,
      checkedInAt: r.checked_in_at,
      checkedInBy: r.checked_in_by,
      table: tables ? r.table_label : null,
      balanceCents: balances ? balanceOf(r.id, r.group_id) : null,
    })),
  };
}

/** Check guests in (keeping the first arrival time if they already were) or undo it. Only this
 * event's active invitees — and, for a clone planner, only their clone's — are touched; returns the
 * ids actually changed. */
export async function setCheckedIn(eventId: string, ids: string[], on: boolean, actor: string, assemblyId: string | null): Promise<string[]> {
  const unique = Array.from(new Set(ids.filter((x) => typeof x === "string"))).slice(0, 500);
  if (unique.length === 0) return [];
  const marks = unique.map(() => "?").join(", ");
  const scope = assemblyId ? " AND assembly_id = ?" : "";
  const where = `event_id = ? AND active = 1 AND id IN (${marks})${scope}`;
  const args = [eventId, ...unique, ...(assemblyId ? [assemblyId] : [])];
  const changed = await query<{ id: string }>(
    on
      ? `UPDATE invitees SET checked_in_at = ?, checked_in_by = ? WHERE ${where} AND checked_in_at IS NULL RETURNING id`
      : `UPDATE invitees SET checked_in_at = NULL, checked_in_by = NULL WHERE ${where} AND checked_in_at IS NOT NULL RETURNING id`,
    on ? [new Date().toISOString(), actor, ...args] : args
  );
  return changed.map((r) => r.id);
}

export class ScanError extends Error {}

/** A scanned QR code is the guest's own invitation link (/r/<token>) or their household's
 * (/g/<token>) — see the check-in card on guest pages. Returns whom it points at; the check-in
 * screen then shows that person or household so the door can confirm before checking in. */
export async function resolveScan(eventId: string, code: string, assemblyId: string | null): Promise<{ inviteeId: string | null; groupId: string | null }> {
  const text = String(code || "").trim();
  let kind: "r" | "g" | null = null;
  let token = "";
  const m = text.match(/\/(r|g)\/([A-Za-z0-9_-]{8,})/);
  if (m) { kind = m[1] as "r" | "g"; token = m[2]; }
  else if (/^[A-Za-z0-9_-]{8,}$/.test(text)) token = text;
  if (!token) throw new ScanError("That isn't an InvitEaz invitation code.");

  if (kind !== "g") {
    const inv = await getInvitationByToken(token);
    if (inv) {
      if (inv.event_id !== eventId) throw new ScanError("This invitation is for a different event.");
      if (!inv.invitee || !inv.invitee.active) throw new ScanError("This guest is no longer on the guest list.");
      if (assemblyId && inv.invitee.assembly_id !== assemblyId) throw new ScanError("This guest belongs to another clone.");
      return { inviteeId: inv.invitee.id, groupId: inv.invitee.group_id };
    }
  }
  if (kind !== "r") {
    const group = await getGroupByRsvpToken(token);
    if (group) {
      if (group.event_id !== eventId) throw new ScanError("This invitation is for a different event.");
      if (assemblyId && group.assembly_id !== assemblyId) throw new ScanError("This household belongs to another clone.");
      return { inviteeId: null, groupId: group.id };
    }
  }
  throw new ScanError("We couldn't find this invitation. Search for the guest by name instead.");
}

/** What a guest page shows in its Check-in block: the code to scan, whether they're already in, and
 * what they'll pick up at the door (Pickups items shown to guests — see guestPickupsFor). */
export async function guestCheckinFor(eventId: string, path: string, inviteeIds: string[], householdIds: string[]):
  Promise<{ path: string; checkedIn: boolean; pickups: { name: string; qty: number; collected: boolean }[] } | null> {
  if (inviteeIds.length === 0) return null;
  const { guestPickupsFor } = await import("@/lib/models/pickups");
  const pickups = await guestPickupsFor(eventId, householdIds.length ? householdIds : inviteeIds, inviteeIds);
  const marks = inviteeIds.map(() => "?").join(", ");
  const row = await queryOne<{ n: number; arrived: number }>(
    `SELECT COUNT(*)::int as n, COUNT(checked_in_at)::int as arrived FROM invitees WHERE id IN (${marks}) AND active = 1`,
    inviteeIds
  );
  return { path, checkedIn: !!row && row.n > 0 && row.arrived >= row.n, pickups };
}
