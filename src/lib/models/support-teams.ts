import { randomBytes } from "crypto";
import { query, queryOne, exec } from "@/lib/db";
import { newId } from "@/lib/utils";
import { normalizePermissions, type Permissions } from "@/lib/team-access";

/** Support teams (Overview → Support teams): named groups of helpers, each with its own level per
 * feature. Members are event_members rows (role 'support', team_id) — invited by email like any
 * planner, signing in with their own account. A team can also have one no-login check-in link. */

export interface TeamRow { id: string; event_id: string; name: string; permissions: string; link_token: string | null; created_at: string }

export interface TeamMember { id: string; email: string; name: string | null; status: "active" | "pending" }

export interface Team { id: string; name: string; permissions: Permissions; linkToken: string | null; members: TeamMember[] }

export const TEAM_LIMITS = { teams: 20, membersPerEvent: 200, name: 60 };

export async function listTeams(eventId: string): Promise<Team[]> {
  const [teams, members] = await Promise.all([
    query<TeamRow>("SELECT * FROM support_teams WHERE event_id = ? ORDER BY created_at ASC", [eventId]),
    query<{ id: string; team_id: string; invited_email: string; status: string; first_name: string | null; last_name: string | null; email: string | null }>(
      `SELECT em.id, em.team_id, em.invited_email, em.status, u.first_name, u.last_name, u.email
       FROM event_members em LEFT JOIN users u ON u.id = em.user_id
       WHERE em.event_id = ? AND em.role = 'support' ORDER BY em.created_at ASC`,
      [eventId]
    ),
  ]);
  return teams.map((t) => ({
    id: t.id,
    name: t.name,
    permissions: normalizePermissions(t.permissions),
    linkToken: t.link_token,
    members: members.filter((m) => m.team_id === t.id).map((m) => ({
      id: m.id,
      email: m.email || m.invited_email,
      name: [m.first_name, m.last_name].filter(Boolean).join(" ") || null,
      status: m.status === "active" ? "active" : "pending",
    })),
  }));
}

export async function getTeam(teamId: string): Promise<TeamRow | undefined> {
  return queryOne<TeamRow>("SELECT * FROM support_teams WHERE id = ?", [teamId]);
}

export async function countTeams(eventId: string): Promise<number> {
  const row = await queryOne<{ n: number }>("SELECT COUNT(*)::int as n FROM support_teams WHERE event_id = ?", [eventId]);
  return Number(row?.n || 0);
}

export async function createTeam(eventId: string, name: string, permissions: Permissions): Promise<string> {
  const id = newId("team");
  await exec("INSERT INTO support_teams (id, event_id, name, permissions) VALUES (?, ?, ?, ?)", [id, eventId, name, JSON.stringify(normalizePermissions(permissions))]);
  return id;
}

export async function updateTeam(teamId: string, patch: { name?: string; permissions?: Permissions }): Promise<void> {
  if (patch.name !== undefined) await exec("UPDATE support_teams SET name = ? WHERE id = ?", [patch.name, teamId]);
  if (patch.permissions !== undefined) await exec("UPDATE support_teams SET permissions = ? WHERE id = ?", [JSON.stringify(normalizePermissions(patch.permissions)), teamId]);
}

/** Deleting a team removes its members' access too (event_members.team_id ON DELETE CASCADE). */
export async function deleteTeam(teamId: string): Promise<void> {
  await exec("DELETE FROM support_teams WHERE id = ?", [teamId]);
}

/** Turn the no-login check-in link on (a fresh token), off (NULL — the old link stops working), or
 * replace it with a new one. */
export async function setTeamLink(teamId: string, on: boolean): Promise<string | null> {
  const token = on ? randomBytes(24).toString("base64url") : null;
  await exec("UPDATE support_teams SET link_token = ? WHERE id = ?", [token, teamId]);
  return token;
}

export async function getTeamByLinkToken(token: string): Promise<TeamRow | undefined> {
  if (!token || token.length < 20) return undefined;
  return queryOne<TeamRow>("SELECT * FROM support_teams WHERE link_token = ?", [token]);
}

export async function countSupportMembers(eventId: string): Promise<number> {
  const row = await queryOne<{ n: number }>("SELECT COUNT(*)::int as n FROM event_members WHERE event_id = ? AND role = 'support'", [eventId]);
  return Number(row?.n || 0);
}

/** Someone already on the event in any role (planner or another team) can't be added twice — one
 * person, one role per event, the same rule getMembership relies on. */
export async function findMemberByEmail(eventId: string, email: string) {
  return queryOne<{ id: string; role: string }>(
    `SELECT em.id, em.role FROM event_members em LEFT JOIN users u ON u.id = em.user_id
     WHERE em.event_id = ? AND (lower(em.invited_email) = ? OR lower(u.email) = ?)`,
    [eventId, email, email]
  );
}

export async function addTeamMember(eventId: string, teamId: string, email: string): Promise<{ id: string; isNewUser: boolean }> {
  const lower = email.trim().toLowerCase();
  const user = await queryOne<{ id: string }>("SELECT id FROM users WHERE email = ?", [lower]);
  const id = newId("mem");
  await exec(
    "INSERT INTO event_members (id, event_id, user_id, invited_email, role, team_id, status) VALUES (?, ?, ?, ?, 'support', ?, ?)",
    [id, eventId, user?.id || null, lower, teamId, user ? "active" : "pending"]
  );
  return { id, isNewUser: !user };
}

export async function getTeamMember(memberId: string) {
  return queryOne<{ id: string; event_id: string; team_id: string | null; role: string; invited_email: string }>(
    "SELECT id, event_id, team_id, role, invited_email FROM event_members WHERE id = ?",
    [memberId]
  );
}

export async function removeTeamMember(memberId: string): Promise<void> {
  await exec("DELETE FROM event_members WHERE id = ? AND role = 'support'", [memberId]);
}
