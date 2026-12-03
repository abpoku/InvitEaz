import { NextResponse } from "next/server";
import { requireEventRole } from "@/lib/session";
import { logAudit } from "@/lib/models/events";
import { getPickupItem, updatePickupItem, deletePickupItem, movePickupItem } from "@/lib/models/pickups";
import { normalizePickupRule } from "@/lib/pickups";
import { pickupsPayload, cleanItem } from "@/lib/pickups-api";

async function own(eventId: string, itemId: string) {
  const access = await requireEventRole(eventId, "admin");
  if (!access.ok) return { error: NextResponse.json({ error: access.message }, { status: access.status }) };
  const item = await getPickupItem(itemId);
  if (!item || item.event_id !== eventId) return { error: NextResponse.json({ error: "Item not found." }, { status: 404 }) };
  return { access, item };
}

/** Edit name/description/rule, switch it on/off (`active`), or move it up/down (`move`: -1 | 1). */
export async function PATCH(req: Request, { params }: { params: { id: string; itemId: string } }) {
  const r = await own(params.id, params.itemId);
  if ("error" in r) return r.error;
  let body: any = {};
  try { body = await req.json(); } catch {}
  if (body.move === -1 || body.move === 1) {
    await movePickupItem(params.id, r.item.id, body.move);
    return NextResponse.json({ ok: true, ...(await pickupsPayload(params.id)) });
  }
  const patch: Parameters<typeof updatePickupItem>[1] = {};
  if (body.name !== undefined) {
    const c = cleanItem(body);
    if ("error" in c) return NextResponse.json(c, { status: 400 });
    patch.name = c.name;
    patch.description = c.description;
  }
  if (body.rule !== undefined) patch.rule = normalizePickupRule(body.rule);
  if (typeof body.active === "boolean") patch.active = body.active;
  await updatePickupItem(r.item.id, patch);
  await logAudit(params.id, r.access.user.email, "pickup.updated", r.item.name);
  return NextResponse.json({ ok: true, ...(await pickupsPayload(params.id)) });
}

/** Deleting an item also deletes its handout records. */
export async function DELETE(_req: Request, { params }: { params: { id: string; itemId: string } }) {
  const r = await own(params.id, params.itemId);
  if ("error" in r) return r.error;
  await deletePickupItem(r.item.id);
  await logAudit(params.id, r.access.user.email, "pickup.deleted", r.item.name);
  return NextResponse.json({ ok: true, ...(await pickupsPayload(params.id)) });
}
