import { NextResponse } from "next/server";
import { getInvitationByToken } from "@/lib/models/invitees";
import { getProgramFile, programFileResponse } from "@/lib/models/guest-page";

// Public: the invitation token is the credential, exactly like /api/rsvp/[token].
export async function GET(_req: Request, { params }: { params: { token: string } }) {
  const invitation = await getInvitationByToken(params.token);
  if (!invitation) return NextResponse.json({ error: "This invitation link isn't valid." }, { status: 404 });
  const file = await getProgramFile(invitation.event_id);
  if (!file) return NextResponse.json({ error: "There's no program file for this event." }, { status: 404 });
  return programFileResponse(file);
}
