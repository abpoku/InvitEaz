import { query, queryOne, exec } from "@/lib/db";
import { newId } from "@/lib/utils";
import { getEventById } from "@/lib/models/events";
import { getTicketingSummary } from "@/lib/models/ticketing";
import {
  CLONE_FIELD, guestEntitlement, householdEntitlement, normalizePickupRule,
  type PickupGuest, type PickupLine, type PickupRule,
} from "@/lib/pickups";

/** Pickups (Overview → Pickups): items guests collect at check-in, how many each gets, and what was
 * handed out. Quantities always come from lib/pickups.ts so the card, the door and the guest page
 * agree. */

export interface PickupItem { id: string; name: string; description: string | null; rule: PickupRule; active: boolean; orderIndex: number }

export async function listPickupItems(eventId: string, { activeOnly = false } = {}): Promise<PickupItem[]> {
  const rows = await query<{ id: string; name: string; description: string | null; rule: string; active: number; order_index: number }>(
    `SELECT id, name, description, rule, active, order_index FROM pickup_items WHERE event_id = ? ${activeOnly ? "AND active = 1" : ""} ORDER BY order_index, created_at`,
    [eventId]
  );
  return rows.map((r) => ({ id: r.id, name: r.name, description: r.description, rule: normalizePickupRule(r.rule), active: !!r.active, orderIndex: r.order_index }));
}

export async function getPickupItem(id: string) {
  return queryOne<{ id: string; event_id: string; name: string }>("SELECT id, event_id, name FROM pickup_items WHERE id = ?", [id]);
}

export async function countPickupItems(eventId: string): Promise<number> {
  const r = await queryOne<{ n: number }>("SELECT COUNT(*)::int as n FROM pickup_items WHERE event_id = ?", [eventId]);
  return Number(r?.n || 0);
}

export async function createPickupItem(eventId: string, input: { name: string; description: string | null; rule: PickupRule }): Promise<string> {
  const id = newId("pick");
  const next = await queryOne<{ n: number }>("SELECT COALESCE(MAX(order_index), -1)::int + 1 as n FROM pickup_items WHERE event_id = ?", [eventId]);
  await exec("INSERT INTO pickup_items (id, event_id, name, description, rule, order_index) VALUES (?, ?, ?, ?, ?, ?)",
    [id, eventId, input.name, input.description, JSON.stringify(input.rule), Number(next?.n || 0)]);
  return id;
}

export async function updatePickupItem(id: string, patch: { name?: string; description?: string | null; rule?: PickupRule; active?: boolean }) {
  if (patch.name !== undefined) await exec("UPDATE pickup_items SET name = ? WHERE id = ?", [patch.name, id]);
  if (patch.description !== undefined) await exec("UPDATE pickup_items SET description = ? WHERE id = ?", [patch.description, id]);
  if (patch.rule !== undefined) await exec("UPDATE pickup_items SET rule = ? WHERE id = ?", [JSON.stringify(patch.rule), id]);
  if (patch.active !== undefined) await exec("UPDATE pickup_items SET active = ? WHERE id = ?", [patch.active ? 1 : 0, id]);
}

/** Move an item one place up or down (swaps order with its neighbour). */
export async function movePickupItem(eventId: string, id: string, dir: -1 | 1) {
  const items = await listPickupItems(eventId);
  const i = items.findIndex((x) => x.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= items.length) return;
  const order = items.map((x) => x.id);
  [order[i], order[j]] = [order[j], order[i]];
  for (let k = 0; k < order.length; k++) await exec("UPDATE pickup_items SET order_index = ? WHERE id = ?", [k, order[k]]);
}

export async function deletePickupItem(id: string) {
  await exec("DELETE FROM pickup_items WHERE id = ?", [id]);
}

// ---------- who gets what ----------

function parseCustom(raw: string | null): Record<string, string> {
  if (!raw) return {};
  try {
    const p = JSON.parse(raw);
    if (!p || typeof p !== "object" || Array.isArray(p)) return {};
    return Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v == null ? "" : String(v)]));
  } catch { return {}; }
}

/** Every active invitee (optionally one clone's) as a PickupGuest. `paid` is their party's ticket
 * balance settled — household balance if grouped, own otherwise — or null when ticketing is off. */
export async function loadPickupGuests(eventId: string, assemblyId: string | null, inviteeIds?: string[]): Promise<PickupGuest[]> {
  const event = await getEventById(eventId);
  if (!event) return [];
  const ids = inviteeIds?.length ? inviteeIds : null;
  const rows = await query<{ id: string; group_id: string | null; assembly_id: string | null; is_adult: number; custom_fields: string | null; rsvp_status: PickupGuest["status"]; num_attending: number | null }>(
    `SELECT iv.id, iv.group_id, iv.assembly_id, iv.is_adult, iv.custom_fields, lr.rsvp_status, lr.num_attending
     FROM invitees iv
     LEFT JOIN LATERAL (
       SELECT r.rsvp_status, r.num_attending FROM rsvp_responses r JOIN invitations i ON i.id = r.invitation_id
       WHERE i.invitee_id = iv.id ORDER BY r.responded_at DESC LIMIT 1
     ) lr ON true
     WHERE iv.event_id = ? AND iv.active = 1 ${assemblyId ? "AND iv.assembly_id = ?" : ""} ${ids ? `AND iv.id IN (${ids.map(() => "?").join(", ")})` : ""}`,
    [eventId, ...(assemblyId ? [assemblyId] : []), ...(ids || [])]
  );

  let paidOf: (id: string, groupId: string | null) => boolean | null = () => null;
  if (event.ticketing_enabled) {
    const summary = await getTicketingSummary(eventId, null);
    if (summary.fieldLabel) {
      const byGroup = new Map(summary.groups.map((g) => [g.groupId, g.balanceCents]));
      const byInvitee = new Map(summary.invitees.map((i) => [i.inviteeId, i.balanceCents]));
      paidOf = (id, groupId) => {
        const bal = groupId && byGroup.has(groupId) ? byGroup.get(groupId)! : byInvitee.get(id);
        return bal === undefined ? null : bal <= 0;
      };
    }
  }

  return rows.map((r) => ({
    id: r.id,
    groupId: r.group_id,
    values: { ...parseCustom(r.custom_fields), is_adult: r.is_adult ? "Adult" : "Child", [CLONE_FIELD]: r.assembly_id || "" },
    status: r.rsvp_status,
    partySize: Math.max(1, Number(r.num_attending) || 1),
    paid: paidOf(r.id, r.group_id),
  }));
}

export interface Collection { itemId: string; inviteeId: string | null; groupId: string | null; quantity: number; collectedAt: string; collectedBy: string | null }

export async function listCollections(eventId: string): Promise<Collection[]> {
  const rows = await query<{ item_id: string; invitee_id: string | null; group_id: string | null; quantity: number; collected_at: string; collected_by: string | null }>(
    "SELECT item_id, invitee_id, group_id, quantity, collected_at, collected_by FROM pickup_collections WHERE event_id = ?",
    [eventId]
  );
  return rows.map((r) => ({ itemId: r.item_id, inviteeId: r.invitee_id, groupId: r.group_id, quantity: Number(r.quantity), collectedAt: r.collected_at, collectedBy: r.collected_by }));
}

/** One line on the door's list: an item a guest (per-guest) or party (per-household) gets. */
export interface PickupEntry {
  itemId: string;
  name: string;
  per: "guest" | "household";
  target: { inviteeId: string } | { groupId: string };
  qty: number;
  held: boolean;
  reason: string | null;
  collected: { quantity: number; at: string; by: string | null } | null;
}

/** Party key = group id, or the invitee's own id when ungrouped (a party of one). */
export const partyKeyOf = (g: { id: string; groupId: string | null }) => g.groupId || g.id;

/** Everything owed out: per-guest entries keyed by invitee, per-household entries keyed by party. Only
 * quantities above zero (or already collected) are included. */
export function computeEntries(items: PickupItem[], guests: PickupGuest[], collections: Collection[]) {
  const collected = new Map<string, Collection>();
  for (const c of collections) collected.set(`${c.itemId}:${c.inviteeId ? `i:${c.inviteeId}` : `g:${c.groupId}`}`, c);
  const byGuest = new Map<string, PickupEntry[]>();
  const byParty = new Map<string, PickupEntry[]>();
  const parties = new Map<string, PickupGuest[]>();
  for (const g of guests) {
    const k = partyKeyOf(g);
    parties.set(k, [...(parties.get(k) || []), g]);
  }
  const push = (map: Map<string, PickupEntry[]>, key: string, e: PickupEntry) => map.set(key, [...(map.get(key) || []), e]);
  const col = (c: Collection | undefined) => (c ? { quantity: c.quantity, at: c.collectedAt, by: c.collectedBy } : null);

  for (const item of items) {
    if (!item.active) continue;
    if (item.rule.per === "guest") {
      for (const g of guests) {
        const line = guestEntitlement(item.rule, g);
        const c = collected.get(`${item.id}:i:${g.id}`);
        if (line.qty > 0 || c) push(byGuest, g.id, { itemId: item.id, name: item.name, per: "guest", target: { inviteeId: g.id }, ...line, collected: col(c) });
      }
    } else {
      for (const [key, members] of Array.from(parties.entries())) {
        const line = householdEntitlement(item.rule, members);
        const grouped = !!members[0].groupId;
        const c = collected.get(`${item.id}:${grouped ? `g:${key}` : `i:${key}`}`);
        if (line.qty > 0 || c) push(byParty, key, { itemId: item.id, name: item.name, per: "household", target: grouped ? { groupId: key } : { inviteeId: key }, ...line, collected: col(c) });
      }
    }
  }
  return { byGuest, byParty };
}

/** One row of an item's breakdown: how many guests/households it covers, how many people that is,
 * how many items they need, how many are held until paid and how many were handed out. */
export interface PickupTally { recipients: number; people: number; qty: number; held: number; handedOut: number }

export interface PickupTotals extends PickupTally {
  needed: number;
  /** Per part of the rule (condition index, -1 = everyone else), in rule order, including parts
   * nobody matches yet. Recipients here counts everyone that part applies to, even at 0 each. */
  byRule: ({ line: number } & PickupTally)[];
  /** Per clone (clone id, "" = no clone), only when the event has clones and someone needs the item. */
  byClone: ({ cloneId: string } & PickupTally)[];
}

const emptyTally = (): PickupTally => ({ recipients: 0, people: 0, qty: 0, held: 0, handedOut: 0 });

/** The Overview card's numbers per item: how many to prepare (everyone eligible today), for how
 * many guests/households, how many are held until paid, and how many have been handed out — overall,
 * by which part of the rule decided it, and by clone. Same quantities as computeEntries. */
export async function pickupTotals(eventId: string): Promise<Record<string, PickupTotals>> {
  const [items, guests, collections] = await Promise.all([listPickupItems(eventId), loadPickupGuests(eventId, null), listCollections(eventId)]);
  const collected = new Map<string, number>();
  for (const c of collections) collected.set(`${c.itemId}:${c.inviteeId ? `i:${c.inviteeId}` : `g:${c.groupId}`}`, c.quantity);
  const parties = new Map<string, PickupGuest[]>();
  for (const g of guests) parties.set(partyKeyOf(g), [...(parties.get(partyKeyOf(g)) || []), g]);
  const hasClones = guests.some((g) => g.values[CLONE_FIELD]);

  const out: Record<string, PickupTotals> = {};
  for (const item of items) {
    const total = emptyTally();
    const byRule = new Map<number, PickupTally>([...item.rule.conditions.map((_, i) => i), -1].map((i) => [i, emptyTally()]));
    const byClone = new Map<string, PickupTally>();
    const add = (line: PickupLine, cloneId: string, handed: number) => {
      if (line.people === 0 && handed === 0) return; // not eligible, nothing collected
      const ruleRow = byRule.get(line.ruleLine)!;
      const rows = [total, ruleRow];
      if (line.qty > 0 || handed > 0) {
        if (!byClone.has(cloneId)) byClone.set(cloneId, emptyTally());
        rows.push(byClone.get(cloneId)!);
      }
      for (const t of rows) {
        // The rule rows count everyone a part applies to (so "Child: 0 each" still shows its children);
        // the overall and clone rows count only those actually getting something.
        if (line.qty > 0 || (t === ruleRow && line.people > 0)) { t.recipients += 1; t.people += line.people; }
        t.qty += line.qty;
        t.held += line.held ? line.qty : 0;
        t.handedOut += handed;
      }
    };
    if (item.rule.per === "guest") {
      for (const g of guests) add(guestEntitlement(item.rule, g), g.values[CLONE_FIELD] || "", collected.get(`${item.id}:i:${g.id}`) || 0);
    } else {
      for (const [key, members] of Array.from(parties.entries())) {
        const grouped = !!members[0].groupId;
        add(householdEntitlement(item.rule, members), members[0].values[CLONE_FIELD] || "", collected.get(`${item.id}:${grouped ? `g:${key}` : `i:${key}`}`) || 0);
      }
    }
    out[item.id] = {
      ...total,
      needed: total.qty,
      byRule: Array.from(byRule.entries()).map(([line, t]) => ({ line, ...t })),
      byClone: hasClones ? Array.from(byClone.entries()).map(([cloneId, t]) => ({ cloneId, ...t })) : [],
    };
  }
  return out;
}

/** Record items as handed out (quantity = what they're entitled to right now) or undo that.
 * Re-derives everything on the server: an item they aren't owed, or one held until paid, is skipped. */
export async function setCollected(
  eventId: string,
  entries: { itemId: string; inviteeId?: string | null; groupId?: string | null }[],
  on: boolean,
  actor: string,
  assemblyId: string | null,
): Promise<number> {
  const [items, guests, collections] = await Promise.all([listPickupItems(eventId, { activeOnly: true }), loadPickupGuests(eventId, assemblyId), listCollections(eventId)]);
  const { byGuest, byParty } = computeEntries(items, guests, collections);
  let changed = 0;
  for (const e of entries.slice(0, 500)) {
    const list = e.groupId ? byParty.get(e.groupId) : [...(byGuest.get(e.inviteeId || "") || []), ...(byParty.get(e.inviteeId || "") || [])];
    const entry = list?.find((x) => x.itemId === e.itemId && ("groupId" in x.target ? x.target.groupId === e.groupId : x.target.inviteeId === e.inviteeId));
    if (!entry) continue; // not theirs, or out of this clone planner's scope
    const t = entry.target;
    const col = "groupId" in t ? "group_id" : "invitee_id";
    const id = "groupId" in t ? t.groupId : t.inviteeId;
    if (on) {
      if (entry.collected || entry.held || entry.qty <= 0) continue;
      await exec(
        `INSERT INTO pickup_collections (id, event_id, item_id, ${col}, quantity, collected_at, collected_by) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT DO NOTHING`,
        [newId("pkc"), eventId, entry.itemId, id, entry.qty, new Date().toISOString(), actor]
      );
      changed += 1;
    } else if (entry.collected) {
      await exec(`DELETE FROM pickup_collections WHERE item_id = ? AND ${col} = ?`, [entry.itemId, id]);
      changed += 1;
    }
  }
  return changed;
}

/** What a guest page lists under "At check-in you'll pick up": items marked visible to guests.
 * `householdIds` = everyone in their party (household items are worked out from all of them);
 * `ownIds` = whose per-guest items to count (just them on /r/, the whole household on /g/). */
export async function guestPickupsFor(eventId: string, householdIds: string[], ownIds: string[]): Promise<{ name: string; qty: number; collected: boolean }[]> {
  if (!householdIds.length) return [];
  const items = (await listPickupItems(eventId, { activeOnly: true })).filter((i) => i.rule.showToGuests);
  if (!items.length) return [];
  const [guests, collections] = await Promise.all([loadPickupGuests(eventId, null, householdIds), listCollections(eventId)]);
  const { byGuest, byParty } = computeEntries(items, guests, collections);
  const own = new Set(ownIds);
  const totals = new Map<string, { name: string; qty: number; collected: boolean }>();
  const mine = Array.from(byGuest.entries()).filter(([id]) => own.has(id)).flatMap(([, list]) => list);
  for (const e of [...mine, ...Array.from(byParty.values()).flat()]) {
    if (e.qty <= 0) continue;
    const t = totals.get(e.itemId) || { name: e.name, qty: 0, collected: true };
    t.qty += e.qty;
    t.collected = t.collected && !!e.collected;
    totals.set(e.itemId, t);
  }
  return items.filter((i) => totals.has(i.id)).map((i) => totals.get(i.id)!);
}

/** The fields a planner can build conditions from: adult/child, the ticket type (the ticket-linked
 * dropdown), other active dropdowns and checkboxes, the clone, and number fields (as a quantity
 * source only). */
export interface PickupFieldOption { key: string; label: string; kind: "choice" | "checkbox" | "number"; options: { value: string; label: string }[]; isTicket?: boolean }

export async function pickupFieldOptions(eventId: string): Promise<PickupFieldOption[]> {
  const [{ listInviteeFields }, { listAssemblies }] = await Promise.all([import("@/lib/models/invitee-fields"), import("@/lib/models/assemblies")]);
  const [event, fields, clones] = await Promise.all([getEventById(eventId), listInviteeFields(eventId), listAssemblies(eventId)]);
  const out: PickupFieldOption[] = [];
  const opts = (raw: string | null): string[] => { try { const a = JSON.parse(raw || "[]"); return Array.isArray(a) ? a.filter((x) => typeof x === "string") : []; } catch { return []; } };
  for (const f of fields) {
    if (!f.active) continue;
    if (f.key === "is_adult") out.push({ key: "is_adult", label: "Adult or child", kind: "choice", options: [{ value: "Adult", label: "Adult" }, { value: "Child", label: "Child" }] });
    else if (f.kind !== "custom") continue;
    else if (f.field_type === "dropdown") {
      const isTicket = !!event?.ticketing_enabled && event.ticket_field_id === f.id;
      out.push({ key: f.key, label: isTicket ? `${f.label} (ticket type)` : f.label, kind: "choice", options: opts(f.options_json).map((o) => ({ value: o, label: o })), isTicket });
    } else if (f.field_type === "checkbox") out.push({ key: f.key, label: f.label, kind: "checkbox", options: [{ value: "__ticked", label: "ticked" }, { value: "__not_ticked", label: "not ticked" }] });
    else if (f.field_type === "number") out.push({ key: f.key, label: f.label, kind: "number", options: [] });
  }
  if (clones.length) out.push({ key: CLONE_FIELD, label: "Clone", kind: "choice", options: clones.map((c) => ({ value: c.id, label: c.name })) });
  // Ticket type first: it's the most common reason to vary a quantity.
  return out.sort((a, b) => Number(!!b.isTicket) - Number(!!a.isTicket));
}
