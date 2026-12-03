import { getTeamByLinkToken } from "@/lib/models/support-teams";
import { hasLevel, normalizePermissions } from "@/lib/team-access";
import type { CheckinActor } from "@/lib/checkin-api";

/** A support team's no-login check-in link. It only ever opens check-in (with the team's own
 * Seating/Tickets levels deciding whether tables and balances show) — nothing else in the event.
 * `by` is the name the volunteer typed on the link page, recorded with each check-in. */
export async function checkinLinkActor(token: string, by?: string | null): Promise<CheckinActor | null> {
  const team = await getTeamByLinkToken(token);
  if (!team) return null;
  const perms = normalizePermissions(team.permissions);
  if (!hasLevel(perms, "checkin", "view")) return null;
  const who = String(by || "").trim().slice(0, 60);
  return { eventId: team.event_id, assemblyId: null, perms, actor: `${who ? `${who} · ` : ""}${team.name} check-in link` };
}
