import { NextResponse } from "next/server";
import { requireEventRole } from "@/lib/session";
import { getEventById, logAudit } from "@/lib/models/events";
import { listTeams, getTeam, addTeamMember, findMemberByEmail, countSupportMembers, TEAM_LIMITS } from "@/lib/models/support-teams";
import { sendCoPlannerInviteEmail } from "@/lib/notify";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Add someone to a team by email: they get an invite to sign in (or create an account), like a
 * co-planner. Support members don't count toward the plan's co-planner limit. */
export async function POST(req: Request, { params }: { params: { id: string; teamId: string } }) {
  const access = await requireEventRole(params.id, "owner");
  if (!access.ok) return NextResponse.json({ error: access.message }, { status: access.status });
  const team = await getTeam(params.teamId);
  if (!team || team.event_id !== params.id) return NextResponse.json({ error: "Team not found." }, { status: 404 });
  let body: any = {};
  try { body = await req.json(); } catch {}
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!EMAIL.test(email)) return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
  const existing = await findMemberByEmail(params.id, email);
  if (existing) {
    return NextResponse.json({ error: existing.role === "support"
      ? "This person is already on a team for this event. Remove them there first to move them."
      : "This person already helps plan this event." }, { status: 409 });
  }
  if ((await countSupportMembers(params.id)) >= TEAM_LIMITS.membersPerEvent) {
    return NextResponse.json({ error: `An event can have up to ${TEAM_LIMITS.membersPerEvent} support team members.` }, { status: 400 });
  }
  const { isNewUser } = await addTeamMember(params.id, team.id, email);
  await logAudit(params.id, access.user.email, "team.member_added", `${email} → ${team.name}`);
  const event = (await getEventById(params.id))!;
  await sendCoPlannerInviteEmail(event, email, "support", isNewUser, team.name).catch(() => {});
  return NextResponse.json({ ok: true, teams: await listTeams(params.id) });
}
