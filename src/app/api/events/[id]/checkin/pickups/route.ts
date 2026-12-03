import { NextResponse } from "next/server";
import { requireAssemblyScope } from "@/lib/session";
import { checkinPickups } from "@/lib/checkin-api";

export async function POST(req: Request, { params }: { params: { id: string } }) {
  const access = await requireAssemblyScope(params.id, ["checkin", "edit"]);
  if (!access.ok) return NextResponse.json({ error: access.message }, { status: access.status });
  return checkinPickups({ eventId: params.id, assemblyId: access.assemblyId, perms: access.perms, actor: access.user.email }, req);
}
