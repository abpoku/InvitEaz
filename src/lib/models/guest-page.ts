import { query, queryOne, exec } from "@/lib/db";
import { newId, fullName } from "@/lib/utils";
import { normalizeLayout, normalizeProgram, type GuestBlockSetting, type GuestProgram, type ProgramFileMeta } from "@/lib/guest-page";
import type { EventRow } from "@/lib/models/events";

type RsvpStatus = "attending" | "declined" | "maybe";

// ---------- uploaded program file (event_files, kind 'program') ----------

export async function getProgramFileMeta(eventId: string): Promise<ProgramFileMeta | null> {
  const row = await queryOne<{ file_name: string; content_type: string; size_bytes: number; uploaded_at: string }>(
    "SELECT file_name, content_type, size_bytes, uploaded_at FROM event_files WHERE event_id = ? AND kind = 'program'",
    [eventId]
  );
  return row ? { name: row.file_name, type: row.content_type, size: Number(row.size_bytes), uploadedAt: row.uploaded_at } : null;
}

export async function getProgramFile(eventId: string): Promise<{ name: string; type: string; data: Buffer } | null> {
  const row = await queryOne<{ file_name: string; content_type: string; data: Buffer }>(
    "SELECT file_name, content_type, data FROM event_files WHERE event_id = ? AND kind = 'program'",
    [eventId]
  );
  return row ? { name: row.file_name, type: row.content_type, data: row.data } : null;
}

/** One program file per event: uploading again replaces it. */
export async function saveProgramFile(eventId: string, file: { name: string; type: string; data: Buffer }, actor: string): Promise<void> {
  await exec(
    `INSERT INTO event_files (id, event_id, kind, file_name, content_type, size_bytes, data, uploaded_by, uploaded_at)
     VALUES (?, ?, 'program', ?, ?, ?, ?, ?, ?)
     ON CONFLICT (event_id, kind) DO UPDATE SET id = EXCLUDED.id, file_name = EXCLUDED.file_name,
       content_type = EXCLUDED.content_type, size_bytes = EXCLUDED.size_bytes, data = EXCLUDED.data,
       uploaded_by = EXCLUDED.uploaded_by, uploaded_at = EXCLUDED.uploaded_at`,
    [newId("file"), eventId, file.name, file.type, file.data.length, file.data, actor, new Date().toISOString()]
  );
}

export async function deleteProgramFile(eventId: string): Promise<void> {
  await exec("DELETE FROM event_files WHERE event_id = ? AND kind = 'program'", [eventId]);
}

// ---------- what a guest page gets ----------

export function guestLayoutFor(event: Pick<EventRow, "guest_page_layout">): GuestBlockSetting[] {
  return normalizeLayout(event.guest_page_layout);
}

/** The Program block's content, or null when the planner has added neither items nor a file. */
export async function guestProgramFor(event: Pick<EventRow, "id" | "program_outline">): Promise<GuestProgram | null> {
  const items = normalizeProgram(event.program_outline);
  const file = await getProgramFileMeta(event.id);
  return items.length || file ? { items, file } : null;
}

export interface GuestHousehold { name: string; members: { id: string; name: string; status: RsvpStatus | null }[] }

/** A group's active members with each one's latest RSVP status (any of their invitations), for the
 * Household block on an individual (/r/) link. Null for someone not in a group. */
export async function guestHouseholdFor(groupId: string | null | undefined): Promise<GuestHousehold | null> {
  if (!groupId) return null;
  const group = await queryOne<{ name: string }>("SELECT name FROM groups WHERE id = ?", [groupId]);
  if (!group) return null;
  const rows = await query<{ id: string; first_name: string; last_name: string; rsvp_status: RsvpStatus | null }>(
    `SELECT iv.id, iv.first_name, iv.last_name,
       (SELECT r.rsvp_status FROM rsvp_responses r JOIN invitations i ON i.id = r.invitation_id
         WHERE i.invitee_id = iv.id ORDER BY r.responded_at DESC LIMIT 1) as rsvp_status
     FROM invitees iv WHERE iv.group_id = ? AND iv.active = 1
     ORDER BY iv.added_by_guest ASC, iv.created_at ASC`,
    [groupId]
  );
  return { name: group.name, members: rows.map((r) => ({ id: r.id, name: fullName(r.first_name, r.last_name), status: r.rsvp_status })) };
}

/** Serve a stored program file. `inline` so a PDF/image opens in the browser tab; the filename is
 * sent both ASCII-safe and RFC 5987-encoded. nosniff because the type is whatever we validated. */
export function programFileResponse(file: { name: string; type: string; data: Buffer }): Response {
  const ascii = file.name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return new Response(new Uint8Array(file.data), {
    headers: {
      "Content-Type": file.type,
      "Content-Length": String(file.data.length),
      "Content-Disposition": `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file.name)}`,
      "Cache-Control": "private, max-age=0, must-revalidate",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
