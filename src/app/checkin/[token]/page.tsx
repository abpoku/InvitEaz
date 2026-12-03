import type { Metadata } from "next";
import { CheckinLinkPage } from "@/components/checkin/CheckinLinkPage";

export const metadata: Metadata = { title: "Guest check-in", robots: { index: false, follow: false } };

/** A support team's no-login check-in link (Overview → Support teams → Check-in link). */
export default function TeamCheckinPage({ params }: { params: { token: string } }) {
  return <CheckinLinkPage token={params.token} />;
}
