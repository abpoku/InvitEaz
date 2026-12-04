// Guest highlights (Seating tab): planner-named markers — "Wheelchair access", "Nut allergy", "VIP" —
// with a color, carried by guests with an optional note each. Pure and client-safe: the floor plan,
// the Highlights panel and the venue sheet export all count and filter through these, so they agree.
// DB side: models/highlights.ts. Never shown to guests.

export interface Highlight { id: string; name: string; color: string; order_index: number }

/** One guest carrying one highlight. `note` is null when there's none — or when it was withheld (a
 * clone planner doesn't receive notes on other clones' guests). */
export interface HighlightMark { highlight_id: string; invitee_id: string; note: string | null }

export const HIGHLIGHT_LIMITS = { highlights: 30, name: 40, note: 300 };

/** Strong, distinct colors that read on a white floor and as a ring around a chair. */
export const HIGHLIGHT_COLORS = ["#D1495B", "#2B7BB9", "#E89B22", "#2F9E6E", "#8E5BC2", "#D9488F", "#1F9AA8", "#6B4F2A"];

export const HIGHLIGHT_PRESETS: { name: string; color: string }[] = [
  { name: "Wheelchair / mobility", color: "#2B7BB9" },
  { name: "Food allergy", color: "#D1495B" },
  { name: "Dietary (vegetarian, halal…)", color: "#2F9E6E" },
  { name: "VIP", color: "#E89B22" },
  { name: "Elderly — near an exit", color: "#8E5BC2" },
  { name: "Needs a high chair", color: "#D9488F" },
  { name: "Hearing / vision", color: "#1F9AA8" },
];

export function isHexColor(v: unknown): v is string {
  return typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v);
}

/** Each guest's marks, in the event's highlight order. */
export function marksByGuest(highlights: Highlight[], marks: HighlightMark[]): Map<string, { highlight: Highlight; note: string | null }[]> {
  const order = new Map(highlights.map((h, i) => [h.id, i]));
  const byId = new Map(highlights.map((h) => [h.id, h]));
  const out = new Map<string, { highlight: Highlight; note: string | null }[]>();
  for (const m of marks) {
    const h = byId.get(m.highlight_id);
    if (!h) continue;
    out.set(m.invitee_id, [...(out.get(m.invitee_id) || []), { highlight: h, note: m.note }]);
  }
  for (const list of Array.from(out.values())) list.sort((a, b) => order.get(a.highlight.id)! - order.get(b.highlight.id)!);
  return out;
}

/** The highlights that count right now: the ones picked in the panel, or all of them when none is. */
export function activeHighlights(highlights: Highlight[], picked: Set<string>): Set<string> {
  const valid = highlights.filter((h) => picked.has(h.id));
  return new Set((valid.length ? valid : highlights).map((h) => h.id));
}

/** A guest's marks limited to the active highlights (empty = they don't count). */
export function activeMarks<T extends { highlight: Highlight }>(list: T[] | undefined, active: Set<string>): T[] {
  return (list || []).filter((m) => active.has(m.highlight.id));
}

/** Rows for the venue sheet: every guest carrying an active highlight, by table (tables in the order
 * given, then anyone without a table), each with their highlights and notes. */
export function venueSheet<G extends { id: string; table_id: string | null }>(
  guests: G[],
  byGuest: Map<string, { highlight: Highlight; note: string | null }[]>,
  active: Set<string>,
  tables: { id: string; label: string }[],
): { tableId: string | null; label: string; rows: { guest: G; marks: { highlight: Highlight; note: string | null }[] }[] }[] {
  const known = new Set(tables.map((t) => t.id));
  const at = new Map<string | null, { guest: G; marks: { highlight: Highlight; note: string | null }[] }[]>();
  for (const g of guests) {
    const marks = activeMarks(byGuest.get(g.id), active);
    if (!marks.length) continue;
    const key = g.table_id && known.has(g.table_id) ? g.table_id : null;
    at.set(key, [...(at.get(key) || []), { guest: g, marks }]);
  }
  const sections = tables.filter((t) => at.has(t.id)).map((t) => ({ tableId: t.id as string | null, label: t.label, rows: at.get(t.id)! }));
  if (at.has(null)) sections.push({ tableId: null, label: "No table yet", rows: at.get(null)! });
  return sections;
}

/** Each highlight with how many guests (in `guests`) carry it. */
export function highlightCounts(highlights: Highlight[], marks: HighlightMark[], guestIds: Set<string>): Record<string, number> {
  const n: Record<string, number> = Object.fromEntries(highlights.map((h) => [h.id, 0]));
  for (const m of marks) if (m.highlight_id in n && guestIds.has(m.invitee_id)) n[m.highlight_id] += 1;
  return n;
}
