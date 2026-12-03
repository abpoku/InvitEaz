import { NextResponse } from "next/server";
import { requireEventRole } from "@/lib/session";
import { logAudit } from "@/lib/models/events";
import { createPickupItem, countPickupItems } from "@/lib/models/pickups";
import { normalizePickupRule, PICKUP_LIMITS } from "@/lib/pickups";
import { pickupsPayload, cleanItem } from "@/lib/pickups-api";

/** The Overview Pickups card: items, live totals, and the fields conditions can use. */
export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const access = await requireEventRole(params.id, "viewer");
  if (!access.ok) return NextResponse.json({ error: access.message }, { status: access.status });
  return NextResponse.json(await pickupsPayload(params.id));
}

export async function POST(req: Request, { params }: { params: { id: string } }) {
  const access = await requireEventRole(params.id, "admin");
  if (!access.ok) return NextResponse.json({ error: access.message }, { status: access.status });
  let body: any = {};
  try { body = await req.json(); } catch {}
  const item = cleanItem(body);
  if ("error" in item) return NextResponse.json(item, { status: 400 });
  if ((await countPickupItems(params.id)) >= PICKUP_LIMITS.items) return NextResponse.json({ error: `An event can have up to ${PICKUP_LIMITS.items} pickup items.` }, { status: 400 });
  const id = await createPickupItem(params.id, { ...item, rule: normalizePickupRule(body.rule) });
  await logAudit(params.id, access.user.email, "pickup.created", item.name);
  return NextResponse.json({ ok: true, id, ...(await pickupsPayload(params.id)) });
}
