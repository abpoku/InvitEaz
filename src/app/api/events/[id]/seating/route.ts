import { NextResponse } from "next/server";
import { requireSeatingAccess } from "@/lib/session";
import { listAssemblies } from "@/lib/models/assemblies";
import { getEventById, logAudit, updateEvent } from "@/lib/models/events";
import { listItems, listSeatingGuests, listPendingRequests, supersedeStaleRequests, tableUsage } from "@/lib/models/seating";
import { listHighlights, listMarks } from "@/lib/models/highlights";

/** Everything the Seating tab shows. Everyone with seating access — clone planners included — sees
 * the whole floor and every seated guest (with their clone), so they can see who sits where; what a
 * clone planner may *change* is limited to their own clone (enforced in seatGuests). Unseated guests
 * from other clones aren't sent to a clone planner (they can't seat them), nor are other clones'
 * pending requests. */
export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const access = await requireSeatingAccess(params.id);
  if (!access.ok) return NextResponse.json({ error: access.message }, { status: access.status });

  await supersedeStaleRequests(params.id);
  const [items, usage, guests, requests, clones, event, highlights, marks] = await Promise.all([
    listItems(params.id),
    tableUsage(params.id),
    listSeatingGuests(params.id, null),
    listPendingRequests(params.id, access.assemblyId),
    listAssemblies(params.id),
    getEventById(params.id),
    listHighlights(params.id),
    listMarks(params.id),
  ]);
  const shown = access.assemblyId ? guests.filter((g) => g.table_id || g.assembly_id === access.assemblyId) : guests;
  const byId = new Map(shown.map((g) => [g.id, g]));
  return NextResponse.json({
    items,
    usage,
    guests: shown,
    highlights,
    // Highlights on the guests this viewer sees. A clone planner sees which highlights other clones'
    // seated guests carry (it matters where they sit) but not the notes, which can be medical.
    marks: marks.filter((m) => byId.has(m.invitee_id)).map((m) => (
      access.assemblyId && byId.get(m.invitee_id)!.assembly_id !== access.assemblyId ? { ...m, note: null } : m
    )),
    requests,
    clones: clones.map((c, index) => ({ id: c.id, name: c.name, index })),
    guestsCanSee: !!event?.seating_visible,
    me: {
      role: access.role,
      email: access.user.email,
      assemblyId: access.assemblyId,
      canEditLayout: access.canEditLayout,
      canSeat: access.canSeat,
      canApprove: access.canApprove,
      needsApproval: access.needsApproval,
    },
  });
}

/** Owner/admin: share seating with guests (or stop). Guests then see their table, tablemates and
 * where it is on the floor on their invitation links. */
export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  const access = await requireSeatingAccess(params.id);
  if (!access.ok) return NextResponse.json({ error: access.message }, { status: access.status });
  if (!access.canEditLayout) return NextResponse.json({ error: "Only the event owner or an admin can share seating with guests." }, { status: 403 });
  const body = await req.json().catch(() => null);
  if (typeof body?.guestsCanSee !== "boolean") return NextResponse.json({ error: "guestsCanSee must be true or false." }, { status: 400 });
  await updateEvent(params.id, { seating_visible: body.guestsCanSee ? 1 : 0 });
  await logAudit(params.id, access.user.email, body.guestsCanSee ? "seating.shared" : "seating.unshared", "");
  return NextResponse.json({ guestsCanSee: body.guestsCanSee });
}
