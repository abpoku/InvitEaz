"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { formatCurrency, formatNumber } from "@/lib/utils";
import { KebabMenu } from "@/components/KebabMenu";
import { ShareTicketLinkModal } from "@/components/tickets/ShareTicketLinkModal";
import { ReceivePaymentModal, type PaymentTarget } from "@/components/tickets/ReceivePaymentModal";
import { EditPaymentsModal } from "@/components/tickets/EditPaymentsModal";
import { ChangeTicketTypeModal } from "@/components/tickets/ChangeTicketTypeModal";
import { RefundModal } from "@/components/tickets/RefundModal";
import { TransactionsModal } from "@/components/tickets/TransactionsModal";
import { TableExportMenu } from "@/components/TableExportMenu";
import type { ExportDoc } from "@/lib/table-export";
import { ViewToggle } from "@/components/ViewToggle";
import { SortTh, useTableSort } from "@/components/SortableHeader";
import { SortSelect, MobileListHeader } from "@/components/MobileList";
import { sortRows, type SortValue } from "@/lib/table-sort";
import type { TicketingSummary } from "@/lib/models/ticketing";

type View = "individual" | "group";
type Dialog =
  | { kind: "receive"; target?: PaymentTarget } // no target = the top-of-page button: pick who first
  | { kind: "edit"; target: PaymentTarget }
  | { kind: "tier"; target: PaymentTarget }
  | { kind: "refund"; target: PaymentTarget }
  | { kind: "share"; target: PaymentTarget };

type RsvpFilter = "all" | "attending" | "maybe" | "declined" | "no_response";
type PayFilter = "all" | "due" | "paid" | "credit" | "none";

const NO_TIER = "__none__";

function rsvpMatches(status: string | null, f: RsvpFilter) {
  if (f === "all") return true;
  if (f === "no_response") return status === null;
  return status === f;
}

/** Same four buckets the Receive-payment picker uses, so the two never describe a row differently. */
function payMatches(owed: number, balance: number, f: PayFilter) {
  if (f === "all") return true;
  if (f === "due") return balance > 0;
  if (f === "credit") return balance < 0;
  if (f === "paid") return owed > 0 && balance === 0;
  return owed === 0 && balance === 0;
}

/** A phone card's Owed / Paid / Balance, side by side — the same colors and wording as the table. */
function MoneyStrip({ owedCents, paidCents, balanceCents, paidNote }: { owedCents: number; paidCents: number; balanceCents: number; paidNote?: string }) {
  return (
    <dl className="mt-2 grid grid-cols-3 gap-2 text-sm">
      <div>
        <dt className="text-xs text-ink-faint">Owed</dt>
        <dd className="tabular-nums text-wine-700">{formatCurrency(owedCents)}</dd>
      </div>
      <div>
        <dt className="text-xs text-ink-faint">Paid</dt>
        <dd className="tabular-nums text-moss-600">
          {formatCurrency(paidCents)}
          {paidNote && <span className="block text-xs text-ink-faint">{paidNote}</span>}
        </dd>
      </div>
      <div>
        <dt className="text-xs text-ink-faint">{balanceCents < 0 ? "Credit" : "Balance"}</dt>
        <dd className="tabular-nums font-medium text-ink">{formatCurrency(Math.abs(balanceCents))}</dd>
      </div>
    </dl>
  );
}

export function TicketsManager({
  eventId, summary, canMutate, canShare = false, clone = null, exportContext = [],
}: {
  eventId: string;
  summary: TicketingSummary;
  canMutate: boolean;           // record payments/refunds, change ticket types
  canShare?: boolean;           // copy/text guests their ticket link (canMutate implies it)
  clone?: string | null;        // the Tickets tab's clone filter, so All transactions lists the same clone
  exportContext?: string[];
}) {
  const router = useRouter();
  const [view, setView] = useState<View>("individual");
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const showActions = canMutate || canShare;
  const [showTransactions, setShowTransactions] = useState(false);
  const [q, setQ] = useState("");
  const [rsvp, setRsvp] = useState<RsvpFilter>("all");
  const [pay, setPay] = useState<PayFilter>("all");
  const [tier, setTier] = useState("all");
  const [sort, onSort] = useTableSort("inviteaz.sort.tickets", { key: "name", dir: "asc" }, ["name", "group", "tier", "members", "owed", "paid", "balance"]);

  const groupMembers = (groupId: string) =>
    summary.invitees.filter((i) => i.groupId === groupId).map((i) => ({ id: i.inviteeId, name: i.name, tier: i.tier, declined: i.rsvpStatus === "declined", owedCents: i.owedCents }));

  const filtering = q.trim() !== "" || rsvp !== "all" || pay !== "all" || tier !== "all";
  function clearFilters() { setQ(""); setRsvp("all"); setPay("all"); setTier("all"); }

  // Column sort (the header arrows). The money columns and the name are shared by both views; the
  // rest only exist in one. A key that doesn't apply to the current view sorts by name.
  type Row = { name: string; owedCents: number; paidCents: number; balanceCents: number; groupName?: string | null; tier?: string; memberCount?: number };
  const sortValue = (row: Row): SortValue => {
    switch (sort.key) {
      case "group": return row.groupName;
      case "tier": return row.tier;
      case "members": return row.memberCount;
      case "owed": return row.owedCents;
      case "paid": return row.paidCents;
      case "balance": return row.balanceCents;
      default: return row.name;
    }
  };
  const sorted = <T extends Row>(rows: T[]) => sortRows(rows, sortValue, sort.dir, (r) => r.name);

  const invitees = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return summary.invitees
      .filter((i) => !needle || `${i.name} ${i.groupName || ""}`.toLowerCase().includes(needle))
      .filter((i) => rsvpMatches(i.rsvpStatus, rsvp))
      .filter((i) => payMatches(i.owedCents, i.balanceCents, pay))
      .filter((i) => tier === "all" || (tier === NO_TIER ? !i.tier : i.tier === tier));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [summary, q, rsvp, pay, tier]);
  const sortedInvitees = useMemo(() => sorted(invitees),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [invitees, sort]);

  // A group matches the RSVP / ticket-type filters when any member does; payment status is the group's own.
  const groups = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return summary.groups
      .filter((g) => !needle || g.name.toLowerCase().includes(needle) || groupMembers(g.groupId).some((m) => m.name.toLowerCase().includes(needle)))
      .filter((g) => rsvp === "all" || g.memberRsvpStatuses.some((s) => rsvpMatches(s, rsvp)))
      .filter((g) => payMatches(g.owedCents, g.balanceCents, pay))
      .filter((g) => tier === "all" || g.tierBreakdown.some((t) => (tier === NO_TIER ? !t.tier : t.tier === tier)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [summary, q, rsvp, pay, tier]);
  const sortedGroups = useMemo(() => sorted(groups),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [groups, sort]);

  const RSVP_LABEL: Record<string, string> = { attending: "Attending", maybe: "Maybe", declined: "Declined" };
  const PAY_LABEL: Record<PayFilter, string> = { all: "", due: "Balance due", paid: "Paid in full", credit: "Credit (overpaid)", none: "Nothing owed" };

  /** The table as it's shown — current view, filters and sort — as a file (Export menu). */
  function exportTable(): ExportDoc {
    const label = summary.fieldLabel || "Ticket type";
    const filters = [
      q.trim() && `Search: "${q.trim()}"`,
      rsvp !== "all" && (rsvp === "no_response" ? "No response" : RSVP_LABEL[rsvp]),
      pay !== "all" && PAY_LABEL[pay],
      tier !== "all" && (tier === NO_TIER ? `No ${label.toLowerCase()}` : tier),
    ].filter(Boolean);
    const context = [...exportContext, ...(filters.length ? [`Filtered: ${filters.join(" · ")} (${shown} of ${total})`] : [])];
    const base = { context, note: "Balance is what's still owed; a negative balance is a credit (overpaid)." };
    if (view === "individual") {
      return {
        ...base, title: "Tickets — individuals", fileBase: `${exportContext[0] || "event"}-tickets`,
        tables: [{
          name: "Individuals",
          columns: [{ label: "Name" }, { label: "Group/Household" }, { label }, { label: "RSVP" },
            { label: "Owed", align: "right" }, { label: "Paid", align: "right" }, { label: "Paid by group", align: "right" }, { label: "Balance", align: "right" }],
          rows: sortedInvitees.map((i) => [
            i.name, i.groupName || "", i.tier || "", i.rsvpStatus ? RSVP_LABEL[i.rsvpStatus] || i.rsvpStatus : "No response",
            { cents: i.owedCents }, { cents: i.paidCents }, { cents: i.groupShareCents }, { cents: i.balanceCents },
          ]),
        }],
      };
    }
    return {
      ...base, title: "Tickets — groups", fileBase: `${exportContext[0] || "event"}-tickets-groups`,
      tables: [{
        name: "Groups",
        columns: [{ label: "Group/Household" }, { label: "Members", align: "right" }, { label },
          { label: "Owed", align: "right" }, { label: "Paid", align: "right" }, { label: "Balance", align: "right" }],
        rows: sortedGroups.map((g) => [
          g.name, g.memberCount, g.tierBreakdown.map((t) => `${t.tier || `No ${label.toLowerCase()}`} x${t.count}`).join(", "),
          { cents: g.owedCents }, { cents: g.paidCents }, { cents: g.balanceCents },
        ]),
      }],
    };
  }

  function rowActions(target: PaymentTarget) {
    return (
      <KebabMenu
        label={`Ticket actions for ${target.label}`}
        items={[
          ...(canMutate ? [
            { label: "Edit", onSelect: () => setDialog({ kind: "edit", target }) },
            { label: "Receive payment", onSelect: () => setDialog({ kind: "receive", target }) },
            { label: "Record refund", onSelect: () => setDialog({ kind: "refund", target }) },
            { label: `Change ${summary.fieldLabel?.toLowerCase() || "ticket type"}`, onSelect: () => setDialog({ kind: "tier", target }) },
          ] : []),
          ...(canShare ? [{ label: target.type === "group" ? "Share household link" : "Share ticket link", onSelect: () => setDialog({ kind: "share", target }) }] : []),
        ]}
      />
    );
  }

  if (!summary.fieldLabel) {
    return (
      <div className="mt-6 rounded border border-brass-200 bg-brass-50 px-4 py-2.5 text-sm text-brass-600">
        Ticketing is on, but its linked field is missing — everyone shows $0 owed until it&apos;s reconfigured on Overview.
      </div>
    );
  }

  const shown = view === "individual" ? invitees.length : groups.length;
  const total = view === "individual" ? summary.invitees.length : summary.groups.length;
  // Colour key used across the Tickets page: Owed in wine, Paid in green, Balance in plain black.
  const OWED = "text-wine-700";
  const PAID = "text-moss-600";
  const BALANCE = "text-ink";

  return (
    <div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        {summary.hasGroups ? <ViewToggle value={view} onChange={setView} /> : <span />}
        <div className="flex flex-wrap items-center gap-2">
          {shown > 0 && <TableExportMenu doc={exportTable()} />}
          <button onClick={() => setShowTransactions(true)} className="btn-secondary">All transactions</button>
          {canMutate && (
            <button onClick={() => setDialog({ kind: "receive" })} className="btn-primary">Receive payment</button>
          )}
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <input
          className="input flex-1 min-w-[180px] max-w-xs"
          placeholder={view === "individual" ? "Search name or group…" : "Search group or member…"}
          aria-label="Search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <select className="input w-auto" aria-label="RSVP status" value={rsvp} onChange={(e) => setRsvp(e.target.value as RsvpFilter)}>
          <option value="all">All statuses</option>
          <option value="attending">Attending</option>
          <option value="maybe">Maybe</option>
          <option value="declined">Declined</option>
          <option value="no_response">No response</option>
        </select>
        <select className="input w-auto" aria-label="Payment status" value={pay} onChange={(e) => setPay(e.target.value as PayFilter)}>
          <option value="all">All payments</option>
          <option value="due">Balance due</option>
          <option value="paid">Paid in full</option>
          <option value="credit">Credit (overpaid)</option>
          <option value="none">Nothing owed</option>
        </select>
        <select className="input w-auto" aria-label={summary.fieldLabel} value={tier} onChange={(e) => setTier(e.target.value)}>
          <option value="all">All {summary.fieldLabel.toLowerCase()}s</option>
          {summary.tiers.map((t) => <option key={t.name} value={t.name}>{t.name}</option>)}
          <option value={NO_TIER}>No {summary.fieldLabel.toLowerCase()}</option>
        </select>
        {filtering && (
          <span className="text-sm text-ink-soft">
            Showing {formatNumber(shown)} of {formatNumber(total)} ·{" "}
            <button onClick={clearFilters} className="font-medium text-wine-500 hover:underline">Clear filters</button>
          </span>
        )}
      </div>

      <div className="relative mt-4 card overflow-x-auto">
        {view === "individual" ? (
          summary.invitees.length === 0 ? (
            <p className="p-10 text-sm text-ink-faint text-center">No invitees yet.</p>
          ) : invitees.length === 0 ? (
            <p className="p-10 text-sm text-ink-faint text-center">No one matches these filters.</p>
          ) : (
            <>
            <div className="md:hidden">
              <MobileListHeader
                sort={
                  <SortSelect
                    sort={sort}
                    onSort={onSort}
                    options={[
                      { key: "name", dir: "asc", label: "Name A–Z" },
                      { key: "name", dir: "desc", label: "Name Z–A" },
                      { key: "balance", dir: "desc", label: "Largest balance" },
                      { key: "owed", dir: "desc", label: "Most owed" },
                      { key: "paid", dir: "desc", label: "Most paid" },
                      { key: "group", dir: "asc", label: "Group" },
                      { key: "tier", dir: "asc", label: summary.fieldLabel },
                    ]}
                  />
                }
              />
              <ul className="divide-y divide-paper-line">
                {sortedInvitees.map((inv) => (
                  <li key={inv.inviteeId} className="flex items-start gap-1 pl-4 pr-2 py-1">
                    <div className="min-w-0 flex-1 py-2.5">
                      <p className="text-ink font-medium break-words">{inv.name}</p>
                      <p className="mt-0.5 text-sm text-ink-faint">
                        {[inv.groupName, inv.tier || `No ${summary.fieldLabel?.toLowerCase() || "ticket type"}`].filter(Boolean).join(" · ")}
                        {inv.rsvpStatus === "declined" && " · Declined — no ticket"}
                      </p>
                      <MoneyStrip
                        owedCents={inv.owedCents} paidCents={inv.paidCents} balanceCents={inv.balanceCents}
                        paidNote={inv.groupShareCents !== 0 ? `incl. ${formatCurrency(inv.groupShareCents)} from group` : undefined}
                      />
                    </div>
                    {showActions && rowActions({ type: "invitee", id: inv.inviteeId, label: inv.name })}
                  </li>
                ))}
              </ul>
            </div>
            <table className="hidden md:table w-full min-w-[720px] text-sm">
              <thead>
                <tr className="border-b border-paper-line text-left text-ink-faint">
                  <SortTh label="Name" column="name" sort={sort} onSort={onSort} />
                  <SortTh label="Group/Household" column="group" sort={sort} onSort={onSort} />
                  <SortTh label={summary.fieldLabel} column="tier" sort={sort} onSort={onSort} />
                  <SortTh label="Owed" column="owed" sort={sort} onSort={onSort} firstDir="desc" />
                  <SortTh label="Paid" column="paid" sort={sort} onSort={onSort} firstDir="desc" />
                  <SortTh label="Balance" column="balance" sort={sort} onSort={onSort} firstDir="desc" />
                  {showActions && <th className="px-3 py-3"><span className="sr-only">Actions</span></th>}
                </tr>
              </thead>
              <tbody>
                {sortedInvitees.map((inv) => (
                  <tr key={inv.inviteeId} className="border-b border-paper-line last:border-0 hover:bg-paper-soft/40">
                    <td className="px-5 py-3 text-ink whitespace-nowrap">{inv.name}</td>
                    <td className="px-5 py-3 text-ink-soft whitespace-nowrap">{inv.groupName || "—"}</td>
                    <td className="px-5 py-3 text-ink-soft whitespace-nowrap">{inv.tier || "—"}</td>
                    <td className={`px-5 py-3 whitespace-nowrap ${OWED}`}>
                      {formatCurrency(inv.owedCents)}
                      {inv.rsvpStatus === "declined" && <span className="block text-xs text-ink-faint">Declined — no ticket</span>}
                    </td>
                    <td className={`px-5 py-3 whitespace-nowrap ${PAID}`}>
                      {formatCurrency(inv.paidCents)}
                      {inv.groupShareCents !== 0 && (
                        <span className="block text-xs text-ink-faint">incl. {formatCurrency(inv.groupShareCents)} from group</span>
                      )}
                    </td>
                    <td className={`px-5 py-3 whitespace-nowrap ${BALANCE}`}>
                      {inv.balanceCents < 0 ? `${formatCurrency(-inv.balanceCents)} credit` : formatCurrency(inv.balanceCents)}
                    </td>
                    {showActions && (
                      <td className="px-3 py-1.5 text-right whitespace-nowrap w-12">
                        {rowActions({ type: "invitee", id: inv.inviteeId, label: inv.name })}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            </>
          )
        ) : summary.groups.length === 0 ? (
          <p className="p-10 text-sm text-ink-faint text-center">No groups yet.</p>
        ) : groups.length === 0 ? (
          <p className="p-10 text-sm text-ink-faint text-center">No groups match these filters.</p>
        ) : (
          <>
          <div className="md:hidden">
            <MobileListHeader
              sort={
                <SortSelect
                  sort={sort}
                  onSort={onSort}
                  options={[
                    { key: "name", dir: "asc", label: "Name A–Z" },
                    { key: "name", dir: "desc", label: "Name Z–A" },
                    { key: "balance", dir: "desc", label: "Largest balance" },
                    { key: "owed", dir: "desc", label: "Most owed" },
                    { key: "paid", dir: "desc", label: "Most paid" },
                    { key: "members", dir: "desc", label: "Most members" },
                  ]}
                />
              }
            />
            <ul className="divide-y divide-paper-line">
              {sortedGroups.map((g) => (
                <li key={g.groupId} className="flex items-start gap-1 pl-4 pr-2 py-1">
                  <div className="min-w-0 flex-1 py-2.5">
                    <p className="text-ink font-medium break-words">{g.name}</p>
                    <p className="mt-0.5 text-sm text-ink-faint">
                      {g.memberCount} member{g.memberCount === 1 ? "" : "s"}
                      {g.tierBreakdown.length > 0 && ` · ${g.tierBreakdown.map((t) => `${t.tier || "No tier"} x${t.count}`).join(", ")}`}
                    </p>
                    <MoneyStrip owedCents={g.owedCents} paidCents={g.paidCents} balanceCents={g.balanceCents} />
                  </div>
                  {showActions && rowActions({ type: "group", id: g.groupId, label: g.name })}
                </li>
              ))}
            </ul>
          </div>
          <table className="hidden md:table w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-b border-paper-line text-left text-ink-faint">
                <SortTh label="Name" column="name" sort={sort} onSort={onSort} />
                <SortTh label="Members" column="members" sort={sort} onSort={onSort} firstDir="desc" />
                {/* A per-type breakdown list — nothing meaningful to order by. */}
                <th className="px-5 py-3 font-medium whitespace-nowrap">{summary.fieldLabel}</th>
                <SortTh label="Owed" column="owed" sort={sort} onSort={onSort} firstDir="desc" />
                <SortTh label="Paid" column="paid" sort={sort} onSort={onSort} firstDir="desc" />
                <SortTh label="Balance" column="balance" sort={sort} onSort={onSort} firstDir="desc" />
                {showActions && <th className="px-3 py-3"><span className="sr-only">Actions</span></th>}
              </tr>
            </thead>
            <tbody>
              {sortedGroups.map((g) => (
                <tr key={g.groupId} className="border-b border-paper-line last:border-0 hover:bg-paper-soft/40">
                  <td className="px-5 py-3 text-ink whitespace-nowrap">{g.name}</td>
                  <td className="px-5 py-3 text-ink-soft whitespace-nowrap">{g.memberCount} member{g.memberCount === 1 ? "" : "s"}</td>
                  <td className="px-5 py-3 text-ink-soft whitespace-nowrap">
                    {g.tierBreakdown.map((t) => `${t.tier || "No tier"} x${t.count}`).join(", ") || "—"}
                  </td>
                  <td className={`px-5 py-3 whitespace-nowrap ${OWED}`}>{formatCurrency(g.owedCents)}</td>
                  <td className={`px-5 py-3 whitespace-nowrap ${PAID}`}>{formatCurrency(g.paidCents)}</td>
                  <td className={`px-5 py-3 whitespace-nowrap ${BALANCE}`}>
                    {g.balanceCents < 0 ? `${formatCurrency(-g.balanceCents)} credit` : formatCurrency(g.balanceCents)}
                  </td>
                  {showActions && (
                    <td className="px-3 py-1.5 text-right whitespace-nowrap w-12">
                      {rowActions({ type: "group", id: g.groupId, label: g.name })}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          </>
        )}
      </div>

      {showTransactions && (
        <TransactionsModal eventId={eventId} clone={clone} donationsLabel={summary.donations.label} context={exportContext} onClose={() => setShowTransactions(false)} />
      )}
      {dialog?.kind === "receive" && (
        <ReceivePaymentModal
          eventId={eventId}
          summary={summary}
          target={dialog.target}
          onClose={() => setDialog(null)}
          onSaved={() => router.refresh()}
        />
      )}
      {dialog?.kind === "edit" && (
        <EditPaymentsModal
          eventId={eventId}
          target={dialog.target}
          members={dialog.target.type === "group" ? groupMembers(dialog.target.id) : []}
          donations={summary.donations}
          onClose={() => setDialog(null)}
          onChanged={() => router.refresh()}
          onReceive={() => setDialog({ kind: "receive", target: dialog.target })}
          onRefund={() => setDialog({ kind: "refund", target: dialog.target })}
        />
      )}
      {dialog?.kind === "refund" && (
        <RefundModal
          eventId={eventId}
          target={dialog.target}
          donationsLabel={summary.donations.label}
          onClose={() => setDialog(null)}
          onSaved={() => router.refresh()}
        />
      )}
      {dialog?.kind === "share" && (
        <ShareTicketLinkModal eventId={eventId} eventName={exportContext[0] || "the event"} target={dialog.target} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === "tier" && (
        <ChangeTicketTypeModal
          eventId={eventId}
          target={dialog.target}
          fieldLabel={summary.fieldLabel || "Ticket type"}
          tiers={summary.tiers}
          members={
            dialog.target.type === "group"
              ? groupMembers(dialog.target.id)
              : summary.invitees.filter((i) => i.inviteeId === dialog.target.id).map((i) => ({ id: i.inviteeId, name: i.name, tier: i.tier, declined: i.rsvpStatus === "declined" }))
          }
          onClose={() => setDialog(null)}
          onSaved={() => router.refresh()}
        />
      )}
    </div>
  );
}
