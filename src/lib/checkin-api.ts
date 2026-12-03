import { NextResponse } from "next/server";
import { loadCheckin, setCheckedIn, resolveScan, ScanError } from "@/lib/models/checkin";
import { logAudit } from "@/lib/models/events";
import { hasLevel, type Permissions } from "@/lib/team-access";

/** The check-in endpoints' bodies, shared by the signed-in Check-in tab (/api/events/[id]/checkin)
 * and a support team's no-login link (/api/checkin/[token]) — only how the caller is identified
 * differs. */
export interface CheckinActor { eventId: string; assemblyId: string | null; perms: Permissions; actor: string }

export async function checkinGet(a: CheckinActor) {
  return NextResponse.json(await loadCheckin(a.eventId, a.assemblyId, a.perms));
}

export async function checkinPost(a: CheckinActor, req: Request) {
  if (!hasLevel(a.perms, "checkin", "edit")) return NextResponse.json({ error: "You can see arrivals but not check guests in." }, { status: 403 });
  let body: any = {};
  try { body = await req.json(); } catch {}
  const ids: unknown = body.inviteeIds;
  if (!Array.isArray(ids) || ids.length === 0 || typeof body.checkedIn !== "boolean") {
    return NextResponse.json({ error: "Choose who to check in." }, { status: 400 });
  }
  const changed = await setCheckedIn(a.eventId, ids as string[], body.checkedIn, a.actor, a.assemblyId);
  if (changed.length) await logAudit(a.eventId, a.actor, body.checkedIn ? "checkin.in" : "checkin.undo", `${changed.length} guest${changed.length === 1 ? "" : "s"}`);
  return NextResponse.json({ ok: true, changed });
}

export async function checkinScan(a: CheckinActor, req: Request) {
  let body: any = {};
  try { body = await req.json(); } catch {}
  try {
    return NextResponse.json(await resolveScan(a.eventId, String(body.code || ""), a.assemblyId));
  } catch (e) {
    if (e instanceof ScanError) return NextResponse.json({ error: e.message }, { status: 404 });
    throw e;
  }
}
