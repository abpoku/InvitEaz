import { query, queryOne, exec } from "@/lib/db";
import { eventGuestAllowance, legacyPolicyFor, type GuestAllowanceMode } from "@/lib/guest-allowance";
import { newId, defaultRsvpDeadline, isPastDeadline, eventStartDateTime } from "@/lib/utils";

export type EventStatus = "draft" | "published" | "rsvp_closed" | "completed" | "cancelled";
export type LocationType = "physical" | "virtual" | "hybrid";
export type Visibility = "invite_only" | "public" | "hybrid";
export type GroupRsvpMode = "group" | "individual" | "primary_contact";
export type PlusOnePolicy = "none" | "one" | "multiple";
// "support" = a member of a support team (Overview → Support teams): access per feature from the team's
// permissions (lib/team-access.ts), never a rank on the owner/admin/viewer ladder.
export type Role = "owner" | "admin" | "viewer" | "lead_planner" | "co_planner" | "support";
export type InviteeNameFormat = "first_last" | "full";

/** lead_planner and co_planner are both scoped to one assembly (see event_members.assembly_id) —
 * everywhere access needs to be restricted to "this person's one clone", check this instead of
 * the individual role literals so a co_planner always gets identical scoping to a lead_planner. */
export function isCloneScopedRole(role: Role): boolean {
  return role === "lead_planner" || role === "co_planner";
}

export interface EventRow {
  id: string;
  owner_id: string;
  name: string;
  slug: string;
  description: string | null;
  event_date: string;
  event_time: string;
  end_time: string | null;
  location_type: LocationType;
  venue_name: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  country: string | null;
  meeting_url: string | null;
  meeting_instructions: string | null;
  image_url: string | null;
  organizer_name: string | null;
  organizer_contact: string | null;
  website: string | null;
  dress_code: string | null;
  instructions: string | null;
  rsvp_deadline: string | null;
  rsvp_deadline_is_custom: number;
  rsvp_reopened: number;
  status: EventStatus;
  visibility: Visibility;
  group_rsvp_mode: GroupRsvpMode;
  default_plus_one_policy: PlusOnePolicy;
  guest_allowance_mode: GuestAllowanceMode | null;
  guest_allowance_count: number | null;
  cancellation_message: string | null;
  theme: string;
  invitee_name_format: InviteeNameFormat;
  ticketing_enabled: number;
  ticket_field_id: string | null;
  donations_enabled: number;
  donations_label: string | null;
  donations_message_enabled: number;
  donations_message: string | null;
  seating_visible: number;
  program_outline: string | null;
  guest_page_layout: string | null;
  show_rsvp_deadline: number;
  created_at: string;
  updated_at: string;
}

export function computeEffectiveStatus(event: EventRow): EventStatus {
  if (event.status === "cancelled" || event.status === "draft") return event.status;
  const start = eventStartDateTime(event.event_date, event.event_time);
  if (new Date() > start) return "completed";
  if (!event.rsvp_reopened && isPastDeadline(event.rsvp_deadline)) return "rsvp_closed";
  return "published";
}

export async function createEvent(ownerId: string, input: {
  name: string;
  date: string;
  time: string;
  endTime?: string;
  description?: string;
  locationType: LocationType;
  venueName?: string;
  address?: string;
  city?: string;
  state?: string;
  zip?: string;
  country?: string;
  meetingUrl?: string;
  meetingInstructions?: string;
  organizerName?: string;
  organizerContact?: string;
  website?: string;
  dressCode?: string;
  instructions?: string;
  rsvpDeadline?: string;
  visibility?: Visibility;
  groupRsvpMode?: GroupRsvpMode;
  defaultPlusOnePolicy?: PlusOnePolicy;
  guestAllowanceMode?: GuestAllowanceMode;
  guestAllowanceCount?: number;
}): Promise<EventRow> {
  const id = newId("evt");
  const slug = await uniqueSlugFor(input.name, id);
  const deadline = input.rsvpDeadline || defaultRsvpDeadline(input.date, input.time);
  const isCustom = !!input.rsvpDeadline;
  // Explicit allowance wins; otherwise translate the legacy policy, so both columns always agree.
  const allowance = input.guestAllowanceMode
    ? eventGuestAllowance({ guest_allowance_mode: input.guestAllowanceMode, guest_allowance_count: input.guestAllowanceCount })
    : eventGuestAllowance({ default_plus_one_policy: input.defaultPlusOnePolicy || "none" });

  await exec(
    `INSERT INTO events (
      id, owner_id, name, slug, description, event_date, event_time, end_time,
      location_type, venue_name, address, city, state, zip, country,
      meeting_url, meeting_instructions, organizer_name, organizer_contact,
      website, dress_code, instructions, rsvp_deadline, rsvp_deadline_is_custom,
      status, visibility, group_rsvp_mode, default_plus_one_policy, guest_allowance_mode, guest_allowance_count
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      id, ownerId, input.name, slug, input.description || null, input.date, input.time, input.endTime || null,
      input.locationType, input.venueName || null, input.address || null, input.city || null, input.state || null,
      input.zip || null, input.country || null, input.meetingUrl || null, input.meetingInstructions || null,
      input.organizerName || null, input.organizerContact || null, input.website || null, input.dressCode || null,
      input.instructions || null, deadline, isCustom ? 1 : 0, "draft",
      input.visibility || "invite_only", input.groupRsvpMode || "primary_contact", legacyPolicyFor(allowance),
      allowance.mode, allowance.count,
    ]
  );

  await exec(
    `INSERT INTO event_members (id, event_id, user_id, invited_email, role, status) VALUES (?,?,?,?,?,?)`,
    [newId("mem"), id, ownerId, "", "owner", "active"]
  );

  return (await getEventById(id))!;
}

async function uniqueSlugFor(name: string, excludeId?: string): Promise<string> {
  const base = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 50) || "event";
  let slug = base;
  let n = 1;
  const exists = async (s: string) => {
    const row = await queryOne<{ id: string }>("SELECT id FROM events WHERE slug = ? AND id != ?", [s, excludeId || ""]);
    return !!row;
  };
  while (await exists(slug)) {
    n += 1;
    slug = `${base}-${n}`;
  }
  return slug;
}

export async function getEventById(id: string): Promise<EventRow | undefined> {
  return queryOne<EventRow>("SELECT * FROM events WHERE id = ?", [id]);
}

export async function getEventBySlug(slug: string): Promise<EventRow | undefined> {
  return queryOne<EventRow>("SELECT * FROM events WHERE slug = ?", [slug]);
}

export async function updateEvent(id: string, patch: Partial<EventRow>) {
  const allowed = [
    "name", "description", "event_date", "event_time", "end_time", "location_type", "venue_name",
    "address", "city", "state", "zip", "country", "meeting_url", "meeting_instructions", "image_url",
    "organizer_name", "organizer_contact", "website", "dress_code", "instructions", "rsvp_deadline",
    "rsvp_deadline_is_custom", "status", "visibility", "group_rsvp_mode", "default_plus_one_policy",
    "cancellation_message", "theme", "rsvp_reopened", "invitee_name_format",
    "ticketing_enabled", "ticket_field_id", "guest_allowance_mode", "guest_allowance_count",
    "donations_enabled", "donations_label", "donations_message_enabled", "donations_message",
    "seating_visible",
    "program_outline",
    "guest_page_layout",
    "show_rsvp_deadline",
  ];
  const keys = Object.keys(patch).filter((k) => allowed.includes(k));
  if (keys.length === 0) return;
  const setClause = keys.map((k) => `${k} = ?`).join(", ");
  const values = keys.map((k) => (patch as any)[k]);
  await exec(`UPDATE events SET ${setClause}, updated_at = ? WHERE id = ?`, [...values, new Date().toISOString(), id]);
}

export async function deleteEvent(id: string) {
  await exec("DELETE FROM events WHERE id = ?", [id]);
}

/** What counts against a plan's active-event limit: anything not a draft and not cancelled. Shared by
 * the dashboard's usage line and the account menu so the two always agree. */
export function activeEventsUsed(events: { status: string }[]): number {
  return events.filter((e) => e.status !== "draft" && e.status !== "cancelled").length;
}

export async function listEventsForUser(userId: string): Promise<(EventRow & { member_role: Role; member_assembly_id: string | null })[]> {
  return query(
    `SELECT e.*, m.role as member_role, m.assembly_id as member_assembly_id FROM events e
     JOIN event_members m ON m.event_id = e.id
     WHERE m.user_id = ? AND m.status = 'active'
     ORDER BY e.event_date ASC`,
    [userId]
  );
}

export interface Membership {
  role: Role;
  assembly_id: string | null;
  seating_access: number;
  team_id: string | null;
  team_name: string | null;
  team_permissions: string | null; // support role only; read via permissionsFor()
}

export async function getMembership(eventId: string, userId: string): Promise<Membership | undefined> {
  return queryOne<Membership>(
    `SELECT em.role, em.assembly_id, em.seating_access, em.team_id, t.name as team_name, t.permissions as team_permissions
     FROM event_members em LEFT JOIN support_teams t ON t.id = em.team_id
     WHERE em.event_id = ? AND em.user_id = ? AND em.status = 'active'`,
    [eventId, userId]
  );
}

export async function listMembers(eventId: string) {
  return query(
    `SELECT em.id, em.role, em.status, em.invited_email, em.created_at, em.assembly_id, em.seating_access,
            a.name as assembly_name,
            u.first_name, u.last_name, u.email, u.id as user_id
     FROM event_members em
     LEFT JOIN users u ON u.id = em.user_id
     LEFT JOIN assemblies a ON a.id = em.assembly_id
     WHERE em.event_id = ? AND em.role != 'support' -- support team members are listed per team (models/support-teams.ts)
     ORDER BY CASE em.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 WHEN 'lead_planner' THEN 2 ELSE 3 END, em.created_at ASC`,
    [eventId]
  );
}

export async function addCoPlanner(eventId: string, email: string, role: Exclude<Role, "owner" | "support">, assemblyId?: string | null) {
  const user = await queryOne<{ id: string }>("SELECT id FROM users WHERE email = ?", [email.toLowerCase()]);
  const id = newId("mem");
  await exec(
    `INSERT INTO event_members (id, event_id, user_id, invited_email, role, assembly_id, status) VALUES (?,?,?,?,?,?,?)`,
    [id, eventId, user?.id || null, email.toLowerCase(), role, isCloneScopedRole(role) ? assemblyId || null : null, user ? "active" : "pending"]
  );
  return { id, isNewUser: !user };
}

export async function getMember(id: string) {
  return queryOne<{ id: string; event_id: string; user_id: string | null; invited_email: string; role: Role; assembly_id: string | null; status: string; seating_access: number }>(
    "SELECT * FROM event_members WHERE id = ?",
    [id]
  );
}

/** Owner-only toggle (see PATCH /members/[memberId]): lets a lead/co-planner use the Seating tab. */
export async function setSeatingAccess(memberId: string, on: boolean) {
  await exec("UPDATE event_members SET seating_access = ? WHERE id = ? AND role IN ('lead_planner', 'co_planner')", [on ? 1 : 0, memberId]);
}

export async function removeCoPlanner(memberId: string) {
  await exec("DELETE FROM event_members WHERE id = ? AND role != 'owner'", [memberId]);
}

export interface EventStats {
  invited: number;
  responded: number;
  attending: number;
  declined: number;
  maybe: number;
  noResponse: number;
  totalAttendees: number;
  responseRate: number;
}

export async function getEventStats(eventId: string): Promise<EventStats> {
  // Removing an invitee is a soft delete (invitees.active = 0) — their invitation row is never
  // actually deleted, so it must be explicitly excluded here or a removed invitee keeps counting
  // toward "Invited" forever. getAssemblyStats already does this join; this mirrors it.
  // One row per *person* (active invitees, each with their earliest invitation) — exactly the rows
  // listInvitees returns, so "Invited" always equals the Invitees list and every export. Counting
  // invitation rows instead double-counted anyone who ended up with a second invitation.
  const rows = await query<{ invitation_id: string | null; rsvp_status: string | null; num_attending: number | null }>(
    `SELECT i.id as invitation_id,
      (SELECT r.rsvp_status FROM rsvp_responses r WHERE r.invitation_id = i.id ORDER BY r.responded_at DESC LIMIT 1) as rsvp_status,
      (SELECT r.num_attending FROM rsvp_responses r WHERE r.invitation_id = i.id ORDER BY r.responded_at DESC LIMIT 1) as num_attending
     FROM invitees iv
     LEFT JOIN invitations i ON i.id = (
       SELECT i2.id FROM invitations i2 WHERE i2.invitee_id = iv.id ORDER BY i2.created_at ASC LIMIT 1
     )
     WHERE iv.event_id = ? AND iv.active = 1`,
    [eventId]
  );

  let responded = 0, attending = 0, declined = 0, maybe = 0, totalAttendees = 0;
  for (const r of rows) {
    if (r.rsvp_status === null) continue;
    responded += 1;
    if (r.rsvp_status === "attending") {
      attending += 1;
      totalAttendees += r.num_attending || 1;
    } else if (r.rsvp_status === "maybe") {
      maybe += 1;
    } else {
      declined += 1;
    }
  }
  const invited = rows.length;
  return {
    invited,
    responded,
    attending,
    declined,
    maybe,
    noResponse: invited - responded,
    totalAttendees,
    responseRate: invited > 0 ? Math.round((responded / invited) * 100) : 0,
  };
}

export async function listAuditLogs(eventId: string, limit = 50) {
  return query("SELECT * FROM audit_logs WHERE event_id = ? ORDER BY created_at DESC LIMIT ?", [eventId, limit]);
}

export async function logAudit(eventId: string | null, actor: string, action: string, details?: string) {
  await exec(
    `INSERT INTO audit_logs (id, event_id, actor, action, details) VALUES (?,?,?,?,?)`,
    [newId("log"), eventId, actor, action, details || null]
  );
}
