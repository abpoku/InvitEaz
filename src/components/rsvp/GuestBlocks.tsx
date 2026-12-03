"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { CheckCircle2, ChevronDown, FileText } from "lucide-react";
import { cn, formatCurrency } from "@/lib/utils";
import { GUEST_BLOCKS, normalizeLayout, type GuestBlockId, type GuestBlockSetting, type GuestProgram } from "@/lib/guest-page";

export type GuestTickets = {
  members: { inviteeId: string; name: string; tier: string; priceCents: number; declined: boolean }[];
  owedCents: number;
  paidCents: number;
  balanceCents: number;
  donation: { label: string; cents: number } | null;
};
export type GuestRsvpStatus = "attending" | "declined" | "maybe" | null;
export type GuestCheckin = { path: string; checkedIn: boolean; pickups?: { name: string; qty: number; collected: boolean }[] };

/** The guest page's arrangeable part: each block in the planner's order (Settings → Guest page),
 * skipping hidden ones and ones with nothing to show (null). Collapsible blocks get a header the
 * guest taps to fold/unfold them. */
export function GuestBlocks({ layout, blocks, titles }: {
  layout: GuestBlockSetting[] | null | undefined;
  blocks: Partial<Record<GuestBlockId, React.ReactNode>>;
  titles?: Partial<Record<GuestBlockId, string>>;
}) {
  return (
    <>
      {normalizeLayout(layout).map((b) => {
        const content = blocks[b.id];
        if (!b.visible || !content) return null;
        return b.collapsible
          ? <CollapsibleBlock key={b.id} title={titles?.[b.id] || GUEST_BLOCKS[b.id].title} startCollapsed={b.startCollapsed}>{content}</CollapsibleBlock>
          : <div key={b.id}>{content}</div>;
      })}
    </>
  );
}

/** True inside a collapsible block: its header already shows the title, so the cards below skip theirs. */
const TitledByHeader = createContext(false);

function CollapsibleBlock({ title, startCollapsed, children }: { title: string; startCollapsed: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(!startCollapsed);
  return (
    <section className="mt-4">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className={cn("card w-full flex items-center justify-between gap-3 px-6 py-4 text-left hover:bg-paper-soft", open && "rounded-b-none border-b-0")}
      >
        <span className="font-serif text-lg text-ink">{title}</span>
        <span className="flex items-center gap-1 text-xs text-ink-faint">
          {open ? "Hide" : "Show"}
          <ChevronDown className={cn("h-4 w-4 transition-transform", open && "rotate-180")} aria-hidden="true" />
        </span>
      </button>
      {/* Open: the block's first card joins the header into one card (and drops its own title). */}
      {open && (
        <TitledByHeader.Provider value={true}>
          <div className="[&>*:first-child]:mt-0 [&>*:first-child]:rounded-t-none [&>*:first-child]:border-t-0 [&>*:first-child]:pt-2">{children}</div>
        </TitledByHeader.Provider>
      )}
    </section>
  );
}

/** The planner's program: typed outline items and/or an uploaded PDF/image. */
export function ProgramCard({ program, fileUrl }: { program: GuestProgram; fileUrl: string }) {
  const file = program.file;
  const isImage = !!file && file.type.startsWith("image/");
  const titled = useContext(TitledByHeader);
  return (
    <div className="card p-6 mt-4">
      {!titled && <p className="font-serif text-lg text-ink">Program</p>}
      {program.items.length > 0 && (
        <ol className={cn(!titled && "mt-3", "divide-y divide-paper-line border-y border-paper-line")}>
          {program.items.map((it, i) => (
            <li key={i} className="flex gap-4 py-3">
              {program.items.some((x) => x.time) && (
                <span className="w-20 shrink-0 text-sm font-medium text-wine-700 tabular-nums">{it.time}</span>
              )}
              <div className="min-w-0">
                {it.title && <p className="text-sm font-medium text-ink">{it.title}</p>}
                {it.details && <p className="mt-0.5 text-sm text-ink-soft leading-relaxed whitespace-pre-line">{it.details}</p>}
              </div>
            </li>
          ))}
        </ol>
      )}
      {file && (
        <div className={cn(program.items.length > 0 && "mt-4")}>
          {isImage && (
            <a href={fileUrl} target="_blank" rel="noopener noreferrer" className="block mt-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={fileUrl} alt="Event program" className="w-full rounded border border-paper-line" />
            </a>
          )}
          <a href={fileUrl} target="_blank" rel="noopener noreferrer" className="btn-secondary mt-3 inline-flex items-center gap-2">
            <FileText className="h-4 w-4" aria-hidden="true" />
            {isImage ? "Open full size" : "View the program (PDF)"}
          </a>
        </div>
      )}
    </div>
  );
}

export function StatusChip({ status }: { status: GuestRsvpStatus }) {
  if (status === "attending") return <span className="chip bg-moss-50 text-moss-600">Attending</span>;
  if (status === "declined") return <span className="chip bg-clay-500/10 text-clay-600">Not attending</span>;
  if (status === "maybe") return <span className="chip bg-brass-500/10 text-brass-600">Maybe</span>;
  return <span className="chip bg-ink/[0.06] text-ink-faint">No response yet</span>;
}

/** Everyone in the guest's group and where each stands. */
export function HouseholdCard({ name, members }: { name: string; members: { id: string; name: string; status: GuestRsvpStatus }[] }) {
  const attending = members.filter((m) => m.status === "attending").length;
  const titled = useContext(TitledByHeader);
  return (
    <div className="card p-6 mt-4">
      <div className="flex items-baseline justify-between gap-3">
        {titled ? <span /> : <p className="font-serif text-lg text-ink">{name}</p>}
        <p className="text-xs text-ink-faint">{attending} of {members.length} attending</p>
      </div>
      <ul className="mt-3 divide-y divide-paper-line border-y border-paper-line">
        {members.map((m) => (
          <li key={m.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
            <span className="text-ink">{m.name}</span>
            <StatusChip status={m.status} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Ticket price, payments, and balance — the same figures the planner's Tickets tab shows (both
 * come from getGroupTicketBalance / getInviteeTicketBalance). Payments are recorded by the planner;
 * there's no way to pay from here. */
export function TicketSummary({ tickets, group }: { tickets: GuestTickets; group: boolean }) {
  const { owedCents, paidCents, balanceCents } = tickets;
  const titled = useContext(TitledByHeader);
  return (
    <div className="card p-6 mt-4">
      {(!titled || (owedCents > 0 && balanceCents <= 0)) && (
        <div className="flex items-center justify-between gap-3 mb-3">
          {titled ? <span /> : <p className="font-serif text-lg text-ink">Tickets</p>}
          {owedCents > 0 && balanceCents <= 0 && <span className="chip bg-moss-50 text-moss-600">Paid in full</span>}
        </div>
      )}
      <ul className="divide-y divide-paper-line border-y border-paper-line text-sm">
        {tickets.members.map((m) => (
          <li key={m.inviteeId} className="flex items-center justify-between gap-3 py-2">
            <span className="text-ink">
              {m.name}
              {m.declined
                ? <span className="text-ink-faint"> · Declined, no ticket needed</span>
                : m.tier && <span className="text-ink-faint"> · {m.tier}</span>}
            </span>
            <span className="text-ink-soft tabular-nums">{formatCurrency(m.priceCents)}</span>
          </li>
        ))}
      </ul>
      <dl className="mt-3 space-y-1.5 text-sm">
        <div className="flex justify-between gap-3">
          <dt className="text-ink-soft">{group ? "Group ticket price" : "Ticket price"}</dt>
          <dd className="text-ink tabular-nums">{formatCurrency(owedCents)}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-ink-soft">Amount paid</dt>
          <dd className="text-ink tabular-nums">{formatCurrency(paidCents)}</dd>
        </div>
        <div className="flex justify-between gap-3 pt-2 border-t border-paper-line font-medium">
          <dt className="text-ink">{balanceCents < 0 ? "Credit" : "Balance owed"}</dt>
          <dd className={`tabular-nums ${balanceCents > 0 ? "text-wine-700" : "text-moss-600"}`}>{formatCurrency(Math.abs(balanceCents))}</dd>
        </div>
      </dl>
      {tickets.donation && tickets.donation.cents > 0 && (
        <p className="mt-3 rounded bg-moss-50 px-3 py-2 text-sm text-moss-600">
          {tickets.donation.label}: <span className="font-medium tabular-nums">{formatCurrency(tickets.donation.cents)}</span> — thank you for your generosity!
        </p>
      )}
      <p className="mt-3 text-xs text-ink-faint">Payments are recorded by the organizer. Contact them with any questions about your balance.</p>
    </div>
  );
}

/** The guest's (or household's) own invitation link as a QR code: the door team scans it on the
 * Check-in tab or a team check-in link. Shown only to guests who are attending. */
export function CheckinCard({ checkin, household }: { checkin: GuestCheckin; household?: boolean }) {
  const titled = useContext(TitledByHeader);
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);
  return (
    <div className="card p-6 mt-4">
      {!titled && <p className="font-serif text-lg text-ink">Your check-in code</p>}
      {checkin.checkedIn ? (
        <p className={cn(!titled && "mt-3", "flex items-center gap-2 text-sm text-moss-600")}>
          <CheckCircle2 className="h-5 w-5" aria-hidden="true" />{household ? "Your household is" : "You're"} checked in. Enjoy the event!
        </p>
      ) : (
        <div className={cn(!titled && "mt-3", "flex flex-col items-center gap-3 text-center")}>
          <div className="rounded-lg border border-paper-line bg-white p-3">
            {origin ? <QRCodeSVG value={`${origin}${checkin.path}`} size={180} fgColor="#1E2233" /> : <div className="h-[180px] w-[180px]" />}
          </div>
          <p className="text-sm text-ink-soft">
            Show this at the door to check in{household ? " everyone in your household who's coming" : ""}. Turning up your screen brightness helps it scan.
          </p>
        </div>
      )}
      {!!checkin.pickups?.length && (
        <div className="mt-4 border-t border-paper-line pt-3">
          <p className="text-sm text-ink">{checkin.checkedIn ? "Your items" : "At check-in you'll pick up"}</p>
          <ul className="mt-1.5 space-y-1 text-sm">
            {checkin.pickups.map((p) => (
              <li key={p.name} className="flex items-center justify-between gap-3">
                <span className="text-ink-soft"><span className="font-medium text-ink tabular-nums">{p.qty}</span> × {p.name}</span>
                {p.collected && <span className="text-xs text-moss-600">Collected</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
