import { NextResponse } from "next/server";
import { requireSeatingAccess } from "@/lib/session";
import { logAudit } from "@/lib/models/events";
import { applyMarks } from "@/lib/models/highlights";

/** Highlight guests (or take a highlight off them). Body: { inviteeIds, changes: [{ highlightId, on,
 * note? }] }. Anyone who can seat may do this; clone planners only for their own clone's guests
 * (others are skipped and counted). Tagging moves nobody, so it never needs approval. */
export async function POST(req: Request, { params }: { params: { id: string } }) {
  const access = await requireSeatingAccess(params.id);
  if (!access.ok) return NextResponse.json({ error: access.message }, { status: access.status });
  if (!access.canSeat) return NextResponse.json({ error: "You can view highlights but not change them." }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  if (!Array.isArray(body?.inviteeIds) || !Array.isArray(body?.changes)) return NextResponse.json({ error: "Choose guests and highlights." }, { status: 400 });
  const changes = body.changes
    .filter((c: any) => c && typeof c.highlightId === "string" && typeof c.on === "boolean")
    .slice(0, 50)
    .map((c: any) => ({ highlightId: c.highlightId, on: c.on, ...(c.note === undefined ? {} : { note: typeof c.note === "string" ? c.note : null }) }));
  const r = await applyMarks(params.id, body.inviteeIds, changes, access.user.email, access.assemblyId);
  if ("error" in r) return NextResponse.json(r, { status: 400 });
  if (r.changed) await logAudit(params.id, access.user.email, "highlight.marked", `${r.changed} guest${r.changed === 1 ? "" : "s"}`);
  return NextResponse.json(r);
}
