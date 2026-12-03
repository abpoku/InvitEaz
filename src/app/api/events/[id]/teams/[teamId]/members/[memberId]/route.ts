import { NextResponse } from "next/server";
import { requireEventRole } from "@/lib/session";
import { logAudit } from "@/lib/models/events";
import { listTeams, getTeamMember, removeTeamMember } from "@/lib/models/support-teams";

export async function DELETE(_req: Request, { params }: { params: { id: string; teamId: string; memberId: string } }) {
  const access = await requireEventRole(params.id, "owner");
  if (!access.ok) return NextResponse.json({ error: access.message }, { status: access.status });
  const member = await getTeamMember(params.memberId);
  if (!member || member.event_id !== params.id || member.role !== "support" || member.team_id !== params.teamId) {
    return NextResponse.json({ error: "Team member not found." }, { status: 404 });
  }
  await removeTeamMember(member.id);
  await logAudit(params.id, access.user.email, "team.member_removed", member.invited_email);
  return NextResponse.json({ ok: true, teams: await listTeams(params.id) });
}
