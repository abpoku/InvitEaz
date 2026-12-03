import { NextResponse } from "next/server";
import { requireEventRole } from "@/lib/session";
import { logAudit } from "@/lib/models/events";
import { listTeams, createTeam, countTeams, TEAM_LIMITS } from "@/lib/models/support-teams";
import { normalizePermissions } from "@/lib/team-access";

/** Support teams are the owner's to manage (Overview → Support teams). */
export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const access = await requireEventRole(params.id, "owner");
  if (!access.ok) return NextResponse.json({ error: access.message }, { status: access.status });
  return NextResponse.json({ teams: await listTeams(params.id) });
}

export async function POST(req: Request, { params }: { params: { id: string } }) {
  const access = await requireEventRole(params.id, "owner");
  if (!access.ok) return NextResponse.json({ error: access.message }, { status: access.status });
  let body: any = {};
  try { body = await req.json(); } catch {}
  const name = typeof body.name === "string" ? body.name.trim().slice(0, TEAM_LIMITS.name) : "";
  if (!name) return NextResponse.json({ error: "Give the team a name." }, { status: 400 });
  if ((await countTeams(params.id)) >= TEAM_LIMITS.teams) return NextResponse.json({ error: `An event can have up to ${TEAM_LIMITS.teams} teams.` }, { status: 400 });
  const id = await createTeam(params.id, name, normalizePermissions(body.permissions));
  await logAudit(params.id, access.user.email, "team.created", name);
  return NextResponse.json({ ok: true, id, teams: await listTeams(params.id) });
}
