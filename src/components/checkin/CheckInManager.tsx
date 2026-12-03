"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Gift, QrCode, Search, Undo2 } from "lucide-react";
import { cn, formatCurrency } from "@/lib/utils";
import { checkinStats, defaultSelection, partiesOf, partyBalance, partyMatches, type Party } from "@/lib/checkin";
import { QrScanner } from "@/components/checkin/QrScanner";
import { Modal } from "@/components/Modal";

interface Guest {
  id: string; name: string; groupId: string | null; groupName: string | null; clone: string | null;
  status: "attending" | "declined" | "maybe" | null; partySize: number;
  checkedInAt: string | null; checkedInBy: string | null; table: string | null; balanceCents: number | null;
}
interface Entry {
  itemId: string; name: string; per: "guest" | "household";
  target: { inviteeId: string } | { groupId: string };
  qty: number; held: boolean; reason: string | null;
  collected: { quantity: number; at: string; by: string | null } | null;
}
interface Data {
  eventName: string; guests: Guest[]; shows: { tables: boolean; balances: boolean }; canCheckIn: boolean;
  pickups: { byGuest: Record<string, Entry[]>; byParty: Record<string, Entry[]> } | null;
}

/** Pickup entries for a party: each member's own (only `members` if given) plus the household's. */
function entriesFor(party: Party<Guest>, data: Data, members?: string[]): Entry[] {
  if (!data.pickups) return [];
  const ids = members ?? party.members.map((m) => m.id);
  return [...ids.flatMap((id) => data.pickups!.byGuest[id] || []), ...(ids.length ? data.pickups.byParty[party.key] || [] : [])];
}

/** Entries grouped by item, for "4 × Drink ticket (Lily 2, Maria 2)". */
function byItem(entries: Entry[]) {
  const map = new Map<string, { itemId: string; name: string; entries: Entry[] }>();
  for (const e of entries) {
    const g = map.get(e.itemId) || { itemId: e.itemId, name: e.name, entries: [] };
    g.entries.push(e);
    map.set(e.itemId, g);
  }
  return Array.from(map.values());
}
const sum = (es: Entry[]) => es.reduce((n, e) => n + e.qty, 0);
const ref = (e: Entry) => ({ itemId: e.itemId, ...e.target });

type Filter = "all" | "waiting" | "arrived";

const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

/** The door: search or scan a guest, check them (or their whole household) in, undo. Used by the
 * Check-in tab (`api` = /api/events/[id]/checkin) and a support team's no-login link
 * (`api` = /api/checkin/[token], with `by` = the name the volunteer typed). Refreshes every 15s so
 * several phones at several doors stay in step. */
export function CheckInManager({ api, by }: { api: string; by?: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [scanning, setScanning] = useState(false);
  const [sheet, setSheet] = useState<{ party: string; focus: string | null; selected: string[]; skip: string[] } | null>(null);
  const [notice, setNotice] = useState<{ text: string; undo?: string[]; tone?: "error" } | null>(null);
  const [busy, setBusy] = useState(false);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async (): Promise<Data | null> => {
    try {
      const res = await fetch(api, { cache: "no-store" });
      let d: any = {};
      try { d = await res.json(); } catch {}
      if (!res.ok) { setError(d.error || "We couldn't load the guest list."); return null; }
      setError(null);
      setData(d);
      return d;
    } catch {
      return null; // keep showing what we have; the next refresh will try again
    }
  }, [api]);

  useEffect(() => {
    load();
    const id = setInterval(() => { if (document.visibilityState === "visible") load(); }, 15000);
    const onVis = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", onVis); };
  }, [load]);

  function flash(n: typeof notice) {
    setNotice(n);
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(null), n?.undo ? 8000 : 5000);
  }

  const parties = useMemo(() => (data ? partiesOf(data.guests) : []), [data]);
  const stats = useMemo(() => checkinStats(data?.guests || []), [data]);
  // Guests who declined (and haven't turned up) stay off the list until someone searches for them,
  // so the door sees who's expected; a decliner who arrives anyway is one search away.
  const declinedOnly = (p: Party<Guest>) => p.members.every((m) => m.status === "declined" && !m.checkedInAt);
  const searching = q.trim().length > 0;
  const hiddenDeclined = useMemo(() => (searching ? 0 : parties.filter(declinedOnly).length), [parties, searching]);
  const shown = useMemo(() => parties.filter((p) => partyMatches(p, q) && (searching || !declinedOnly(p)) && (
    filter === "all" ? true
      : filter === "arrived" ? p.members.some((m) => m.checkedInAt)
      : p.members.some((m) => !m.checkedInAt && m.status !== "declined")
  )), [parties, q, filter, searching]);

  async function setIn(ids: string[], on: boolean) {
    if (!ids.length || busy) return;
    setBusy(true);
    try {
      const res = await fetch(api, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(by ? { "X-Checkin-By": encodeURIComponent(by) } : {}) },
        body: JSON.stringify({ inviteeIds: ids, checkedIn: on }),
      });
      let d: any = {};
      try { d = await res.json(); } catch {}
      if (!res.ok) { flash({ text: d.error || "That didn't save. Please try again.", tone: "error" }); return; }
      const names = (data?.guests || []).filter((g) => ids.includes(g.id)).map((g) => g.name.split(" ")[0]);
      const who = names.length <= 3 ? names.join(", ").replace(/, ([^,]*)$/, " & $1") : `${names.length} guests`;
      if (on) flash({ text: d.changed?.length ? `Checked in ${who}` : `${who} ${names.length === 1 ? "was" : "were"} already checked in`, undo: d.changed });
      else flash({ text: `Undid check-in for ${who}` });
      await load();
    } catch {
      flash({ text: "We couldn't reach the server. Check your connection and try again.", tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  async function scanned(code: string) {
    setScanning(false);
    try {
      const res = await fetch(`${api}/scan`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }) });
      let d: any = {};
      try { d = await res.json(); } catch {}
      if (!res.ok) { flash({ text: d.error || "We couldn't read that code.", tone: "error" }); return; }
      const fresh = (await load()) || data;
      const p = fresh && partiesOf(fresh.guests).find((x) => x.key === (d.groupId || d.inviteeId));
      if (!p) { flash({ text: "This guest isn't on your list.", tone: "error" }); return; }
      const focus = d.groupId ? d.inviteeId : null;
      setNotice(null); // a toast would sit over the sheet's buttons
      setSheet({ party: p.key, focus, selected: defaultSelection(p, focus), skip: [] });
    } catch {
      flash({ text: "We couldn't reach the server. Check your connection and try again.", tone: "error" });
    }
  }

  function open(partyKey: string, focus: string | null) {
    const p = parties.find((x) => x.key === partyKey);
    if (p) { setNotice(null); setSheet({ party: p.key, focus, selected: defaultSelection(p, focus), skip: [] }); }
  }

  /** Record pickup items as handed out (or undo). Quiet on success; the list reloads. */
  async function handOut(entries: Entry[], on: boolean): Promise<boolean> {
    if (!entries.length) return true;
    try {
      const res = await fetch(`${api}/pickups`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(by ? { "X-Checkin-By": encodeURIComponent(by) } : {}) },
        body: JSON.stringify({ entries: entries.map(ref), collected: on }),
      });
      let d: any = {};
      try { d = await res.json(); } catch {}
      if (!res.ok) { flash({ text: d.error || "Handing out didn't save. Please try again.", tone: "error" }); return false; }
      return true;
    } catch {
      flash({ text: "We couldn't reach the server. Check your connection and try again.", tone: "error" });
      return false;
    }
  }

  /** The sheet's main button: check in whoever's ticked, then record the ticked items. */
  async function confirmSheet(party: Party<Guest>, selected: string[], toHand: Entry[]) {
    if (selected.length) await setIn(selected, true);
    if (toHand.length && (await handOut(toHand, true))) {
      if (!selected.length) flash({ text: `Handed out ${byItem(toHand).map((g) => `${sum(g.entries)} × ${g.name}`).join(", ")}` });
      await load();
    }
    setSheet(null);
  }

  const sheetParty = sheet ? parties.find((p) => p.key === sheet.party) : undefined;

  if (error && !data) return <p className="p-4 sm:p-8 text-sm text-clay-600">{error}</p>;
  if (!data) return <p className="p-4 sm:p-8 text-sm text-ink-faint">Loading guest list…</p>;

  return (
    <div className="mx-auto max-w-3xl p-4 sm:p-8">
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <Stat label="Arrived" value={stats.arrived} strong />
        <Stat label="Expected" value={stats.expected} sub={`${stats.expectedArrived} here`} />
        <Stat label="Still to come" value={Math.max(0, stats.expected - stats.expectedArrived)} sub={stats.walkIns ? `+${stats.walkIns} not on attending list` : undefined} />
      </div>

      <div className="sticky top-0 z-10 -mx-4 mt-4 bg-paper/95 px-4 py-3 backdrop-blur sm:mx-0 sm:px-0">
        <div className="flex gap-2">
          <label className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" aria-hidden="true" />
            <input
              className="input h-12 pl-9 text-base"
              placeholder="Search guest or household"
              aria-label="Search guests"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              autoComplete="off"
            />
          </label>
          <button onClick={() => { setNotice(null); setScanning(true); }} className="btn-primary h-12 shrink-0 gap-2 px-4" aria-label="Scan QR code">
            <QrCode className="h-5 w-5" aria-hidden="true" /><span className="hidden sm:inline">Scan</span>
          </button>
        </div>
        <div className="mt-2 flex gap-1.5 text-sm" role="tablist" aria-label="Show">
          {([["all", "Everyone"], ["waiting", "Not arrived"], ["arrived", "Arrived"]] as [Filter, string][]).map(([id, label]) => (
            <button key={id} role="tab" aria-selected={filter === id} onClick={() => setFilter(id)}
              className={cn("rounded-full px-3 py-1", filter === id ? "bg-ink text-white" : "bg-ink/[0.05] text-ink-soft hover:bg-ink/10")}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {!data.canCheckIn && (
        <p className="mt-2 rounded border border-brass-200 bg-brass-50 px-4 py-2 text-sm text-brass-600">You can see arrivals but not check guests in.</p>
      )}

      <ul className="mt-2 space-y-2">
        {shown.length === 0 && <li className="py-10 text-center text-sm text-ink-faint">{q ? "No guest matches that search." : "Nobody here yet."}</li>}
        {shown.map((p) => (
          <PartyCard key={p.key} party={p} data={data} busy={busy}
            onOpen={(focus) => open(p.key, focus)}
            // With items to hand out, a tap opens the sheet so the door sees what to give.
            onCheckIn={(ids) => (entriesFor(p, data, ids).some((e) => !e.collected && e.qty > 0) ? open(p.key, ids[0]) : setIn(ids, true))} />
        ))}
      </ul>

      {hiddenDeclined > 0 && filter !== "arrived" && (
        <p className="mt-3 text-center text-xs text-ink-faint">
          {hiddenDeclined} {hiddenDeclined === 1 ? "guest who declined is" : "guests who declined are"} hidden. Search by name if one turns up anyway.
        </p>
      )}

      {scanning && <QrScanner onCode={scanned} onClose={() => setScanning(false)} />}

      {sheet && sheetParty && (
        <Modal title={sheetParty.name || sheetParty.members[0].name} onClose={() => setSheet(null)}>
          <PartySheet
            party={sheetParty} data={data} selected={sheet.selected} skip={sheet.skip} busy={busy}
            onToggle={(id) => setSheet((s) => s && ({ ...s, selected: s.selected.includes(id) ? s.selected.filter((x) => x !== id) : [...s.selected, id] }))}
            onToggleItem={(itemId) => setSheet((s) => s && ({ ...s, skip: s.skip.includes(itemId) ? s.skip.filter((x) => x !== itemId) : [...s.skip, itemId] }))}
            onConfirm={(toHand) => confirmSheet(sheetParty, sheet.selected, toHand)}
            onUndoItem={async (es) => { if (await handOut(es, false)) await load(); }}
            onUndo={async (id) => { await setIn([id], false); }}
            onScanNext={() => { setSheet(null); setScanning(true); }}
          />
        </Modal>
      )}

      {notice && !sheet && !scanning && (
        <div role="status" className={cn("fixed inset-x-4 bottom-4 z-50 mx-auto flex max-w-md items-center justify-between gap-3 rounded-lg px-4 py-3 text-sm shadow-lg",
          notice.tone === "error" ? "bg-clay-600 text-white" : "bg-ink text-white")}>
          <span>{notice.text}</span>
          {notice.undo && notice.undo.length > 0 && data.canCheckIn && (
            <button onClick={() => { const ids = notice.undo!; setNotice(null); setIn(ids, false); }} className="flex items-center gap-1 font-medium text-brass-200 hover:underline">
              <Undo2 className="h-4 w-4" aria-hidden="true" />Undo
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, sub, strong }: { label: string; value: number; sub?: string; strong?: boolean }) {
  return (
    <div className="card px-3 py-3 sm:px-4">
      <p className="text-xs text-ink-faint">{label}</p>
      <p className={cn("font-serif text-2xl tabular-nums", strong ? "text-moss-600" : "text-ink")}>{value}</p>
      {sub && <p className="text-[11px] leading-tight text-ink-faint">{sub}</p>}
    </div>
  );
}

function StatusChip({ status }: { status: Guest["status"] }) {
  if (status === "attending") return <span className="chip bg-moss-50 text-moss-600">Attending</span>;
  if (status === "declined") return <span className="chip bg-clay-500/10 text-clay-600">Declined</span>;
  if (status === "maybe") return <span className="chip bg-brass-500/10 text-brass-600">Maybe</span>;
  return <span className="chip bg-ink/[0.06] text-ink-faint">No response</span>;
}

function Balance({ cents }: { cents: number | null }) {
  if (cents === null) return null;
  if (cents > 0) return <span className="chip bg-wine-500/10 text-wine-700">Owes {formatCurrency(cents)}</span>;
  return <span className="chip bg-moss-50 text-moss-600">{cents < 0 ? `Credit ${formatCurrency(-cents)}` : "Paid"}</span>;
}

function GuestMeta({ g, data }: { g: Guest; data: Data }) {
  return (
    <span className="flex flex-wrap items-center gap-1.5 text-xs text-ink-faint">
      <StatusChip status={g.status} />
      {g.status === "attending" && g.partySize > 1 && <span>Party of {g.partySize}</span>}
      {data.shows.tables && <span>{g.table ? `Table: ${g.table}` : "No table"}</span>}
      {g.clone && <span>· {g.clone}</span>}
    </span>
  );
}

function PartyCard({ party, data, busy, onOpen, onCheckIn }: {
  party: Party<Guest>; data: Data; busy: boolean; onOpen: (focus: string | null) => void; onCheckIn: (ids: string[]) => void;
}) {
  const waiting = defaultSelection(party, null);
  const arrived = party.members.filter((m) => m.checkedInAt).length;
  const household = party.name !== null;
  return (
    <li className="card overflow-hidden">
      {household && (
        <div className="flex items-center justify-between gap-3 border-b border-paper-line bg-paper-soft/50 px-4 py-2.5">
          <button onClick={() => onOpen(null)} className="min-w-0 text-left">
            <span className="block truncate text-sm font-medium text-ink">{party.name}</span>
            <span className="text-xs text-ink-faint">{arrived} of {party.members.length} arrived</span>
          </button>
          <span className="flex shrink-0 items-center gap-2">
            {data.shows.balances && <Balance cents={partyBalance(party)} />}
            {data.canCheckIn && waiting.length > 1 && (
              <button disabled={busy} onClick={() => onOpen(null)} className="btn-secondary px-3 py-1.5 text-sm">Check in {waiting.length}</button>
            )}
          </span>
        </div>
      )}
      <PickupSummary entries={entriesFor(party, data)} />
      <ul className="divide-y divide-paper-line">
        {party.members.map((g) => (
          <li key={g.id} className={cn("flex items-center justify-between gap-3 px-4 py-3", g.checkedInAt && "bg-moss-50/40")}>
            <button onClick={() => onOpen(household ? g.id : null)} className="min-w-0 text-left">
              <span className="block truncate text-base text-ink">{g.name}</span>
              <GuestMeta g={g} data={data} />
            </button>
            <span className="flex shrink-0 items-center gap-2">
              {!household && data.shows.balances && <Balance cents={g.balanceCents} />}
              {g.checkedInAt ? (
                <span className="flex items-center gap-1 text-sm text-moss-600" title={g.checkedInBy ? `Checked in by ${g.checkedInBy}` : undefined}>
                  <Check className="h-4 w-4" aria-hidden="true" />{time(g.checkedInAt)}
                </span>
              ) : data.canCheckIn ? (
                <button disabled={busy} onClick={() => onCheckIn([g.id])} className="btn-primary px-3 py-2 text-sm">Check in</button>
              ) : (
                <span className="text-xs text-ink-faint">Not arrived</span>
              )}
            </span>
          </li>
        ))}
      </ul>
    </li>
  );
}

function PartySheet({ party, data, selected, skip, busy, onToggle, onToggleItem, onConfirm, onUndo, onUndoItem, onScanNext }: {
  party: Party<Guest>; data: Data; selected: string[]; skip: string[]; busy: boolean;
  onToggle: (id: string) => void; onToggleItem: (itemId: string) => void; onConfirm: (toHand: Entry[]) => void;
  onUndo: (id: string) => void; onUndoItem: (entries: Entry[]) => void; onScanNext: () => void;
}) {
  const balance = data.shows.balances ? partyBalance(party) : null;
  // Items for whoever is here: ticked to check in now, or already arrived.
  const here = party.members.filter((m) => m.checkedInAt || selected.includes(m.id)).map((m) => m.id);
  const items = byItem(entriesFor(party, data, here).filter((e) => e.qty > 0 || e.collected));
  const toHand = items.filter((g) => !skip.includes(g.itemId)).flatMap((g) => g.entries.filter((e) => !e.collected && !e.held && e.qty > 0));
  const nameOf = (e: Entry) => ("inviteeId" in e.target ? party.members.find((m) => m.id === (e.target as { inviteeId: string }).inviteeId)?.name.split(" ")[0] : null) || "household";
  return (
    <div className="space-y-4">
      {balance !== null && balance > 0 && (
        <p className="rounded bg-wine-500/10 px-3 py-2 text-sm text-wine-700">
          {party.name ? "This household" : "This guest"} still owes <span className="font-medium">{formatCurrency(balance)}</span>.
        </p>
      )}
      <ul className="divide-y divide-paper-line border-y border-paper-line">
        {party.members.map((g) => (
          <li key={g.id} className="flex items-center justify-between gap-3 py-3">
            {g.checkedInAt ? (
              <div className="min-w-0">
                <p className="text-base text-ink">{g.name}</p>
                <p className="text-xs text-moss-600">Arrived {time(g.checkedInAt)}{g.checkedInBy ? ` · ${g.checkedInBy}` : ""}</p>
              </div>
            ) : (
              <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-3">
                {data.canCheckIn && (
                  <input type="checkbox" className="mt-1 h-5 w-5" checked={selected.includes(g.id)} onChange={() => onToggle(g.id)} />
                )}
                <span className="min-w-0">
                  <span className="block text-base text-ink">{g.name}</span>
                  <GuestMeta g={g} data={data} />
                </span>
              </label>
            )}
            {g.checkedInAt && data.canCheckIn && (
              <button disabled={busy} onClick={() => onUndo(g.id)} className="btn-ghost px-2 py-1 text-sm">Undo</button>
            )}
          </li>
        ))}
      </ul>
      {items.length > 0 && (
        <div>
          <p className="flex items-center gap-1.5 text-sm font-medium text-ink"><Gift className="h-4 w-4 text-wine-600" aria-hidden="true" />Hand out</p>
          <ul className="mt-2 space-y-2">
            {items.map((g) => {
              const open = g.entries.filter((e) => !e.collected && e.qty > 0);
              const ready = open.filter((e) => !e.held);
              const held = open.filter((e) => e.held);
              const done = g.entries.filter((e) => e.collected);
              const split = ready.length > 1 ? ready.map((e) => `${nameOf(e)} ${e.qty}`).join(", ") : null;
              return (
                <li key={g.itemId} className="rounded border border-paper-line px-3 py-2">
                  <div className="flex items-start justify-between gap-3">
                    <label className={cn("flex min-w-0 items-start gap-3", ready.length && data.canCheckIn ? "cursor-pointer" : "")}>
                      {data.canCheckIn && ready.length > 0 && (
                        <input type="checkbox" className="mt-0.5 h-5 w-5" checked={!skip.includes(g.itemId)} onChange={() => onToggleItem(g.itemId)} />
                      )}
                      <span className="min-w-0">
                        {/* The count is what can be handed out now; held and already-given amounts show beside it. */}
                        <span className="block text-base text-ink">
                          {ready.length ? <><span className="font-medium tabular-nums">{sum(ready)}</span> × </> : null}{g.name}
                        </span>
                        {split && <span className="block text-xs text-ink-faint">{split}</span>}
                        {held.length > 0 && <span className="block text-xs text-wine-700">{sum(held)} held until the balance is paid</span>}
                      </span>
                    </label>
                    {done.length > 0 && (
                      <span className="flex shrink-0 items-center gap-2 text-xs text-moss-600">
                        <Check className="h-4 w-4" aria-hidden="true" />{done.reduce((n, e) => n + (e.collected?.quantity || 0), 0)} given
                        {data.canCheckIn && <button disabled={busy} onClick={() => onUndoItem(done)} className="text-ink-faint hover:text-ink-soft hover:underline">Undo</button>}
                      </span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {data.canCheckIn && (
          <button disabled={busy || (selected.length === 0 && toHand.length === 0)} onClick={() => onConfirm(toHand)} className="btn-primary flex-1">
            {selected.length > 0
              ? `Check in ${selected.length}${toHand.length ? " & hand out" : ""}`
              : toHand.length ? "Hand out items" : "Choose who arrived"}
          </button>
        )}
        <button onClick={onScanNext} className="btn-secondary gap-2"><QrCode className="h-4 w-4" aria-hidden="true" />Scan next</button>
      </div>
    </div>
  );
}

/** The card's one-line view of a party's pickups: what's still to give, what's held, or all given. */
function PickupSummary({ entries }: { entries: Entry[] }) {
  const live = entries.filter((e) => e.qty > 0 || e.collected);
  if (!live.length) return null;
  const groups = byItem(live);
  const pending = groups.map((g) => ({ name: g.name, n: sum(g.entries.filter((e) => !e.collected && !e.held)), held: sum(g.entries.filter((e) => !e.collected && e.held)) }));
  const allGiven = pending.every((p) => p.n === 0 && p.held === 0);
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-paper-line px-4 py-1.5 text-xs">
      <Gift className="h-3.5 w-3.5 text-wine-600" aria-hidden="true" />
      {allGiven
        ? <span className="text-moss-600">Items handed out</span>
        : pending.filter((p) => p.n || p.held).map((p) => (
            <span key={p.name} className={p.n ? "text-ink-soft" : "text-wine-700"}>
              {p.n ? `${p.n} × ${p.name}` : ""}{p.held ? `${p.n ? " · " : ""}${p.held} ${p.name} held (unpaid)` : ""}
            </span>
          ))}
    </p>
  );
}
