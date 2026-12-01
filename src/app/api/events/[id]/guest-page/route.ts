import { NextResponse } from "next/server";
import { requireEventRole } from "@/lib/session";
import { getEventById, logAudit, updateEvent } from "@/lib/models/events";
import { getProgramFileMeta } from "@/lib/models/guest-page";
import { normalizeLayout, normalizeProgram } from "@/lib/guest-page";

/** Settings → Guest page: the program outline, the uploaded program file's details, and the
 * block layout of the guest invitation page. */
export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const access = await requireEventRole(params.id, "viewer");
  if (!access.ok) return NextResponse.json({ error: access.message }, { status: access.status });
  const event = await getEventById(params.id);
  if (!event) return NextResponse.json({ error: "Event not found." }, { status: 404 });
  return NextResponse.json({
    layout: normalizeLayout(event.guest_page_layout),
    program: normalizeProgram(event.program_outline),
    file: await getProgramFileMeta(params.id),
  });
}

/** Save the layout and/or the program outline (either may be omitted). Both are normalized, so
 * whatever is stored is always something the guest page can render. */
export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  const access = await requireEventRole(params.id, "admin");
  if (!access.ok) return NextResponse.json({ error: access.message }, { status: access.status });
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Nothing to save." }, { status: 400 });

  const patch: { guest_page_layout?: string; program_outline?: string | null } = {};
  if ("layout" in body) {
    if (!Array.isArray(body.layout)) return NextResponse.json({ error: "Layout must be a list of blocks." }, { status: 400 });
    patch.guest_page_layout = JSON.stringify(normalizeLayout(body.layout));
  }
  if ("program" in body) {
    if (!Array.isArray(body.program)) return NextResponse.json({ error: "The program must be a list of items." }, { status: 400 });
    const items = normalizeProgram(body.program);
    patch.program_outline = items.length ? JSON.stringify(items) : null;
  }
  if (!Object.keys(patch).length) return NextResponse.json({ error: "Nothing to save." }, { status: 400 });
  await updateEvent(params.id, patch);
  await logAudit(params.id, access.user.email, "guest_page.updated", Object.keys(patch).join(", "));
  const event = await getEventById(params.id);
  return NextResponse.json({ layout: normalizeLayout(event?.guest_page_layout ?? null), program: normalizeProgram(event?.program_outline ?? null) });
}
