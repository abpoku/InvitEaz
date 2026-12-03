import { NextResponse } from "next/server";
import { requireAssemblyScope } from "@/lib/session";
import { query, queryOne } from "@/lib/db";
import { canManageInvitee, canManageGroup, getGroupById, getInviteeById } from "@/lib/models/invitees";
import { fullName } from "@/lib/utils";

/** "Share ticket link" on the Tickets tab: the guest's own invitation link (/r/), or a household's
 * group link (/g/), plus who to text it to. Needs Tickets "Send ticket links" or above (planners
 * who can record payments have it too); viewers can't. Clone planners only for their clone. */
export async function GET(req: Request, { params }: { params: { id: string } }) {
  const access = await requireAssemblyScope(params.id, ["tickets", "share"]);
  if (!access.ok) return NextResponse.json({ error: access.message }, { status: access.status });
  if (access.role === "viewer") return NextResponse.json({ error: "You don't have permission to do this." }, { status: 403 });

  const url = new URL(req.url);
  const inviteeId = url.searchParams.get("invitee");
  const groupId = url.searchParams.get("group");

  if (inviteeId) {
    const invitee = await getInviteeById(inviteeId);
    if (!invitee || invitee.event_id !== params.id || !invitee.active || !(await canManageInvitee(inviteeId, params.id, access.assemblyId))) {
      return NextResponse.json({ error: "Guest not found." }, { status: 404 });
    }
    const inv = await queryOne<{ token: string }>("SELECT token FROM invitations WHERE invitee_id = ? ORDER BY created_at ASC LIMIT 1", [inviteeId]);
    if (!inv) return NextResponse.json({ error: "This guest doesn't have an invitation link yet." }, { status: 404 });
    const name = fullName(invitee.first_name, invitee.last_name);
    return NextResponse.json({ path: `/r/${inv.token}`, name, recipient: invitee.phone ? { firstName: invitee.first_name, name, phone: invitee.phone } : null });
  }

  if (groupId) {
    const group = await getGroupById(groupId);
    if (!group || group.event_id !== params.id || !(await canManageGroup(groupId, params.id, access.assemblyId))) {
      return NextResponse.json({ error: "Household not found." }, { status: 404 });
    }
    // Sent to the leader if they have a phone, else the first member who does — same as the Invitees tab.
    const members = await query<{ id: string; first_name: string; last_name: string; phone: string | null }>(
      "SELECT id, first_name, last_name, phone FROM invitees WHERE group_id = ? AND active = 1 ORDER BY created_at ASC",
      [groupId]
    );
    const withPhone = members.filter((m) => m.phone && m.phone.replace(/\D/g, "").length >= 8);
    const to = withPhone.find((m) => m.id === group.leader_invitee_id) || withPhone[0];
    return NextResponse.json({
      path: `/g/${group.rsvp_token}`,
      name: group.name,
      recipient: to ? { firstName: to.first_name, name: group.name, phone: to.phone } : null,
    });
  }

  return NextResponse.json({ error: "Choose a guest or household." }, { status: 400 });
}
