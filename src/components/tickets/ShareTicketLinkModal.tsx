"use client";

import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Modal } from "@/components/Modal";
import { toE164, personalize, smsHref, isAppleDevice } from "@/lib/phone-text";
import type { PaymentTarget } from "@/components/tickets/ReceivePaymentModal";

const TEXT = "Hi {first_name}, here's your invitation and ticket for {event}: {link}";

/** Copy or text a guest their own invitation (ticket) link — a household gets its group link. Also
 * shows the link as a QR code, so someone at a desk can have the guest scan it with their phone. */
export function ShareTicketLinkModal({ eventId, eventName, target, onClose }: {
  eventId: string; eventName: string; target: PaymentTarget; onClose: () => void;
}) {
  const [data, setData] = useState<{ path: string; name: string; recipient: { firstName: string; name: string; phone: string } | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [apple, setApple] = useState(false);

  useEffect(() => {
    setApple(isAppleDevice(navigator.userAgent));
    (async () => {
      try {
        const res = await fetch(`/api/events/${eventId}/ticketing/link?${target.type}=${encodeURIComponent(target.id)}`);
        let d: any = {};
        try { d = await res.json(); } catch {}
        if (!res.ok) return setError(d.error || "We couldn't get this link.");
        setData(d);
      } catch {
        setError("We couldn't reach the server. Check your connection and try again.");
      }
    })();
  }, [eventId, target.type, target.id]);

  const url = data ? `${window.location.origin}${data.path}` : "";
  const phone = data?.recipient ? toE164(data.recipient.phone) : null;
  const sms = data?.recipient && phone
    ? smsHref(phone, personalize(TEXT, { firstName: data.recipient.firstName, name: data.recipient.name, event: eventName, link: url }), apple)
    : null;

  async function copy() {
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1600); } catch {}
  }

  return (
    <Modal title={`Share ${target.type === "group" ? "household" : "ticket"} link`} onClose={onClose}>
      {error ? (
        <p className="text-sm text-clay-600">{error}</p>
      ) : !data ? (
        <p className="text-sm text-ink-faint">Loading…</p>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-ink-soft">
            {target.type === "group"
              ? <>The household link for <span className="text-ink">{data.name}</span>: everyone in it can RSVP, see their tickets and balance, and show their check-in code at the door.</>
              : <><span className="text-ink">{data.name}</span>&apos;s invitation link: their RSVP, ticket and balance, and their check-in code for the door.</>}
          </p>
          <div className="flex justify-center rounded border border-paper-line bg-white p-4">
            <QRCodeSVG value={url} size={160} fgColor="#1E2233" />
          </div>
          <input className="input text-sm" readOnly value={url} onFocus={(e) => e.currentTarget.select()} aria-label="Link" />
          <div className="flex flex-wrap gap-2">
            <button onClick={copy} className="btn-primary">{copied ? "Copied!" : "Copy link"}</button>
            {sms
              ? <a href={sms} className="btn-secondary">Text to {data.recipient!.firstName}</a>
              : <span className="self-center text-xs text-ink-faint">No phone number on file to text.</span>}
          </div>
        </div>
      )}
    </Modal>
  );
}
