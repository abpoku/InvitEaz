import { NextResponse } from "next/server";
import { resolveGroupToken, GroupRsvpError } from "@/lib/models/group-rsvp";
import { getProgramFile, programFileResponse } from "@/lib/models/guest-page";

// Public: the group's rsvp_token is the credential, exactly like /api/g/[token].
export async function GET(_req: Request, { params }: { params: { token: string } }) {
  try {
    const { event } = await resolveGroupToken(params.token);
    const file = await getProgramFile(event.id);
    if (!file) return NextResponse.json({ error: "There's no program file for this event." }, { status: 404 });
    return programFileResponse(file);
  } catch (err) {
    if (err instanceof GroupRsvpError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }
}
