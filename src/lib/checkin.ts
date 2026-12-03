// Pure, client-safe check-in helpers (the DB side is models/checkin.ts, the UI components/checkin/).

export type CheckinStatus = "attending" | "declined" | "maybe" | null;

export interface CheckinGuestLite {
  id: string;
  name: string;
  groupId: string | null;
  groupName: string | null;
  status: CheckinStatus;
  partySize: number;
  checkedInAt: string | null;
  balanceCents: number | null;
}

/** A household (everyone sharing a group) or one ungrouped guest — the unit the door checks in. */
export interface Party<G extends CheckinGuestLite = CheckinGuestLite> { key: string; name: string | null; members: G[] }

export function partiesOf<G extends CheckinGuestLite>(guests: G[]): Party<G>[] {
  const out: Party<G>[] = [];
  const byGroup = new Map<string, Party<G>>();
  for (const g of guests) {
    if (!g.groupId) { out.push({ key: g.id, name: null, members: [g] }); continue; }
    let p = byGroup.get(g.groupId);
    if (!p) { p = { key: g.groupId, name: g.groupName, members: [] }; byGroup.set(g.groupId, p); out.push(p); }
    p.members.push(g);
  }
  return out.sort((a, b) => (a.name || a.members[0].name).localeCompare(b.name || b.members[0].name, undefined, { sensitivity: "base" }));
}

/** Every word typed must appear in a member's name or the household name, ignoring case and accents. */
export function partyMatches(p: Party, q: string): boolean {
  const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const words = fold(q).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  return p.members.some((m) => {
    const hay = fold(`${m.name} ${p.name || ""}`);
    return words.every((w) => hay.includes(w));
  });
}

/** Who a check-in sheet ticks to start with: the scanned person alone, or for a household everyone
 * who hasn't arrived and hasn't declined (everyone not yet in, if they've all declined). */
export function defaultSelection(p: Party, focusId: string | null): string[] {
  const waiting = p.members.filter((m) => !m.checkedInAt);
  if (focusId) return waiting.some((m) => m.id === focusId) ? [focusId] : [];
  const coming = waiting.filter((m) => m.status !== "declined");
  return (coming.length ? coming : waiting).map((m) => m.id);
}

export interface CheckinStats { arrived: number; expected: number; expectedArrived: number; walkIns: number }

/** Arrived = guests checked in. Expected = guests whose RSVP is attending; walk-ins = arrived without
 * an attending RSVP (no response, maybe or declined). */
export function checkinStats(guests: CheckinGuestLite[]): CheckinStats {
  let arrived = 0, expected = 0, expectedArrived = 0;
  for (const g of guests) {
    if (g.checkedInAt) arrived += 1;
    if (g.status === "attending") { expected += 1; if (g.checkedInAt) expectedArrived += 1; }
  }
  return { arrived, expected, expectedArrived, walkIns: arrived - expectedArrived };
}

/** A household's balance is shared, so it appears once per party (every member carries the same value). */
export function partyBalance(p: Party): number | null {
  return p.members.find((m) => m.balanceCents !== null)?.balanceCents ?? null;
}
