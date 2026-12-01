"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Eye, FileText, Plus, Trash2 } from "lucide-react";
import { GuestPagePreview } from "./GuestPagePreview";
import { cn } from "@/lib/utils";
import {
  DEFAULT_GUEST_LAYOUT, GUEST_BLOCKS, PROGRAM_FILE_MAX_BYTES, PROGRAM_FILE_TYPES, PROGRAM_LIMITS,
  type GuestBlockSetting, type ProgramFileMeta, type ProgramItem,
} from "@/lib/guest-page";

type Msg = { kind: "error" | "info"; text: string } | null;

async function call(url: string, init?: RequestInit): Promise<{ ok: boolean; data: any }> {
  try {
    const res = await fetch(url, init);
    let data: any = {};
    try { data = await res.json(); } catch {}
    return { ok: res.ok, data };
  } catch {
    return { ok: false, data: { error: "We couldn't reach the server. Check your connection and try again." } };
  }
}

function move<T>(list: T[], i: number, dir: -1 | 1): T[] {
  const j = i + dir;
  if (j < 0 || j >= list.length) return list;
  const next = [...list];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

const fmtSize = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Settings → Guest page: the program (typed outline + optional uploaded file) and how the guest
 * invitation page is arranged. Owner/admin edit; everyone else sees it read-only. */
export function GuestPageSettings({ eventId, canEdit }: { eventId: string; canEdit: boolean }) {
  const base = `/api/events/${eventId}/guest-page`;
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [layout, setLayout] = useState<GuestBlockSetting[]>(DEFAULT_GUEST_LAYOUT);
  const [savedLayout, setSavedLayout] = useState<GuestBlockSetting[]>(DEFAULT_GUEST_LAYOUT);
  const [program, setProgram] = useState<ProgramItem[]>([]);
  const [savedProgram, setSavedProgram] = useState<ProgramItem[]>([]);
  const [file, setFile] = useState<ProgramFileMeta | null>(null);
  const [previewing, setPreviewing] = useState(false);

  useEffect(() => {
    (async () => {
      const { ok, data } = await call(base);
      if (!ok) { setLoadError(data.error || "We couldn't load the guest page settings."); return; }
      setLayout(data.layout); setSavedLayout(data.layout);
      setProgram(data.program); setSavedProgram(data.program);
      setFile(data.file);
      setLoaded(true);
    })();
  }, [base]);

  if (loadError) return <div className="card p-6 text-sm text-clay-600">{loadError}</div>;
  if (!loaded) return <div className="card p-6 text-sm text-ink-faint">Loading guest page settings…</div>;

  return (
    <>
      <div className="card p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="font-serif text-lg text-ink">Guest page</p>
          <p className="mt-0.5 text-sm text-ink-soft">What guests see when they open their invitation link.</p>
        </div>
        <button type="button" className="btn-secondary inline-flex items-center gap-2" onClick={() => setPreviewing(true)}>
          <Eye className="h-4 w-4" aria-hidden="true" /> Preview guest page
        </button>
      </div>
      {previewing && <GuestPagePreview eventId={eventId} layout={layout} program={program} onClose={() => setPreviewing(false)} />}
      <ProgramEditor
        base={base} canEdit={canEdit}
        program={program} setProgram={setProgram}
        saved={savedProgram} onSaved={(p) => { setProgram(p); setSavedProgram(p); }}
        file={file} setFile={setFile}
      />
      <LayoutEditor
        base={base} canEdit={canEdit}
        layout={layout} setLayout={setLayout}
        saved={savedLayout} onSaved={(l) => { setLayout(l); setSavedLayout(l); }}
      />
    </>
  );
}

function Banner({ msg, onClose }: { msg: Msg; onClose: () => void }) {
  if (!msg) return null;
  return (
    <div role="status" className={cn("mt-4 rounded px-3 py-2 text-sm flex justify-between gap-3",
      msg.kind === "error" ? "border border-clay-500/30 bg-clay-500/5 text-clay-600" : "border border-moss-100 bg-moss-50 text-moss-600")}>
      <span>{msg.text}</span>
      <button onClick={onClose} aria-label="Dismiss" className="shrink-0">×</button>
    </div>
  );
}

// ---------- program ----------

function ProgramEditor({ base, canEdit, program, setProgram, saved, onSaved, file, setFile }: {
  base: string; canEdit: boolean;
  program: ProgramItem[]; setProgram: (p: ProgramItem[]) => void;
  saved: ProgramItem[]; onSaved: (p: ProgramItem[]) => void;
  file: ProgramFileMeta | null; setFile: (f: ProgramFileMeta | null) => void;
}) {
  const [msg, setMsg] = useState<Msg>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const dirty = !same(program, saved);

  const setItem = (i: number, patch: Partial<ProgramItem>) => setProgram(program.map((it, k) => (k === i ? { ...it, ...patch } : it)));

  async function save() {
    setSaving(true); setMsg(null);
    const { ok, data } = await call(base, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ program }) });
    setSaving(false);
    if (!ok) { setMsg({ kind: "error", text: data.error || "The program didn't save." }); return; }
    onSaved(data.program);
    setMsg({ kind: "info", text: "Program saved. Guests see it on their invitation link." });
  }

  async function upload(f: File) {
    setMsg(null);
    if (!PROGRAM_FILE_TYPES[f.type]) { setMsg({ kind: "error", text: "Upload a PDF or an image (PNG, JPEG or WebP)." }); return; }
    if (f.size > PROGRAM_FILE_MAX_BYTES) { setMsg({ kind: "error", text: `That file is ${fmtSize(f.size)} — the limit is 4 MB. Try compressing it or exporting a smaller PDF.` }); return; }
    setUploading(true);
    const body = new FormData();
    body.append("file", f);
    const { ok, data } = await call(`${base}/program-file`, { method: "POST", body });
    setUploading(false);
    if (!ok) { setMsg({ kind: "error", text: data.error || "The upload didn't go through." }); return; }
    setFile(data.file);
    setMsg({ kind: "info", text: "Program file uploaded." });
  }

  async function removeFile() {
    if (!confirm("Remove the program file? Guests will no longer see it.")) return;
    const { ok, data } = await call(`${base}/program-file`, { method: "DELETE" });
    if (!ok) { setMsg({ kind: "error", text: data.error || "That didn't work." }); return; }
    setFile(null);
    setMsg({ kind: "info", text: "Program file removed." });
  }

  return (
    <div className="card p-6">
      <p className="font-serif text-lg text-ink">Program</p>
      <p className="mt-1 text-sm text-ink-soft">
        Guests see the program on their invitation link. Type the outline, upload a printed program (PDF or image), or both.
      </p>

      <div className="mt-4 space-y-3">
        {program.length === 0 && <p className="text-sm text-ink-faint">{canEdit ? "No program items yet." : "No program outline."}</p>}
        {program.map((it, i) => (
          <div key={i} className="rounded border border-paper-line p-3">
            <div className="flex gap-2">
              <input className="input w-28 shrink-0" placeholder="Time" aria-label={`Item ${i + 1} time`} maxLength={PROGRAM_LIMITS.time}
                value={it.time} disabled={!canEdit} onChange={(e) => setItem(i, { time: e.target.value })} />
              <input className="input min-w-0 flex-1" placeholder="What's happening (e.g. Welcome & opening prayer)" aria-label={`Item ${i + 1} title`} maxLength={PROGRAM_LIMITS.title}
                value={it.title} disabled={!canEdit} onChange={(e) => setItem(i, { title: e.target.value })} />
              {canEdit && (
                <div className="flex shrink-0 items-center">
                  <button type="button" className="btn-ghost h-8 w-8 p-0" aria-label={`Move item ${i + 1} up`} disabled={i === 0} onClick={() => setProgram(move(program, i, -1))}><ArrowUp className="h-4 w-4" /></button>
                  <button type="button" className="btn-ghost h-8 w-8 p-0" aria-label={`Move item ${i + 1} down`} disabled={i === program.length - 1} onClick={() => setProgram(move(program, i, 1))}><ArrowDown className="h-4 w-4" /></button>
                  <button type="button" className="btn-ghost h-8 w-8 p-0 text-clay-600" aria-label={`Remove item ${i + 1}`} onClick={() => setProgram(program.filter((_, k) => k !== i))}><Trash2 className="h-4 w-4" /></button>
                </div>
              )}
            </div>
            <textarea className="input mt-2 text-sm" rows={2} placeholder="Details (optional) — who's speaking, where, notes for guests" aria-label={`Item ${i + 1} details`} maxLength={PROGRAM_LIMITS.details}
              value={it.details} disabled={!canEdit} onChange={(e) => setItem(i, { details: e.target.value })} />
          </div>
        ))}
        {canEdit && (
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn-secondary inline-flex items-center gap-1.5" disabled={program.length >= PROGRAM_LIMITS.items}
              onClick={() => setProgram([...program, { time: "", title: "", details: "" }])}>
              <Plus className="h-4 w-4" /> Add item
            </button>
            {(dirty || saving) && (
              <>
                <button type="button" className="btn-primary" disabled={saving} onClick={save}>{saving ? "Saving…" : "Save program"}</button>
                <button type="button" className="btn-ghost" disabled={saving} onClick={() => setProgram(saved)}>Discard changes</button>
              </>
            )}
          </div>
        )}
      </div>

      <div className="mt-6 border-t border-paper-line pt-4">
        <p className="text-sm font-medium text-ink">Program file</p>
        {file ? (
          <div className="mt-2 flex flex-wrap items-center gap-3 rounded border border-paper-line px-3 py-2.5">
            <FileText className="h-5 w-5 text-wine-700 shrink-0" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm text-ink">{file.name}</p>
              <p className="text-xs text-ink-faint">{PROGRAM_FILE_TYPES[file.type] || file.type} · {fmtSize(file.size)}</p>
            </div>
            <a className="btn-ghost text-sm" href={`${base}/program-file`} target="_blank" rel="noopener noreferrer">View</a>
            {canEdit && <button type="button" className="btn-ghost text-sm" disabled={uploading} onClick={() => input.current?.click()}>{uploading ? "Uploading…" : "Replace"}</button>}
            {canEdit && <button type="button" className="btn-ghost text-sm text-clay-600" onClick={removeFile}>Remove</button>}
          </div>
        ) : canEdit ? (
          <div className="mt-2">
            <button type="button" className="btn-secondary" disabled={uploading} onClick={() => input.current?.click()}>{uploading ? "Uploading…" : "Upload program file"}</button>
            <p className="mt-1.5 text-xs text-ink-faint">PDF, PNG, JPEG or WebP, up to 4 MB.</p>
          </div>
        ) : (
          <p className="mt-1 text-sm text-ink-faint">None uploaded.</p>
        )}
        <input ref={input} type="file" className="hidden" accept="application/pdf,image/png,image/jpeg,image/webp"
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) upload(f); }} />
      </div>
      <Banner msg={msg} onClose={() => setMsg(null)} />
    </div>
  );
}

// ---------- layout ----------

function LayoutEditor({ base, canEdit, layout, setLayout, saved, onSaved }: {
  base: string; canEdit: boolean;
  layout: GuestBlockSetting[]; setLayout: (l: GuestBlockSetting[]) => void;
  saved: GuestBlockSetting[]; onSaved: (l: GuestBlockSetting[]) => void;
}) {
  const [msg, setMsg] = useState<Msg>(null);
  const [saving, setSaving] = useState(false);
  const dirty = !same(layout, saved);
  const isDefault = same(layout, DEFAULT_GUEST_LAYOUT);

  const setBlock = (i: number, patch: Partial<GuestBlockSetting>) =>
    setLayout(layout.map((b, k) => {
      if (k !== i) return b;
      const next = { ...b, ...patch };
      if (!next.collapsible) next.startCollapsed = false;
      return next;
    }));

  async function save() {
    setSaving(true); setMsg(null);
    const { ok, data } = await call(base, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ layout }) });
    setSaving(false);
    if (!ok) { setMsg({ kind: "error", text: data.error || "The layout didn't save." }); return; }
    onSaved(data.layout);
    setMsg({ kind: "info", text: "Guest page layout saved." });
  }

  return (
    <div className="card p-6">
      <p className="font-serif text-lg text-ink">Guest page layout</p>
      <p className="mt-1 text-sm text-ink-soft">
        Choose the order guests see things in on their invitation link, what&apos;s shown, and what they can fold away.
        The event details always come first. A section with nothing in it yet (say, seating you haven&apos;t shared) is skipped automatically.
      </p>

      <ol className="mt-4 space-y-2">
        {layout.map((b, i) => {
          const info = GUEST_BLOCKS[b.id];
          const locked = b.id === "rsvp";
          return (
            <li key={b.id} className={cn("rounded border border-paper-line p-3", !b.visible && "bg-paper-soft")}>
              <div className="flex items-start gap-3">
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-wine-50 text-xs font-medium text-wine-700">{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <p className={cn("text-sm font-medium", b.visible ? "text-ink" : "text-ink-faint")}>{info.label}{!b.visible && " (hidden)"}</p>
                  <p className="text-xs text-ink-faint leading-relaxed">{info.hint}</p>
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-ink-soft">
                    <label className={cn("inline-flex items-center gap-1.5", (locked || !canEdit) ? "opacity-60" : "cursor-pointer")}>
                      <input type="checkbox" checked={b.visible} disabled={locked || !canEdit} onChange={(e) => setBlock(i, { visible: e.target.checked })} />
                      Show{locked && " (always)"}
                    </label>
                    <label className={cn("inline-flex items-center gap-1.5", (!b.visible || !canEdit) ? "opacity-60" : "cursor-pointer")}>
                      <input type="checkbox" checked={b.collapsible} disabled={!b.visible || !canEdit} onChange={(e) => setBlock(i, { collapsible: e.target.checked })} />
                      Collapsible
                    </label>
                    <label className={cn("inline-flex items-center gap-1.5", (!b.visible || !b.collapsible || !canEdit) ? "opacity-60" : "cursor-pointer")}>
                      <input type="checkbox" checked={b.startCollapsed} disabled={!b.visible || !b.collapsible || !canEdit} onChange={(e) => setBlock(i, { startCollapsed: e.target.checked })} />
                      Start collapsed
                    </label>
                  </div>
                </div>
                {canEdit && (
                  <div className="flex shrink-0 flex-col">
                    <button type="button" className="btn-ghost h-7 w-7 p-0" aria-label={`Move ${info.label} up`} disabled={i === 0} onClick={() => setLayout(move(layout, i, -1))}><ArrowUp className="h-4 w-4" /></button>
                    <button type="button" className="btn-ghost h-7 w-7 p-0" aria-label={`Move ${info.label} down`} disabled={i === layout.length - 1} onClick={() => setLayout(move(layout, i, 1))}><ArrowDown className="h-4 w-4" /></button>
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ol>

      {canEdit && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button type="button" className="btn-primary" disabled={!dirty || saving} onClick={save}>{saving ? "Saving…" : "Save layout"}</button>
          {dirty && <button type="button" className="btn-ghost" disabled={saving} onClick={() => setLayout(saved)}>Discard changes</button>}
          {!isDefault && <button type="button" className="btn-ghost ml-auto text-xs" disabled={saving} onClick={() => setLayout(DEFAULT_GUEST_LAYOUT.map((b) => ({ ...b })))}>Reset to default order</button>}
        </div>
      )}
      <Banner msg={msg} onClose={() => setMsg(null)} />
    </div>
  );
}
