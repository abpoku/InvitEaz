"use client";

import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import { cn, fullName } from "@/lib/utils";
import { HIGHLIGHT_COLORS, HIGHLIGHT_LIMITS, HIGHLIGHT_PRESETS, type Highlight } from "@/lib/highlights";
import type { SeatingGuest } from "@/lib/seating";
import { Modal } from "@/components/Modal";

/** Guest highlights on the Seating tab (lib/highlights.ts): the panel above the floor (pick which
 * highlights to show, "Highlighted guests only"), the owner/admin list editor, and the dialog that
 * tags guests. All writes go through `send`, which reloads the seating data afterwards. */

type Send = (url: string, method: string, body?: unknown) => Promise<{ ok: boolean; data: any }>;
export type GuestMarks = Map<string, { highlight: Highlight; note: string | null }[]>;

export function Swatch({ color, className }: { color: string; className?: string }) {
  return <span className={cn("inline-block h-3 w-3 shrink-0 rounded-sm", className)} style={{ backgroundColor: color }} aria-hidden="true" />;
}

/** The bar above the floor plan: one toggle per highlight (with how many guests carry it), the
 * "Highlighted guests only" switch, and Manage for owner/admin. */
export function HighlightsPanel({ highlights, counts, picked, onPick, only, onOnly, canManage, onManage }: {
  highlights: Highlight[];
  counts: Record<string, number>;
  picked: Set<string>;
  onPick: (next: Set<string>) => void;
  only: boolean;
  onOnly: (on: boolean) => void;
  canManage: boolean;
  onManage: () => void;
}) {
  if (!highlights.length) {
    return (
      <div className="flex flex-wrap items-center gap-2 rounded border border-dashed border-paper-line px-3 py-2 text-sm text-ink-faint">
        <span>Highlights mark guests with special needs (wheelchair, allergies, VIP…) so you can show the venue where they sit.</span>
        {canManage && <button className="btn-secondary ml-auto py-1 text-xs" onClick={onManage}>Set up highlights</button>}
      </div>
    );
  }
  const toggle = (id: string) => { const n = new Set(picked); if (n.has(id)) n.delete(id); else n.add(id); onPick(n); };
  return (
    <div className="rounded border border-paper-line bg-white px-3 py-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-xs font-medium text-ink-soft">Highlights</span>
        {highlights.map((h) => {
          const on = picked.has(h.id);
          return (
            <button key={h.id} onClick={() => toggle(h.id)} aria-pressed={on}
              className={cn("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs", on ? "font-medium text-ink" : "border-paper-line text-ink-soft hover:border-ink/30")}
              style={on ? { borderColor: h.color, backgroundColor: `${h.color}1A` } : undefined}>
              <Swatch color={h.color} />{h.name}<span className="tabular-nums text-ink-faint">{counts[h.id] || 0}</span>
            </button>
          );
        })}
        {picked.size > 0 && <button className="text-xs text-ink-faint underline hover:text-ink" onClick={() => onPick(new Set())}>Show all</button>}
        <div className="ml-auto flex items-center gap-2">
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-ink-soft" title="Hide everyone else's names and colors, so the floor shows only highlighted guests">
            <input type="checkbox" checked={only} onChange={(e) => onOnly(e.target.checked)} />
            Highlighted guests only
          </label>
          {canManage && <button className="btn-ghost px-2 py-1 text-xs" onClick={onManage}>Manage</button>}
        </div>
      </div>
      {only && (
        <p className="mt-1 text-xs text-ink-faint">
          Everyone else is hidden{picked.size ? " (and only the highlights picked above count)" : ""}. Export → Floor plan (PNG) saves exactly this view, with a key, for the venue.
        </p>
      )}
    </div>
  );
}

/** The key drawn on the floor (and the PNG export) while highlights are filtering the view. */
export function FloorKey({ highlights, counts }: { highlights: Highlight[]; counts: Record<string, number> }) {
  if (!highlights.length) return null;
  return (
    <div className="rounded border border-ink/15 bg-white/95 px-2.5 py-1.5 text-[11px] text-ink shadow-sm">
      <p className="mb-0.5 font-semibold">Highlighted guests</p>
      {highlights.map((h) => (
        <p key={h.id} className="flex items-center gap-1.5"><Swatch color={h.color} />{h.name}<span className="text-ink-faint tabular-nums">· {counts[h.id] || 0}</span></p>
      ))}
    </div>
  );
}

/** Owner/admin: add (from presets or custom), rename, recolor, reorder and delete highlights. */
export function ManageHighlightsModal({ base, highlights, counts, send, onClose }: {
  base: string; highlights: Highlight[]; counts: Record<string, number>; send: Send; onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [color, setColor] = useState(HIGHLIGHT_COLORS.find((c) => !highlights.some((h) => h.color === c)) || HIGHLIGHT_COLORS[0]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const url = `${base}/highlights`;

  async function run(u: string, method: string, body?: unknown) {
    setBusy(true); setError(null);
    const r = await send(u, method, body);
    setBusy(false);
    if (!r.ok) setError(r.data.error || "That didn't save.");
    return r.ok;
  }
  async function add(n: string, c: string) {
    if (await run(url, "POST", { name: n, color: c })) {
      setName("");
      setColor(HIGHLIGHT_COLORS.find((x) => x !== c && !highlights.some((h) => h.color === x)) || HIGHLIGHT_COLORS[0]);
    }
  }
  const unused = HIGHLIGHT_PRESETS.filter((p) => !highlights.some((h) => h.name.toLowerCase() === p.name.toLowerCase()));

  return (
    <Modal title="Guest highlights" onClose={onClose}>
      <div className="space-y-4 text-sm">
        <p className="text-ink-soft">Mark guests who need something specific, so you and the venue can see where they sit. Guests never see these.</p>
        {error && <p className="text-clay-600">{error}</p>}
        {highlights.length > 0 && (
          <ul className="space-y-2">
            {highlights.map((h, i) => (
              <HighlightRow key={`${h.id}-${h.name}-${h.color}`} h={h} count={counts[h.id] || 0} first={i === 0} last={i === highlights.length - 1} busy={busy}
                onSave={(patch) => run(`${url}/${h.id}`, "PATCH", patch)}
                onMove={(dir) => run(`${url}/${h.id}`, "PATCH", { move: dir })}
                onDelete={() => { if (confirm(`Delete "${h.name}"?${counts[h.id] ? ` It comes off ${counts[h.id]} guest${counts[h.id] === 1 ? "" : "s"}, notes included.` : ""}`)) run(`${url}/${h.id}`, "DELETE"); }} />
            ))}
          </ul>
        )}
        {highlights.length < HIGHLIGHT_LIMITS.highlights && (
          <div className="space-y-2 rounded border border-paper-line p-3">
            <p className="label">Add a highlight</p>
            {unused.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {unused.map((p) => (
                  <button key={p.name} disabled={busy} onClick={() => add(p.name, p.color)} className="inline-flex items-center gap-1.5 rounded-full border border-paper-line px-2.5 py-1 text-xs text-ink-soft hover:border-ink/30">
                    <Swatch color={p.color} />+ {p.name}
                  </button>
                ))}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <input className="input flex-1 py-1.5" placeholder="Or type your own, e.g. Bringing a service dog" maxLength={HIGHLIGHT_LIMITS.name} value={name}
                onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && name.trim()) add(name.trim(), color); }} />
              <ColorPicker value={color} onChange={setColor} />
              <button className="btn-primary py-1.5 text-sm" disabled={busy || !name.trim()} onClick={() => add(name.trim(), color)}>Add</button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}

function HighlightRow({ h, count, first, last, busy, onSave, onMove, onDelete }: {
  h: Highlight; count: number; first: boolean; last: boolean; busy: boolean;
  onSave: (patch: { name?: string; color?: string }) => void; onMove: (dir: -1 | 1) => void; onDelete: () => void;
}) {
  const [name, setName] = useState(h.name);
  return (
    <li className="flex flex-wrap items-center gap-2">
      <ColorPicker value={h.color} onChange={(c) => onSave({ color: c })} />
      <input className="input min-w-0 flex-1 py-1.5" value={name} maxLength={HIGHLIGHT_LIMITS.name} aria-label="Highlight name"
        onChange={(e) => setName(e.target.value)} onBlur={() => { if (name.trim() && name.trim() !== h.name) onSave({ name: name.trim() }); else setName(h.name); }}
        onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
      <span className="w-16 text-right text-xs text-ink-faint tabular-nums">{count} guest{count === 1 ? "" : "s"}</span>
      <button disabled={busy || first} onClick={() => onMove(-1)} className="btn-ghost h-8 w-8 p-0" aria-label={`Move ${h.name} up`}><ArrowUp className="h-4 w-4" /></button>
      <button disabled={busy || last} onClick={() => onMove(1)} className="btn-ghost h-8 w-8 p-0" aria-label={`Move ${h.name} down`}><ArrowDown className="h-4 w-4" /></button>
      <button disabled={busy} onClick={onDelete} className="btn-ghost h-8 w-8 p-0 text-clay-600" aria-label={`Delete ${h.name}`}><Trash2 className="h-4 w-4" /></button>
    </li>
  );
}

function ColorPicker({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-label="Color" aria-expanded={open}
        className="flex h-8 w-8 items-center justify-center rounded border border-paper-line hover:border-ink/30">
        <Swatch color={value} className="h-4 w-4" />
      </button>
      {open && (
        <div className="absolute left-0 z-50 mt-1 grid w-max grid-cols-4 gap-1 rounded border border-paper-line bg-white p-1.5 shadow-lg">
          {HIGHLIGHT_COLORS.map((c) => (
            <button key={c} type="button" aria-label={c} onClick={() => { onChange(c); setOpen(false); }}
              className={cn("h-6 w-6 rounded", c === value && "ring-2 ring-ink ring-offset-1")} style={{ backgroundColor: c }} />
          ))}
        </div>
      )}
    </div>
  );
}

/** Tag guests: tick highlights on or off for the chosen guests, with a note. For one guest each
 * highlight has its own note; for several, a note typed here goes on all of them (left blank, each
 * guest keeps their own). Guests out of the viewer's scope are skipped by the server. */
export function HighlightGuestsModal({ base, guests, highlights, byGuest, canManage, send, onClose, onDone }: {
  base: string; guests: SeatingGuest[]; highlights: Highlight[]; byGuest: GuestMarks; canManage: boolean;
  send: Send; onClose: () => void; onDone: (text: string) => void;
}) {
  const single = guests.length === 1 ? guests[0] : null;
  const initial = useMemo(() => Object.fromEntries(highlights.map((h) => {
    const having = guests.filter((g) => byGuest.get(g.id)?.some((m) => m.highlight.id === h.id));
    const note = single ? byGuest.get(single.id)?.find((m) => m.highlight.id === h.id)?.note || "" : "";
    return [h.id, { state: having.length === 0 ? "none" : having.length === guests.length ? "all" : "some", note }];
  })) as Record<string, { state: "none" | "some" | "all"; note: string }>, [highlights, guests, byGuest, single]);
  const [rows, setRows] = useState(initial);
  const [quick, setQuick] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const changes = highlights.flatMap((h) => {
    const was = initial[h.id], now = rows[h.id];
    if (!now) return [];
    if (now.state === "none") return was?.state === "none" ? [] : [{ highlightId: h.id, on: false }];
    if (now.state === "some") return []; // left mixed: untouched
    const noteChanged = single ? now.note !== (was?.note || "") : now.note.trim() !== "";
    if (was?.state === "all" && !noteChanged) return [];
    return [{ highlightId: h.id, on: true, ...(noteChanged ? { note: now.note } : {}) }];
  });

  async function save() {
    setBusy(true); setError(null);
    const r = await send(`${base}/highlights/marks`, "POST", { inviteeIds: guests.map((g) => g.id), changes });
    setBusy(false);
    if (!r.ok) { setError(r.data.error || "That didn't save."); return; }
    const who = single ? fullName(single.first_name, single.last_name) : `${r.data.changed} guest${r.data.changed === 1 ? "" : "s"}`;
    onDone(`Highlights updated for ${who}.${r.data.skipped ? ` ${r.data.skipped} from other clones skipped.` : ""}`);
  }
  async function addQuick() {
    const n = quick.trim();
    if (!n) return;
    setBusy(true); setError(null);
    const c = HIGHLIGHT_COLORS.find((x) => !highlights.some((h) => h.color === x)) || HIGHLIGHT_COLORS[highlights.length % HIGHLIGHT_COLORS.length];
    const r = await send(`${base}/highlights`, "POST", { name: n, color: c });
    setBusy(false);
    if (!r.ok) { setError(r.data.error || "That didn't save."); return; }
    setQuick("");
    setRows((prev) => ({ ...prev, [r.data.highlight.id]: { state: "all", note: "" } }));
  }

  const title = single ? `Highlight ${fullName(single.first_name, single.last_name)}` : `Highlight ${guests.length} guests`;
  return (
    <Modal title={title} onClose={onClose}>
      <div className="space-y-3 text-sm">
        {!single && <p className="text-xs text-ink-faint">{guests.slice(0, 6).map((g) => fullName(g.first_name, g.last_name)).join(", ")}{guests.length > 6 ? ` and ${guests.length - 6} more` : ""}</p>}
        {highlights.length === 0 && !canManage && <p className="text-ink-faint">The event owner hasn&apos;t set up any highlights yet.</p>}
        <ul className="space-y-2">
          {highlights.map((h) => {
            const row = rows[h.id] || { state: "none", note: "" };
            return (
              <li key={h.id} className="rounded border border-paper-line p-2.5" style={row.state !== "none" ? { borderColor: h.color } : undefined}>
                <label className="flex cursor-pointer items-center gap-2">
                  <input type="checkbox" checked={row.state === "all"} ref={(el) => { if (el) el.indeterminate = row.state === "some"; }}
                    onChange={() => setRows((p) => ({ ...p, [h.id]: { ...row, state: row.state === "all" ? "none" : "all" } }))} />
                  <Swatch color={h.color} />
                  <span className="text-ink">{h.name}</span>
                  {row.state === "some" && <span className="text-xs text-ink-faint">some of them</span>}
                </label>
                {row.state === "all" && (
                  <input className="input mt-2 py-1.5 text-sm" maxLength={HIGHLIGHT_LIMITS.note} value={row.note}
                    placeholder={single ? "Note for the venue (optional), e.g. Severe — carries an EpiPen" : "Note for all of them (optional — blank keeps each guest's own)"}
                    onChange={(e) => setRows((p) => ({ ...p, [h.id]: { ...row, note: e.target.value } }))} />
                )}
              </li>
            );
          })}
        </ul>
        {canManage && (
          <div className="flex items-center gap-2">
            <input className="input flex-1 py-1.5 text-sm" placeholder="New highlight, e.g. Nut allergy" maxLength={HIGHLIGHT_LIMITS.name} value={quick}
              onChange={(e) => setQuick(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") addQuick(); }} />
            <button className="btn-secondary py-1.5 text-sm" disabled={busy || !quick.trim()} onClick={addQuick}>Add</button>
          </div>
        )}
        {error && <p className="text-clay-600">{error}</p>}
        <div className="flex gap-2 pt-1">
          <button className="btn-primary" disabled={busy || changes.length === 0} onClick={save}>{busy ? "Saving…" : "Save"}</button>
          <button className="btn-ghost" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </Modal>
  );
}
