import { NextResponse } from "next/server";
import { requireEventRole } from "@/lib/session";
import { logAudit } from "@/lib/models/events";
import { listTeams, getTeam, updateTeam, deleteTeam, setTeamLink, TEAM_LIMITS } from "@/lib/models/support-teams";
import { normalizePermissions } from "@/lib/team-access";

async function ownTeam(eventId: string, teamId: string) {
  const access = await requireEventRole(eventId, "owner");
  if (!access.ok) return { error: NextResponse.json({ error: access.message }, { status: access.status }) };
  const team = await getTeam(teamId);
  if (!team || team.event_id !== eventId) return { error: NextResponse.json({ error: "Team not found." }, { status: 404 }) };
  return { access, team };
}

/** Rename, change access levels, or turn the check-in link on / off / replace it (`link`). */
export async function PATCH(req: Request, { params }: { params: { id: string; teamId: string } }) {
  const r = await ownTeam(params.id, params.teamId);
  if ("error" in r) return r.error;
  let body: any = {};
  try { body = await req.json(); } catch {}
  const patch: { name?: string; permissions?: ReturnType<typeof normalizePermissions> } = {};
  if (body.name !== undefined) {
    const name = typeof body.name === "string" ? body.name.trim().slice(0, TEAM_LIMITS.name) : "";
    if (!name) return NextResponse.json({ error: "Give the team a name." }, { status: 400 });
    patch.name = name;
  }
  if (body.permissions !== undefined) patch.permissions = normalizePermissions(body.permissions);
  await updateTeam(r.team.id, patch);
  if (body.link === "on" || body.link === "new") await setTeamLink(r.team.id, true);
  else if (body.link === "off") await setTeamLink(r.team.id, false);
  const what = [patch.name !== undefined && "renamed", patch.permissions && "access changed", body.link && `link ${body.link}`].filter(Boolean).join(", ");
  if (what) await logAudit(params.id, r.access.user.email, "team.updated", `${r.team.name}: ${what}`);
  return NextResponse.json({ ok: true, teams: await listTeams(params.id) });
}

/** Deleting a team removes every member's access along with it. */
export async function DELETE(_req: Request, { params }: { params: { id: string; teamId: string } }) {
  const r = await ownTeam(params.id, params.teamId);
  if ("error" in r) return r.error;
  await deleteTeam(r.team.id);
  await logAudit(params.id, r.access.user.email, "team.deleted", r.team.name);
  return NextResponse.json({ ok: true, teams: await listTeams(params.id) });
}
