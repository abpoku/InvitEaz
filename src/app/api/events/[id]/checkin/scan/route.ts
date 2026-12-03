import { NextResponse } from "next/server";
import { requireAssemblyScope } from "@/lib/session";
import { checkinScan } from "@/lib/checkin-api";

export async function POST(req: Request, { params }: { params: { id: string } }) {
  const access = await requireAssemblyScope(params.id, ["checkin", "view"]);
  if (!access.ok) return NextResponse.json({ error: access.message }, { status: access.status });
  return checkinScan({ eventId: params.id, assemblyId: access.assemblyId, perms: access.perms, actor: access.user.email }, req);
}
