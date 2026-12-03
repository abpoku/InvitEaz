/** What each person can do in an event, feature by feature. Support teams (Overview → Support teams)
 * store their own levels; every other role maps to fixed levels here, so tabs, pages and API routes
 * all ask the same question — "does this person have at least level X of feature Y?". Pure: safe on
 * client and server. */

export type Feature = "guests" | "checkin" | "tickets" | "seating" | "messages" | "reports";

interface LevelDef { id: string; label: string; hint: string }
interface FeatureDef { label: string; hint: string; levels: LevelDef[] }

/** Levels are listed lowest first; each includes everything below it. "none" is always first. */
export const FEATURES: Record<Feature, FeatureDef> = {
  checkin: {
    label: "Check-in",
    hint: "Checking guests in at the door, by search or by scanning the QR code on their invitation.",
    levels: [
      { id: "none", label: "No access", hint: "" },
      { id: "view", label: "View arrivals", hint: "See who has arrived." },
      { id: "edit", label: "Check guests in", hint: "Check guests in and undo a check-in." },
    ],
  },
  guests: {
    label: "Guest list",
    hint: "The Invitees tab: names, households, contact details and RSVP status.",
    levels: [
      { id: "none", label: "No access", hint: "" },
      { id: "view", label: "View only", hint: "See and export the guest list." },
      { id: "edit", label: "Edit", hint: "Add, edit and remove guests and set RSVP status." },
    ],
  },
  tickets: {
    label: "Tickets",
    hint: "The Tickets tab: ticket types, payments and balances.",
    levels: [
      { id: "none", label: "No access", hint: "" },
      { id: "view", label: "View only", hint: "See ticket types, payments and balances." },
      { id: "share", label: "Send ticket links", hint: "Also copy or text guests their invitation (ticket) link." },
      { id: "payments", label: "Record payments", hint: "Also receive payments, refunds and change ticket types." },
    ],
  },
  seating: {
    label: "Seating",
    hint: "The Seating tab: tables and who sits where.",
    levels: [
      { id: "none", label: "No access", hint: "" },
      { id: "view", label: "View only", hint: "See the floor plan and who sits at each table." },
      { id: "edit", label: "Seat guests", hint: "Also seat, move and unseat guests (the room layout stays yours)." },
    ],
  },
  messages: {
    label: "Messages",
    hint: "The Messages tab: emails and texts to guests.",
    levels: [
      { id: "none", label: "No access", hint: "" },
      { id: "view", label: "View history", hint: "See what has been sent." },
      { id: "send", label: "Send", hint: "Also send emails and texts to guests." },
    ],
  },
  reports: {
    label: "Reports",
    hint: "The Reports tab: headcount and RSVP answers.",
    levels: [
      { id: "none", label: "No access", hint: "" },
      { id: "view", label: "View", hint: "See and export reports." },
    ],
  },
};

export const FEATURE_ORDER: Feature[] = ["checkin", "guests", "tickets", "seating", "messages", "reports"];

export type Permissions = Record<Feature, string>;

export const NO_ACCESS: Permissions = { checkin: "none", guests: "none", tickets: "none", seating: "none", messages: "none", reports: "none" };

/** Quick starts for a new team; the owner can change any level afterwards. */
export const TEAM_PRESETS: { name: string; hint: string; permissions: Permissions }[] = [
  {
    name: "Protocol",
    hint: "Runs the day: checks guests in, sees the guest list, tickets and seating.",
    permissions: { checkin: "edit", guests: "view", tickets: "view", seating: "view", messages: "none", reports: "none" },
  },
  {
    name: "Ushers",
    hint: "Checks guests in and shows them to their table.",
    permissions: { checkin: "edit", guests: "none", tickets: "none", seating: "view", messages: "none", reports: "none" },
  },
  {
    name: "Ticketing desk",
    hint: "Sends ticket links, records payments, and checks guests in.",
    permissions: { checkin: "edit", guests: "view", tickets: "payments", seating: "none", messages: "none", reports: "none" },
  },
];

export function levelRank(feature: Feature, level: string | null | undefined): number {
  const i = FEATURES[feature].levels.findIndex((l) => l.id === level);
  return i < 0 ? 0 : i;
}

/** True when `perms` grants at least `level` of `feature`. */
export function hasLevel(perms: Permissions, feature: Feature, level: string): boolean {
  return levelRank(feature, perms[feature]) >= levelRank(feature, level) && levelRank(feature, level) > 0;
}

export function levelLabel(feature: Feature, level: string): string {
  return FEATURES[feature].levels.find((l) => l.id === level)?.label || "No access";
}

/** Any stored/submitted value → a complete permission set; unknown features or levels become "none".
 * Never throws. */
export function normalizePermissions(raw: unknown): Permissions {
  let obj: unknown = raw;
  if (typeof raw === "string") {
    try { obj = JSON.parse(raw); } catch { obj = null; }
  }
  const out: Permissions = { ...NO_ACCESS };
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return out;
  for (const f of FEATURE_ORDER) {
    const v = (obj as Record<string, unknown>)[f];
    if (typeof v === "string" && FEATURES[f].levels.some((l) => l.id === v)) out[f] = v;
  }
  return out;
}

export type AnyRole = "owner" | "admin" | "viewer" | "lead_planner" | "co_planner" | "support";

/** The one mapping from a membership to what that person can do. Planner roles keep exactly the
 * access they always had (lead/co-planners: their clone only — the route still scopes them); a
 * support member gets their team's levels. */
export function permissionsFor(m: { role: AnyRole; seating_access?: number | null; team_permissions?: string | null }): Permissions {
  switch (m.role) {
    case "owner":
    case "admin":
      return { checkin: "edit", guests: "edit", tickets: "payments", seating: "edit", messages: "send", reports: "view" };
    case "viewer":
      return { checkin: "view", guests: "view", tickets: "view", seating: "view", messages: "view", reports: "view" };
    case "lead_planner":
    case "co_planner":
      return { checkin: "edit", guests: "edit", tickets: "payments", seating: m.seating_access ? "edit" : "none", messages: "send", reports: "view" };
    case "support":
      return normalizePermissions(m.team_permissions);
  }
}

/** One line per granted feature, for "Your access" and the team list. */
export function describePermissions(perms: Permissions): string[] {
  return FEATURE_ORDER.filter((f) => perms[f] !== "none").map((f) => `${FEATURES[f].label}: ${levelLabel(f, perms[f])}`);
}
