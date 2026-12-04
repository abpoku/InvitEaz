import { NextResponse } from "next/server";
import { requireSeatingAccess } from "@/lib/session";
import { logAudit } from "@/lib/models/events";
import { deleteHighlight, getHighlight, moveHighlight, updateHighlight } from "@/lib/models/highlights";
import { HIGHLIGHT_LIMITS, isHexColor } from "@/lib/highlights";

type Ctx = { params: { id: string; highlightId: string } };

async function gate(ctx: Ctx) {
  const access = await requireSeatingAccess(ctx.params.id);
  if (!access.ok) return { res: NextResponse.json({ error: access.message }, { status: access.status }) };
  if (!access.canEditLayout) return { res: NextResponse.json({ error: "Only the event owner or an admin can change the list of highlights." }, { status: 403 }) };
  const h = await getHighlight(ctx.params.highlightId);
  if (!h || h.event_id !== ctx.params.id) return { res: NextResponse.json({ error: "That highlight no longer exists." }, { status: 404 }) };
  return { access, h };
}

/** Rename, recolor, or move one place up/down (`move`: -1 | 1). */
export async function PATCH(req: Request, ctx: Ctx) {
  const g = await gate(ctx);
  if ("res" in g) return g.res;
  const body = await req.json().catch(() => ({}));
  if (body?.move === -1 || body?.move === 1) {
    await moveHighlight(ctx.params.id, g.h.id, body.move);
    return NextResponse.json({ ok: true });
  }
  const patch: { name?: string; color?: string } = {};
  if (body?.name !== undefined) {
    const name = typeof body.name === "string" ? body.name.trim().slice(0, HIGHLIGHT_LIMITS.name) : "";
    if (!name) return NextResponse.json({ error: "Give the highlight a name." }, { status: 400 });
    patch.name = name;
  }
  if (body?.color !== undefined) {
    if (!isHexColor(body.color)) return NextResponse.json({ error: "Choose a color." }, { status: 400 });
    patch.color = body.color;
  }
  const err = await updateHighlight(ctx.params.id, g.h.id, patch);
  if (err) return NextResponse.json(err, { status: 400 });
  return NextResponse.json({ ok: true });
}

/** Delete a highlight; it comes off every guest who had it. */
export async function DELETE(_req: Request, ctx: Ctx) {
  const g = await gate(ctx);
  if ("res" in g) return g.res;
  await deleteHighlight(g.h.id);
  await logAudit(ctx.params.id, g.access.user.email, "highlight.deleted", g.h.name);
  return NextResponse.json({ ok: true });
}
