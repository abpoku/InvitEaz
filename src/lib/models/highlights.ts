import { query, queryOne, exec } from "@/lib/db";
import { newId } from "@/lib/utils";
import { HIGHLIGHT_LIMITS, type Highlight, type HighlightMark } from "@/lib/highlights";

/** Guest highlights (Seating tab) — see lib/highlights.ts. Owner/admin manage the list; anyone who
 * can seat can mark guests (clone planners only their own clone's). */

export async function listHighlights(eventId: string): Promise<Highlight[]> {
  return query<Highlight>("SELECT id, name, color, order_index FROM guest_highlights WHERE event_id = ? ORDER BY order_index, created_at", [eventId]);
}

export async function getHighlight(id: string) {
  return queryOne<Highlight & { event_id: string }>("SELECT id, event_id, name, color, order_index FROM guest_highlights WHERE id = ?", [id]);
}

/** Marks on the event's active invitees. */
export async function listMarks(eventId: string): Promise<HighlightMark[]> {
  return query<HighlightMark>(
    `SELECT m.highlight_id, m.invitee_id, m.note FROM guest_highlight_marks m
     JOIN invitees iv ON iv.id = m.invitee_id AND iv.active = 1
     WHERE m.event_id = ?`,
    [eventId]
  );
}

export async function createHighlight(eventId: string, name: string, color: string): Promise<Highlight | { error: string }> {
  const count = await queryOne<{ n: number }>("SELECT COUNT(*)::int as n FROM guest_highlights WHERE event_id = ?", [eventId]);
  if (Number(count?.n || 0) >= HIGHLIGHT_LIMITS.highlights) return { error: `An event can have up to ${HIGHLIGHT_LIMITS.highlights} highlights.` };
  const dupe = await queryOne("SELECT 1 FROM guest_highlights WHERE event_id = ? AND lower(name) = lower(?)", [eventId, name]);
  if (dupe) return { error: `There's already a highlight called "${name}".` };
  const id = newId("hl");
  const next = await queryOne<{ n: number }>("SELECT COALESCE(MAX(order_index), -1)::int + 1 as n FROM guest_highlights WHERE event_id = ?", [eventId]);
  const order = Number(next?.n || 0);
  await exec("INSERT INTO guest_highlights (id, event_id, name, color, order_index) VALUES (?, ?, ?, ?, ?)", [id, eventId, name, color, order]);
  return { id, name, color, order_index: order };
}

export async function updateHighlight(eventId: string, id: string, patch: { name?: string; color?: string }): Promise<{ error: string } | null> {
  if (patch.name !== undefined) {
    const dupe = await queryOne("SELECT 1 FROM guest_highlights WHERE event_id = ? AND lower(name) = lower(?) AND id <> ?", [eventId, patch.name, id]);
    if (dupe) return { error: `There's already a highlight called "${patch.name}".` };
    await exec("UPDATE guest_highlights SET name = ? WHERE id = ?", [patch.name, id]);
  }
  if (patch.color !== undefined) await exec("UPDATE guest_highlights SET color = ? WHERE id = ?", [patch.color, id]);
  return null;
}

/** Move one place up or down (swaps with its neighbour). */
export async function moveHighlight(eventId: string, id: string, dir: -1 | 1) {
  const list = await listHighlights(eventId);
  const i = list.findIndex((h) => h.id === id), j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return;
  const order = list.map((h) => h.id);
  [order[i], order[j]] = [order[j], order[i]];
  for (let k = 0; k < order.length; k++) await exec("UPDATE guest_highlights SET order_index = ? WHERE id = ?", [k, order[k]]);
}

export async function deleteHighlight(id: string) {
  await exec("DELETE FROM guest_highlights WHERE id = ?", [id]);
}

/** Turn highlights on or off for some guests. `on` adds the mark (or keeps it), setting the note when
 * one is given (undefined = keep the existing note; "" or null = clear it); off removes it. Only this
 * event's active invitees — and for a clone planner only their clone's — are touched; returns how many
 * guests were changed and how many were skipped as out of scope. */
export async function applyMarks(
  eventId: string,
  inviteeIds: string[],
  changes: { highlightId: string; on: boolean; note?: string | null }[],
  actor: string,
  assemblyId: string | null,
): Promise<{ changed: number; skipped: number } | { error: string }> {
  const ids = Array.from(new Set(inviteeIds.filter((x) => typeof x === "string"))).slice(0, 1000);
  if (!ids.length || !changes.length) return { changed: 0, skipped: 0 };
  const valid = new Set((await listHighlights(eventId)).map((h) => h.id));
  if (changes.some((c) => !valid.has(c.highlightId))) return { error: "That highlight no longer exists. Refresh and try again." };
  const marks = ids.map(() => "?").join(", ");
  const allowed = await query<{ id: string }>(
    `SELECT id FROM invitees WHERE event_id = ? AND active = 1 AND id IN (${marks}) ${assemblyId ? "AND assembly_id = ?" : ""}`,
    [eventId, ...ids, ...(assemblyId ? [assemblyId] : [])]
  );
  const ok = allowed.map((r) => r.id);
  if (!ok.length) return { changed: 0, skipped: ids.length };
  const now = new Date().toISOString();
  const okMarks = ok.map(() => "?").join(", ");
  for (const c of changes) {
    if (!c.on) {
      await exec(`DELETE FROM guest_highlight_marks WHERE highlight_id = ? AND invitee_id IN (${okMarks})`, [c.highlightId, ...ok]);
      continue;
    }
    const note = c.note === undefined ? undefined : (typeof c.note === "string" && c.note.trim() ? c.note.trim().slice(0, HIGHLIGHT_LIMITS.note) : null);
    for (const inv of ok) {
      if (note === undefined) {
        await exec(
          `INSERT INTO guest_highlight_marks (highlight_id, invitee_id, event_id, marked_by, marked_at) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT (highlight_id, invitee_id) DO NOTHING`,
          [c.highlightId, inv, eventId, actor, now]
        );
      } else {
        await exec(
          `INSERT INTO guest_highlight_marks (highlight_id, invitee_id, event_id, note, marked_by, marked_at) VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT (highlight_id, invitee_id) DO UPDATE SET note = EXCLUDED.note, marked_by = EXCLUDED.marked_by, marked_at = EXCLUDED.marked_at`,
          [c.highlightId, inv, eventId, note, actor, now]
        );
      }
    }
  }
  return { changed: ok.length, skipped: ids.length - ok.length };
}
