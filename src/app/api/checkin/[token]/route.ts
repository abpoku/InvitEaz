import { NextResponse } from "next/server";
import { checkinLinkActor } from "@/lib/checkin-link";
import { checkinGet, checkinPost } from "@/lib/checkin-api";

const GONE = { error: "This check-in link isn't active. Ask the event organizer for a new one." };

export async function GET(_req: Request, { params }: { params: { token: string } }) {
  const a = await checkinLinkActor(params.token);
  if (!a) return NextResponse.json(GONE, { status: 404 });
  return checkinGet(a);
}

export async function POST(req: Request, { params }: { params: { token: string } }) {
  const a = await checkinLinkActor(params.token, req.headers.get("x-checkin-by") ? decodeURIComponent(req.headers.get("x-checkin-by")!) : null);
  if (!a) return NextResponse.json(GONE, { status: 404 });
  return checkinPost(a, req);
}
