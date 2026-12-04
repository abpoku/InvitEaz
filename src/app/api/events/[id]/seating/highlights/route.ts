import { NextResponse } from "next/server";
import { requireSeatingAccess } from "@/lib/session";
import { logAudit } from "@/lib/models/events";
import { createHighlight } from "@/lib/models/highlights";
import { HIGHLIGHT_COLORS, HIGHLIGHT_LIMITS, isHexColor } from "@/lib/highlights";

/** Owner/admin: add a guest highlight ("Wheelchair access", "Nut allergy"…). */
export async function POST(req: Request, { params }: { params: { id: string } }) {
  const access = await requireSeatingAccess(params.id);
  if (!access.ok) return NextResponse.json({ error: access.message }, { status: access.status });
  if (!access.canEditLayout) return NextResponse.json({ error: "Only the event owner or an admin can change the list of highlights." }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const name = typeof body?.name === "string" ? body.name.trim().slice(0, HIGHLIGHT_LIMITS.name) : "";
  if (!name) return NextResponse.json({ error: "Give the highlight a name." }, { status: 400 });
  const color = isHexColor(body?.color) ? body.color : HIGHLIGHT_COLORS[0];
  const made = await createHighlight(params.id, name, color);
  if ("error" in made) return NextResponse.json(made, { status: 400 });
  await logAudit(params.id, access.user.email, "highlight.created", name);
  return NextResponse.json({ highlight: made });
}
