// Pickups: things guests collect at check-in (drink/meal tickets, wristbands, booklets…). Pure and
// client-safe — the one place a guest's quantity is worked out, shared by the Overview card's
// preview totals, the check-in screen and the guest page. DB side: models/pickups.ts.

/** A condition field: an invitee field key (custom dropdown/checkbox fields, or the core "is_adult"),
 * or "__clone" for the guest's clone. The ticket type is simply the ticket-linked dropdown field. */
export interface PickupCondition { field: string; value: string; qty: number }

export interface PickupRule {
  per: "guest" | "household";
  qty: number;                 // base quantity when no condition matches
  qtyField: string | null;     // number field whose value is the base quantity instead (per-guest only)
  conditions: PickupCondition[]; // first match wins
  onlyAttending: boolean;      // only guests whose RSVP is attending (else anyone who hasn't declined)
  requirePaid: boolean;        // hold until their party's ticket balance is paid (ticketing on)
  showToGuests: boolean;       // list it on the guest's check-in card
}

export const DEFAULT_PICKUP_RULE: PickupRule = {
  per: "guest", qty: 1, qtyField: null, conditions: [], onlyAttending: true, requirePaid: false, showToGuests: true,
};

export const PICKUP_LIMITS = { items: 30, name: 60, description: 300, conditions: 30, qty: 999 };

export const CLONE_FIELD = "__clone";

const clampQty = (n: unknown) => {
  const v = Math.floor(Number(n));
  return Number.isFinite(v) ? Math.min(PICKUP_LIMITS.qty, Math.max(0, v)) : 0;
};

/** Any stored/submitted value → a complete rule. Never throws. */
export function normalizePickupRule(raw: unknown): PickupRule {
  let o: any = raw;
  if (typeof raw === "string") { try { o = JSON.parse(raw); } catch { o = null; } }
  if (!o || typeof o !== "object" || Array.isArray(o)) return { ...DEFAULT_PICKUP_RULE, conditions: [] };
  const per = o.per === "household" ? "household" : "guest";
  const conditions: PickupCondition[] = Array.isArray(o.conditions)
    ? o.conditions
        .filter((c: any) => c && typeof c === "object" && typeof c.field === "string" && c.field && typeof c.value === "string")
        .slice(0, PICKUP_LIMITS.conditions)
        .map((c: any) => ({ field: c.field.slice(0, 100), value: c.value.slice(0, 200), qty: clampQty(c.qty) }))
    : [];
  return {
    per,
    qty: o.qty === undefined ? 1 : clampQty(o.qty),
    qtyField: per === "guest" && typeof o.qtyField === "string" && o.qtyField ? o.qtyField.slice(0, 100) : null,
    conditions,
    onlyAttending: o.onlyAttending !== false,
    requirePaid: !!o.requirePaid,
    showToGuests: o.showToGuests !== false,
  };
}

/** What a guest is, for matching: every field value as text (custom fields, "is_adult" as
 * Adult/Child, CLONE_FIELD as the clone id). */
export interface PickupGuest {
  id: string;
  groupId: string | null;
  values: Record<string, string>;
  status: "attending" | "declined" | "maybe" | null;
  partySize: number;           // an attending party RSVP ("party of 3") counts 3 for per-guest items
  paid: boolean | null;        // party balance settled; null = ticketing off (never holds)
}

/** Checkbox values are stored as text; anything but blank/false/no/0/off counts as ticked. */
export function isTicked(v: string | undefined): boolean {
  const s = (v || "").trim().toLowerCase();
  return !!s && !["false", "no", "0", "off", "unchecked"].includes(s);
}

/** The value "ticked" on a condition matches a ticked checkbox; "not_ticked" an unticked one. */
export function conditionMatches(c: PickupCondition, values: Record<string, string>): boolean {
  const v = values[c.field] ?? "";
  if (c.value === "__ticked") return isTicked(v);
  if (c.value === "__not_ticked") return !isTicked(v);
  return v.trim().toLowerCase() === c.value.trim().toLowerCase();
}

function eligible(rule: PickupRule, g: PickupGuest): boolean {
  if (g.status === "declined") return false;
  return rule.onlyAttending ? g.status === "attending" : true;
}

/** `ruleLine` = which part of the rule decided the number: the index of the matching condition, or
 * -1 for the base amount ("Everyone else"). `people` = how many guests it covers (a party RSVP's
 * size for a per-guest item; the members going for a household item). */
export interface PickupLine { qty: number; held: boolean; reason: string | null; ruleLine: number; people: number }

const NONE: PickupLine = { qty: 0, held: false, reason: null, ruleLine: -1, people: 0 };

/** One guest's share of a per-guest item. */
export function guestEntitlement(rule: PickupRule, g: PickupGuest): PickupLine {
  if (rule.per !== "guest" || !eligible(rule, g)) return NONE;
  const ruleLine = rule.conditions.findIndex((c) => conditionMatches(c, g.values));
  const hit = ruleLine >= 0 ? rule.conditions[ruleLine] : undefined;
  let base = rule.qty;
  if (!hit && rule.qtyField) base = clampQty(g.values[rule.qtyField] || 0);
  const each = hit ? hit.qty : base;
  const people = g.status === "attending" ? Math.max(1, g.partySize) : 1;
  const qty = each * people;
  const held = qty > 0 && rule.requirePaid && g.paid === false;
  return { qty, held, reason: held ? "Balance not paid" : null, ruleLine, people };
}

/** A household's (or an ungrouped guest's) share of a per-household item: once per party, using the
 * first condition any eligible member matches. */
export function householdEntitlement(rule: PickupRule, members: PickupGuest[]): PickupLine {
  if (rule.per !== "household") return NONE;
  const going = members.filter((m) => eligible(rule, m));
  if (!going.length) return NONE;
  const ruleLine = rule.conditions.findIndex((c) => going.some((m) => conditionMatches(c, m.values)));
  const qty = ruleLine >= 0 ? rule.conditions[ruleLine].qty : rule.qty;
  const held = qty > 0 && rule.requirePaid && going.some((m) => m.paid === false);
  const people = going.reduce((s, m) => s + (m.status === "attending" ? Math.max(1, m.partySize) : 1), 0);
  return { qty, held, reason: held ? "Balance not paid" : null, ruleLine, people };
}

/** The part of a rule a breakdown row stands for: a condition, or the base amount (`index` -1). */
export function ruleLineLabel(rule: PickupRule, index: number, labelOf: (field: string) => string, valueLabel: (field: string, value: string) => string): string {
  const c = index >= 0 ? rule.conditions[index] : null;
  if (c) return `${labelOf(c.field)} is ${valueLabel(c.field, c.value)}`;
  return rule.conditions.length ? "Everyone else" : "Everyone";
}

/** Plain-English summary of a rule for the card, given label lookups. */
export function describeRule(rule: PickupRule, labelOf: (field: string) => string, valueLabel: (field: string, value: string) => string): string[] {
  const unit = rule.per === "household" ? "per household" : "per guest";
  const lines = rule.conditions.map((c) => `${labelOf(c.field)} is ${valueLabel(c.field, c.value)}: ${c.qty} ${unit}`);
  const base = rule.qtyField && rule.per === "guest" ? `the number in ${labelOf(rule.qtyField)}` : `${rule.qty}`;
  lines.push(`${rule.conditions.length ? "Everyone else" : "Everyone"}: ${base} ${unit}`);
  return lines;
}
