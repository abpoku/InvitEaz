import { NextResponse } from "next/server";
import { requireEventRole } from "@/lib/session";
import { query, queryOne } from "@/lib/db";
import { fullName } from "@/lib/utils";
import { loadRsvpPage } from "@/lib/models/rsvp-page";
import { loadGroupInvitation, GroupRsvpError } from "@/lib/models/group-rsvp";

/** Planner preview of the guest invitation page (Settings → Guest page → Preview).
 *  - no params: who can be previewed — every active invitee (their individual /r/ link) and every
 *    group with members (its household /g/ link);
 *  - ?invitee=ID / ?group=ID: exactly what that link's guest API returns, but without marking any
 *    invitation opened. Read-only — the preview never submits anything. */
export async function GET(req: Request, { params }: { params: { id: string } }) {
  const access = await requireEventRole(params.id, "viewer");
  if (!access.ok) return NextResponse.json({ error: access.message }, { status: access.status });
  const url = new URL(req.url);
  const inviteeId = url.searchParams.get("invitee");
  const groupId = url.searchParams.get("group");

  if (inviteeId) {
    const inv = await queryOne<{ token: string }>(
      `SELECT i.token FROM invitations i JOIN invitees iv ON iv.id = i.invitee_id
       WHERE iv.id = ? AND iv.event_id = ? AND iv.active = 1 ORDER BY i.created_at ASC LIMIT 1`,
      [inviteeId, params.id]
    );
    if (!inv) return NextResponse.json({ error: "That guest has no invitation link." }, { status: 404 });
    const page = await loadRsvpPage(inv.token, { markOpened: false });
    if (!page.ok) return NextResponse.json({ error: page.error }, { status: page.status });
    return NextResponse.json(page.data);
  }

  if (groupId) {
    const group = await queryOne<{ rsvp_token: string }>("SELECT rsvp_token FROM groups WHERE id = ? AND event_id = ?", [groupId, params.id]);
    if (!group) return NextResponse.json({ error: "That group doesn't exist." }, { status: 404 });
    try {
      const data = await loadGroupInvitation(group.rsvp_token, { markOpened: false });
      if (data.members.length === 0) return NextResponse.json({ error: "This group doesn't have any guests yet." }, { status: 404 });
      return NextResponse.json(data);
    } catch (err) {
      if (err instanceof GroupRsvpError) return NextResponse.json({ error: err.message }, { status: err.status });
      throw err;
    }
  }

  const invitees = await query<{ id: string; first_name: string; last_name: string; group_id: string | null; group_name: string | null }>(
    `SELECT iv.id, iv.first_name, iv.last_name, iv.group_id, g.name as group_name
     FROM invitees iv LEFT JOIN groups g ON g.id = iv.group_id
     WHERE iv.event_id = ? AND iv.active = 1 AND EXISTS (SELECT 1 FROM invitations i WHERE i.invitee_id = iv.id)
     ORDER BY iv.first_name, iv.last_name`,
    [params.id]
  );
  const groups = new Map<string, string>();
  for (const i of invitees) if (i.group_id && i.group_name) groups.set(i.group_id, i.group_name);
  return NextResponse.json({
    invitees: invitees.map((i) => ({ id: i.id, name: fullName(i.first_name, i.last_name), group: i.group_name })),
    groups: [...groups].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)),
  });
}
