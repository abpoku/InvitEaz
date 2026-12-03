import { NextResponse } from "next/server";
import { checkinLinkActor } from "@/lib/checkin-link";
import { checkinScan } from "@/lib/checkin-api";

export async function POST(req: Request, { params }: { params: { token: string } }) {
  const a = await checkinLinkActor(params.token);
  if (!a) return NextResponse.json({ error: "This check-in link isn't active. Ask the event organizer for a new one." }, { status: 404 });
  return checkinScan(a, req);
}
