"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { DEFAULT_PICKUP_RULE, describeRule, PICKUP_LIMITS, type PickupCondition, type PickupRule } from "@/lib/pickups";

interface Item { id: string; name: string; description: string | null; rule: PickupRule; active: boolean }
interface FieldOption { key: string; label: string; kind: "choice" | "checkbox" | "number"; options: { value: string; label: string }[]; isTicket?: boolean }
interface Totals { needed: number; recipients: number; held: number; handedOut: number }
export interface PickupsPayload { items: Item[]; totals: Record<string, Totals>; fields: FieldOption[] }

type Draft = { id?: string; name: string; description: string; rule: PickupRule };

const STARTERS: { name: string; description: string; rule: Partial<PickupRule> }[] = [
  { name: "Drink tickets", description: "", rule: { qty: 2 } },
  { name: "Meal ticket", description: "", rule: { qty: 1 } },
  { name: "Wristband", description: "", rule: { qty: 1 } },
  { name: "Program booklet", description: "One per household", rule: { per: "household", qty: 1 } },
];

async function send(url: string, method: string, body?: unknown): Promise<{ ok: boolean; data: any }> {
  try {
    const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    let data: any = {};
    try { data = await res.json(); } catch {}
    return { ok: res.ok, data: res.ok ? data : { error: data.error || "Something went wrong. Please try again." } };
  } catch {
    return { ok: false, data: { error: "We couldn't reach the server. Check your connection and try again." } };
  }
}

/** Overview → Pickups: items guests collect at check-in and how many each gets — a base amount,
 * per guest or per household, with "if <field> is <value> → N" overrides built from the event's own
 * fields (ticket type, adult/child, clone, dropdowns, checkboxes) or a number field as the amount.
 * The door sees the result on the Check-in tab. Owner/admin edit; viewers read. */
export function PickupsManager({ eventId, canEdit, ticketing, initial }: { eventId: string; canEdit: boolean; ticketing: boolean; initial: PickupsPayload }) {
  const base = `/api/events/${eventId}/pickups`;
  const [data, setData] = useState<PickupsPayload>(initial);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const field = (key: string) => data.fields.find((f) => f.key === key);
  const labelOf = (key: string) => field(key)?.label || "A removed field";
  const valueLabel = (key: string, v: string) => field(key)?.options.find((o) => o.value === v)?.label || v;

  async function run(url: string, method: string, body?: unknown) {
    setBusy(true); setError(null);
    const r = await send(url, method, body);
    setBusy(false);
    if (!r.ok) { setError(r.data.error); return false; }
    setData({ items: r.data.items, totals: r.data.totals, fields: r.data.fields });
    return true;
  }

  async function save() {
    if (!draft) return;
    const body = { name: draft.name, description: draft.description, rule: draft.rule };
    if (await run(draft.id ? `${base}/${draft.id}` : base, draft.id ? "PATCH" : "POST", body)) setDraft(null);
  }

  return (
    <div className="card p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-serif text-lg text-ink">Pickups at check-in</p>
          <p className="mt-1 text-sm text-ink-soft">
            Things guests collect when they arrive: drink or meal tickets, wristbands, a program. Set how many each guest gets using the
            fields you already have (ticket type, adult or child, clone, or any dropdown or checkbox). Your door team sees exactly what to hand
            each guest on the Check-in tab.
          </p>
        </div>
        {canEdit && !draft && (
          <button onClick={() => setDraft({ name: "", description: "", rule: { ...DEFAULT_PICKUP_RULE, conditions: [] } })} className="btn-secondary shrink-0">+ Add item</button>
        )}
      </div>

      {error && <p className="mt-3 text-sm text-clay-600">{error}</p>}

      {draft && !draft.id && (
        <Editor draft={draft} setDraft={setDraft} fields={data.fields} ticketing={ticketing} busy={busy} onSave={save} onCancel={() => setDraft(null)} starters />
      )}

      {data.items.length === 0 && !draft && (
        <p className="mt-4 rounded border border-dashed border-paper-line px-4 py-6 text-center text-sm text-ink-faint">
          Nothing to pick up yet.{canEdit ? " Add an item if guests collect anything when they check in." : ""}
        </p>
      )}

      <ul className="mt-4 space-y-3">
        {data.items.map((it, i) => {
          const t = data.totals[it.id];
          if (draft?.id === it.id) {
            return <li key={it.id}><Editor draft={draft} setDraft={setDraft} fields={data.fields} ticketing={ticketing} busy={busy} onSave={save} onCancel={() => setDraft(null)} /></li>;
          }
          return (
            <li key={it.id} className={cn("rounded-lg border border-paper-line px-4 py-3", !it.active && "opacity-60")}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-ink">{it.name}{!it.active && <span className="ml-2 chip bg-ink/[0.06] text-ink-faint">Off</span>}</p>
                  {it.description && <p className="text-xs text-ink-faint">{it.description}</p>}
                  <ul className="mt-1.5 space-y-0.5 text-sm text-ink-soft">
                    {describeRule(it.rule, labelOf, valueLabel).map((l) => <li key={l}>{l}</li>)}
                  </ul>
                  <p className="mt-1.5 flex flex-wrap gap-1">
                    <span className="chip bg-ink/[0.05] text-ink-soft">{it.rule.onlyAttending ? "Attending guests" : "Everyone who hasn't declined"}</span>
                    {it.rule.requirePaid && ticketing && <span className="chip bg-wine-500/10 text-wine-700">Held until paid</span>}
                    {it.rule.showToGuests && <span className="chip bg-ink/[0.05] text-ink-soft">Shown to guests</span>}
                  </p>
                </div>
                {t && it.active && (
                  <dl className="grid shrink-0 grid-cols-2 gap-x-4 gap-y-0.5 text-right text-xs">
                    <dt className="text-ink-faint">To prepare</dt><dd className="font-serif text-base text-ink tabular-nums">{t.needed}</dd>
                    <dt className="text-ink-faint">{it.rule.per === "household" ? "Households" : "Guests"}</dt><dd className="text-ink tabular-nums">{t.recipients}</dd>
                    <dt className="text-ink-faint">Handed out</dt><dd className="text-moss-600 tabular-nums">{t.handedOut}</dd>
                    {t.held > 0 && <><dt className="text-ink-faint">Held (unpaid)</dt><dd className="text-wine-700 tabular-nums">{t.held}</dd></>}
                  </dl>
                )}
              </div>
              {canEdit && (
                <div className="mt-2 flex flex-wrap items-center gap-1">
                  <button disabled={busy} onClick={() => setDraft({ id: it.id, name: it.name, description: it.description || "", rule: { ...it.rule, conditions: it.rule.conditions.map((c) => ({ ...c })) } })} className="btn-ghost px-2 py-1 text-sm">Edit</button>
                  <button disabled={busy} onClick={() => run(`${base}/${it.id}`, "PATCH", { active: !it.active })} className="btn-ghost px-2 py-1 text-sm">{it.active ? "Turn off" : "Turn on"}</button>
                  <button disabled={busy || i === 0} onClick={() => run(`${base}/${it.id}`, "PATCH", { move: -1 })} className="btn-ghost h-8 w-8 p-0" aria-label={`Move ${it.name} up`}><ArrowUp className="h-4 w-4" /></button>
                  <button disabled={busy || i === data.items.length - 1} onClick={() => run(`${base}/${it.id}`, "PATCH", { move: 1 })} className="btn-ghost h-8 w-8 p-0" aria-label={`Move ${it.name} down`}><ArrowDown className="h-4 w-4" /></button>
                  <button disabled={busy} onClick={() => { if (confirm(`Delete ${it.name}? Its handout records go with it.`)) run(`${base}/${it.id}`, "DELETE"); }}
                    className="btn-ghost ml-auto gap-1.5 px-2 py-1 text-sm text-clay-600"><Trash2 className="h-4 w-4" aria-hidden="true" />Delete</button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {data.items.some((i) => i.active) && (
        <p className="mt-3 text-xs text-ink-faint">
          &quot;To prepare&quot; counts everyone who qualifies right now, including anyone held until paid; it updates as RSVPs come in.
          A party RSVP (&quot;party of 3&quot;) counts as 3 guests.
        </p>
      )}
    </div>
  );
}

function Editor({ draft, setDraft, fields, ticketing, busy, onSave, onCancel, starters }: {
  draft: Draft; setDraft: (d: Draft) => void; fields: FieldOption[]; ticketing: boolean; busy: boolean;
  onSave: () => void; onCancel: () => void; starters?: boolean;
}) {
  const rule = draft.rule;
  const setRule = (patch: Partial<PickupRule>) => setDraft({ ...draft, rule: { ...rule, ...patch } });
  const conditionFields = fields.filter((f) => f.kind !== "number");
  const numberFields = fields.filter((f) => f.kind === "number");
  const ticket = fields.find((f) => f.isTicket);
  const unit = rule.per === "household" ? "per household" : "per guest";

  function setCond(i: number, patch: Partial<PickupCondition>) {
    const next = rule.conditions.map((c, k) => (k === i ? { ...c, ...patch } : c));
    setRule({ conditions: next });
  }
  function addCond(fieldKey?: string) {
    const f = fieldKey ? fields.find((x) => x.key === fieldKey) : conditionFields[0];
    if (!f) return;
    setRule({ conditions: [...rule.conditions, { field: f.key, value: f.options[0]?.value || "", qty: rule.qty }] });
  }
  /** One condition per ticket type, keeping any quantities already set for them. */
  function fillTicketTypes() {
    if (!ticket) return;
    const others = rule.conditions.filter((c) => c.field !== ticket.key);
    const mine = ticket.options.map((o) => rule.conditions.find((c) => c.field === ticket.key && c.value === o.value) || { field: ticket.key, value: o.value, qty: rule.qty });
    setRule({ conditions: [...mine, ...others] });
  }

  return (
    <div className="mt-4 rounded-lg border border-wine-500/30 bg-paper-soft/40 p-4">
      <p className="text-sm font-medium text-ink">{draft.id ? `Edit ${draft.name || "item"}` : "New pickup item"}</p>
      {starters && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className="text-xs text-ink-faint">Start from</span>
          {STARTERS.map((s) => (
            <button key={s.name} onClick={() => setDraft({ ...draft, name: s.name, description: s.description, rule: { ...DEFAULT_PICKUP_RULE, conditions: [], ...s.rule } })}
              className={cn("rounded-full border px-3 py-1 text-sm", draft.name === s.name ? "border-wine-500 bg-wine-500/10 text-wine-700" : "border-paper-line text-ink-soft hover:border-ink/30")}>
              {s.name}
            </button>
          ))}
        </div>
      )}

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="label">Item</span>
          <input className="input" value={draft.name} maxLength={PICKUP_LIMITS.name} placeholder="e.g. Drink tickets" onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        </label>
        <label className="block">
          <span className="label">Note for the door team <span className="font-normal text-ink-faint">(optional)</span></span>
          <input className="input" value={draft.description} maxLength={PICKUP_LIMITS.description} placeholder="e.g. Blue tickets, at the bar table" onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
        </label>
      </div>

      <fieldset className="mt-4">
        <legend className="label">Who gets it</legend>
        <div className="flex flex-wrap gap-2">
          {(["guest", "household"] as const).map((p) => (
            <label key={p} className={cn("cursor-pointer rounded-full border px-3 py-1 text-sm", rule.per === p ? "border-wine-500 bg-wine-500/10 text-wine-700" : "border-paper-line text-ink-soft")}>
              <input type="radio" className="sr-only" checked={rule.per === p} onChange={() => setRule({ per: p, qtyField: p === "household" ? null : rule.qtyField })} />
              {p === "guest" ? "Each guest" : "Each household (once per group)"}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="mt-4">
        <p className="label">How many</p>
        {rule.conditions.length > 0 && (
          <ul className="mb-2 space-y-2">
            {rule.conditions.map((c, i) => {
              const f = fields.find((x) => x.key === c.field);
              return (
                <li key={i} className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="text-ink-faint">If</span>
                  <select className="input w-auto py-1.5" value={c.field} aria-label="Field"
                    onChange={(e) => { const nf = fields.find((x) => x.key === e.target.value); setCond(i, { field: e.target.value, value: nf?.options[0]?.value || "" }); }}>
                    {!f && <option value={c.field}>A removed field</option>}
                    {conditionFields.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
                  </select>
                  <span className="text-ink-faint">is</span>
                  <select className="input w-auto py-1.5" value={c.value} aria-label="Value" onChange={(e) => setCond(i, { value: e.target.value })}>
                    {f && !f.options.some((o) => o.value === c.value) && <option value={c.value}>{c.value || "(choose)"}</option>}
                    {f?.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                  <span className="text-ink-faint">give</span>
                  <input type="number" min={0} max={PICKUP_LIMITS.qty} className="input w-20 py-1.5" value={c.qty} aria-label="Quantity"
                    onChange={(e) => setCond(i, { qty: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} />
                  <span className="text-ink-faint">{unit}</span>
                  <button onClick={() => setRule({ conditions: rule.conditions.filter((_, k) => k !== i) })} className="btn-ghost h-8 w-8 p-0" aria-label="Remove condition"><X className="h-4 w-4" /></button>
                </li>
              );
            })}
          </ul>
        )}
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-ink-faint">{rule.conditions.length ? "Everyone else gets" : "Everyone gets"}</span>
          {rule.qtyField ? (
            <span className="text-ink">the number in</span>
          ) : (
            <input type="number" min={0} max={PICKUP_LIMITS.qty} className="input w-20 py-1.5" value={rule.qty} aria-label="Base quantity"
              onChange={(e) => setRule({ qty: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} />
          )}
          {rule.per === "guest" && numberFields.length > 0 && (
            <select className="input w-auto py-1.5" aria-label="Quantity source" value={rule.qtyField || ""} onChange={(e) => setRule({ qtyField: e.target.value || null })}>
              <option value="">(a fixed number)</option>
              {numberFields.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
            </select>
          )}
          <span className="text-ink-faint">{unit}</span>
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          {conditionFields.length > 0 && (
            <button onClick={() => addCond()} className="btn-ghost gap-1 px-2 py-1 text-sm"><Plus className="h-4 w-4" aria-hidden="true" />Add a condition</button>
          )}
          {ticket && ticket.options.length > 0 && (
            <button onClick={fillTicketTypes} className="btn-ghost px-2 py-1 text-sm">Set a number for each ticket type</button>
          )}
        </div>
        <p className="mt-1 text-xs text-ink-faint">
          {conditionFields.length
            ? "Conditions are checked top to bottom; the first one that matches decides the number. Set 0 to leave someone out."
            : "Add a dropdown or checkbox field under Invitees → Manage fields (or set up ticket types) to vary the number by guest."}
        </p>
      </div>

      <div className="mt-4 space-y-2 text-sm">
        <label className="flex items-start gap-2">
          <input type="checkbox" className="mt-0.5" checked={rule.onlyAttending} onChange={(e) => setRule({ onlyAttending: e.target.checked })} />
          <span>Only guests who said they&apos;re attending <span className="block text-xs text-ink-faint">Off: anyone who hasn&apos;t declined, including walk-ins with no reply.</span></span>
        </label>
        {ticketing && (
          <label className="flex items-start gap-2">
            <input type="checkbox" className="mt-0.5" checked={rule.requirePaid} onChange={(e) => setRule({ requirePaid: e.target.checked })} />
            <span>Hold until their ticket balance is paid <span className="block text-xs text-ink-faint">The door sees it as held for anyone who still owes money (their household&apos;s balance, if in a group).</span></span>
          </label>
        )}
        <label className="flex items-start gap-2">
          <input type="checkbox" className="mt-0.5" checked={rule.showToGuests} onChange={(e) => setRule({ showToGuests: e.target.checked })} />
          <span>Tell guests on their invitation <span className="block text-xs text-ink-faint">Listed with their check-in code: &quot;At check-in you&apos;ll pick up 2 × Drink tickets&quot;.</span></span>
        </label>
      </div>

      <div className="mt-4 flex gap-2">
        <button onClick={onSave} disabled={busy || !draft.name.trim()} className="btn-primary">{busy ? "Saving…" : draft.id ? "Save" : "Add item"}</button>
        <button onClick={onCancel} className="btn-ghost">Cancel</button>
      </div>
    </div>
  );
}
