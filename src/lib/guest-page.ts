/** The guest invitation page (/r/ and /g/) is built from blocks the planner can reorder, hide, and
 * make collapsible (Settings → Guest page). Pure helpers, safe on client and server. */

export type GuestBlockId = "rsvp" | "seating" | "checkin" | "program" | "household" | "payment";

export interface GuestBlockSetting {
  id: GuestBlockId;
  visible: boolean;          // the RSVP block can never be hidden
  collapsible: boolean;      // guests can fold it away
  startCollapsed: boolean;   // only meaningful when collapsible
}

export const GUEST_BLOCKS: Record<GuestBlockId, { label: string; title: string; hint: string }> = {
  rsvp: { label: "RSVP", title: "Your RSVP", hint: "The RSVP form, or their response once they've sent it. Always shown." },
  seating: { label: "Seating", title: "Your seating", hint: "Their table and where it is in the room — once you turn on \"Show guests their table\" on the Seating tab." },
  checkin: { label: "Check-in code", title: "Your check-in code", hint: "A QR code the door team scans to check them in. Only shown once they've said they're attending." },
  program: { label: "Program", title: "Program", hint: "The program outline and/or uploaded program file below." },
  household: { label: "Household", title: "Your household", hint: "Everyone in their group and each person's RSVP status. Only for guests in a group." },
  payment: { label: "Payment", title: "Tickets & payment", hint: "Ticket price, amount paid and balance — only while ticketing is on." },
};

/** Seating first, then the check-in code, program, household, payment — and the RSVP form last. A block with nothing
 * to show (no seating shared yet, no program, no group, ticketing off) is skipped, so a guest who
 * hasn't been seated sees the RSVP form near the top anyway. */
export const DEFAULT_GUEST_LAYOUT: GuestBlockSetting[] = (["seating", "checkin", "program", "household", "payment", "rsvp"] as GuestBlockId[])
  .map((id) => ({ id, visible: true, collapsible: false, startCollapsed: false }));

const IDS = new Set<string>(Object.keys(GUEST_BLOCKS));

/** Normalize any stored/submitted value into a complete layout: unknown ids and duplicates
 * dropped, missing blocks appended in default order, RSVP forced visible. Never throws. */
export function normalizeLayout(raw: unknown): GuestBlockSetting[] {
  let list: unknown = raw;
  if (typeof raw === "string") {
    try { list = JSON.parse(raw); } catch { list = null; }
  }
  const out: GuestBlockSetting[] = [];
  const seen = new Set<string>();
  if (Array.isArray(list)) {
    for (const b of list) {
      if (!b || typeof b !== "object" || Array.isArray(b)) continue;
      const id = (b as any).id;
      if (typeof id !== "string" || !IDS.has(id) || seen.has(id)) continue;
      seen.add(id);
      const collapsible = !!(b as any).collapsible;
      out.push({
        id: id as GuestBlockId,
        visible: id === "rsvp" ? true : (b as any).visible !== false,
        collapsible,
        startCollapsed: collapsible && !!(b as any).startCollapsed,
      });
    }
  }
  for (const d of DEFAULT_GUEST_LAYOUT) if (!seen.has(d.id)) out.push({ ...d });
  return out;
}

// ---------- program outline ----------

export interface ProgramItem { time: string; title: string; details: string }

export const PROGRAM_LIMITS = { items: 60, time: 40, title: 160, details: 1000 };

/** Parse/clean a program outline (stored as JSON text on events.program_outline). Blank rows are
 * dropped, text trimmed and capped. Never throws. */
export function normalizeProgram(raw: unknown): ProgramItem[] {
  let list: unknown = raw;
  if (typeof raw === "string") {
    try { list = JSON.parse(raw); } catch { list = null; }
  }
  if (!Array.isArray(list)) return [];
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  return list
    .filter((x) => x && typeof x === "object" && !Array.isArray(x))
    .map((x: any) => ({ time: str(x.time, PROGRAM_LIMITS.time), title: str(x.title, PROGRAM_LIMITS.title), details: str(x.details, PROGRAM_LIMITS.details) }))
    .filter((x) => x.time || x.title || x.details)
    .slice(0, PROGRAM_LIMITS.items);
}

/** Program file uploads: what's accepted, and the size cap (Vercel rejects request bodies over
 * 4.5 MB, so anything bigger couldn't even reach the route). */
export const PROGRAM_FILE_TYPES: Record<string, string> = {
  "application/pdf": "PDF",
  "image/png": "PNG image",
  "image/jpeg": "JPEG image",
  "image/webp": "WebP image",
};
export const PROGRAM_FILE_MAX_BYTES = 4 * 1024 * 1024;

export interface ProgramFileMeta { name: string; type: string; size: number; uploadedAt: string }

/** What a guest page receives for the Program block, or null when there's nothing to show. */
export interface GuestProgram { items: ProgramItem[]; file: ProgramFileMeta | null }
