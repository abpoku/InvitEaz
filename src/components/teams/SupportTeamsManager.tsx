"use client";

import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { ChevronDown, Link2, Trash2, Users, X } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  FEATURES, FEATURE_ORDER, NO_ACCESS, TEAM_PRESETS, describePermissions, hasLevel,
  type Feature, type Permissions,
} from "@/lib/team-access";

interface Member { id: string; email: string; name: string | null; status: "active" | "pending" }
interface Team { id: string; name: string; permissions: Permissions; linkToken: string | null; members: Member[] }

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

/** Overview → Support teams (owner only): create teams such as Protocol or Ushers, choose each
 * team's access per feature, add people by email, and optionally give a team a no-login check-in
 * link. */
export function SupportTeamsManager({ eventId, initialTeams }: { eventId: string; initialTeams: Team[] }) {
  const base = `/api/events/${eventId}/teams`;
  const [teams, setTeams] = useState<Team[]>(initialTeams);
  const [creating, setCreating] = useState<{ name: string; permissions: Permissions } | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function create() {
    if (!creating) return;
    setBusy(true); setError(null);
    const r = await send(base, "POST", creating);
    setBusy(false);
    if (!r.ok) return setError(r.data.error);
    setTeams(r.data.teams);
    setOpenId(r.data.id);
    setCreating(null);
  }

  return (
    <div className="card p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-serif text-lg text-ink">Support teams</p>
          <p className="mt-1 text-sm text-ink-soft">
            Give helpers (protocol, ushers, a ticketing desk) access to only what they need: checking guests in, the guest list,
            tickets or seating, each as view only or with editing.
          </p>
        </div>
        {!creating && <button onClick={() => setCreating({ name: "", permissions: { ...NO_ACCESS, checkin: "edit" } })} className="btn-secondary shrink-0">+ New team</button>}
      </div>

      {error && <p className="mt-3 text-sm text-clay-600">{error}</p>}

      {creating && (
        <div className="mt-4 rounded-lg border border-paper-line p-4">
          <p className="text-sm font-medium text-ink">New team</p>
          <p className="mt-2 text-xs text-ink-faint">Start from</p>
          <div className="mt-1.5 flex flex-wrap gap-2">
            {TEAM_PRESETS.map((p) => (
              <button key={p.name} title={p.hint} onClick={() => setCreating({ name: p.name, permissions: { ...p.permissions } })}
                className={cn("rounded-full border px-3 py-1 text-sm", creating.name === p.name ? "border-wine-500 bg-wine-500/10 text-wine-700" : "border-paper-line text-ink-soft hover:border-ink/30")}>
                {p.name}
              </button>
            ))}
          </div>
          <label className="mt-4 block">
            <span className="label">Team name</span>
            <input className="input" value={creating.name} maxLength={60} placeholder="e.g. Protocol team" onChange={(e) => setCreating({ ...creating, name: e.target.value })} />
          </label>
          <AccessEditor value={creating.permissions} onChange={(permissions) => setCreating({ ...creating, permissions })} />
          <div className="mt-4 flex gap-2">
            <button onClick={create} disabled={busy || !creating.name.trim()} className="btn-primary">{busy ? "Creating…" : "Create team"}</button>
            <button onClick={() => setCreating(null)} className="btn-ghost">Cancel</button>
          </div>
        </div>
      )}

      {teams.length === 0 && !creating && (
        <p className="mt-4 rounded border border-dashed border-paper-line px-4 py-6 text-center text-sm text-ink-faint">
          No teams yet. Create one, add people by email, and they&apos;ll see only the parts of this event you allow.
        </p>
      )}

      <ul className="mt-4 space-y-3">
        {teams.map((t) => (
          <TeamCard key={t.id} team={t} base={base} open={openId === t.id}
            onToggle={() => setOpenId(openId === t.id ? null : t.id)} onTeams={setTeams} />
        ))}
      </ul>
    </div>
  );
}

function AccessEditor({ value, onChange }: { value: Permissions; onChange: (p: Permissions) => void }) {
  return (
    <div className="mt-4">
      <p className="label">Access</p>
      <div className="divide-y divide-paper-line rounded-lg border border-paper-line">
        {FEATURE_ORDER.map((f) => (
          <fieldset key={f} className="grid gap-2 px-3 py-3 sm:grid-cols-[160px_1fr] sm:items-center">
            <legend className="sr-only">{FEATURES[f].label}</legend>
            <div>
              <p className="text-sm text-ink">{FEATURES[f].label}</p>
              <p className="text-xs text-ink-faint">{FEATURES[f].hint}</p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {FEATURES[f].levels.map((l) => (
                <label key={l.id} title={l.hint}
                  className={cn("cursor-pointer rounded-full border px-3 py-1 text-sm",
                    value[f] === l.id ? (l.id === "none" ? "border-ink/40 bg-ink/[0.06] text-ink" : "border-wine-500 bg-wine-500/10 text-wine-700") : "border-paper-line text-ink-soft hover:border-ink/30")}>
                  <input type="radio" className="sr-only" name={`perm-${f}`} checked={value[f] === l.id} onChange={() => onChange({ ...value, [f]: l.id })} />
                  {l.label}
                </label>
              ))}
            </div>
            {value[f] !== "none" && FEATURES[f].levels.find((l) => l.id === value[f])?.hint && (
              <p className="text-xs text-ink-faint sm:col-start-2">{FEATURES[f].levels.find((l) => l.id === value[f])!.hint}</p>
            )}
          </fieldset>
        ))}
      </div>
    </div>
  );
}

function TeamCard({ team, base, open, onToggle, onTeams }: {
  team: Team; base: string; open: boolean; onToggle: () => void; onTeams: (t: Team[]) => void;
}) {
  const url = `${base}/${team.id}`;
  const [editing, setEditing] = useState<{ name: string; permissions: Permissions } | null>(null);
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const granted = describePermissions(team.permissions);

  async function run(u: string, method: string, body?: unknown) {
    setBusy(true); setError(null);
    const r = await send(u, method, body);
    setBusy(false);
    if (!r.ok) { setError(r.data.error); return false; }
    onTeams(r.data.teams);
    return true;
  }

  return (
    <li className="rounded-lg border border-paper-line">
      <button onClick={onToggle} aria-expanded={open} className="flex w-full items-start justify-between gap-3 px-4 py-3 text-left hover:bg-paper-soft/50">
        <span className="min-w-0">
          <span className="flex items-center gap-2 text-sm font-medium text-ink">
            {team.name}
            <span className="flex items-center gap-1 text-xs font-normal text-ink-faint"><Users className="h-3.5 w-3.5" aria-hidden="true" />{team.members.length}</span>
            {team.linkToken && <span className="flex items-center gap-1 text-xs font-normal text-ink-faint"><Link2 className="h-3.5 w-3.5" aria-hidden="true" />Link on</span>}
          </span>
          <span className="mt-1 flex flex-wrap gap-1">
            {granted.length ? granted.map((g) => <span key={g} className="chip bg-ink/[0.05] text-ink-soft">{g}</span>)
              : <span className="text-xs text-ink-faint">No access yet</span>}
          </span>
        </span>
        <ChevronDown className={cn("mt-1 h-4 w-4 shrink-0 text-ink-faint transition-transform", open && "rotate-180")} aria-hidden="true" />
      </button>

      {open && (
        <div className="space-y-5 border-t border-paper-line px-4 py-4">
          {error && <p className="text-sm text-clay-600">{error}</p>}

          {/* Access */}
          {editing ? (
            <div>
              <label className="block">
                <span className="label">Team name</span>
                <input className="input" value={editing.name} maxLength={60} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
              </label>
              <AccessEditor value={editing.permissions} onChange={(permissions) => setEditing({ ...editing, permissions })} />
              <div className="mt-3 flex gap-2">
                <button disabled={busy || !editing.name.trim()} onClick={async () => { if (await run(url, "PATCH", editing)) setEditing(null); }} className="btn-primary">Save</button>
                <button onClick={() => setEditing(null)} className="btn-ghost">Cancel</button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <button onClick={() => setEditing({ name: team.name, permissions: { ...team.permissions } })} className="btn-secondary">Edit name &amp; access</button>
              <button disabled={busy} onClick={() => { if (confirm(`Delete the ${team.name} team? Its ${team.members.length} member${team.members.length === 1 ? "" : "s"} will lose access${team.linkToken ? " and its check-in link will stop working" : ""}.`)) run(url, "DELETE"); }}
                className="btn-ghost gap-1.5 text-clay-600"><Trash2 className="h-4 w-4" aria-hidden="true" />Delete team</button>
            </div>
          )}

          {/* Members */}
          <div>
            <p className="label">Members</p>
            {team.members.length === 0 ? (
              <p className="text-sm text-ink-faint">Nobody yet. Add people by email: they&apos;ll get an invitation to sign in (or create an account).</p>
            ) : (
              <ul className="divide-y divide-paper-line rounded border border-paper-line">
                {team.members.map((m) => (
                  <li key={m.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                    <span className="min-w-0">
                      <span className="block truncate text-ink">{m.name || m.email}</span>
                      <span className="block truncate text-xs text-ink-faint">{m.name ? m.email : ""}{m.status === "pending" ? `${m.name ? " · " : ""}Invited, hasn't signed up yet` : ""}</span>
                    </span>
                    <button disabled={busy} onClick={() => { if (confirm(`Remove ${m.name || m.email} from ${team.name}?`)) run(`${url}/members/${m.id}`, "DELETE"); }}
                      className="btn-ghost h-8 w-8 shrink-0 p-0" aria-label={`Remove ${m.email}`}><X className="h-4 w-4" /></button>
                  </li>
                ))}
              </ul>
            )}
            <form className="mt-2 flex gap-2" onSubmit={async (e) => { e.preventDefault(); if (await run(`${url}/members`, "POST", { email })) setEmail(""); }}>
              <input className="input flex-1" type="email" placeholder="name@example.com" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Email to add" />
              <button disabled={busy || !email.trim()} className="btn-primary shrink-0">Add</button>
            </form>
          </div>

          {/* Check-in link */}
          <CheckinLink team={team} busy={busy} onSet={(link) => run(url, "PATCH", { link })} />
        </div>
      )}
    </li>
  );
}

function CheckinLink({ team, busy, onSet }: { team: Team; busy: boolean; onSet: (link: "on" | "off" | "new") => void }) {
  const [origin, setOrigin] = useState("");
  const [copied, setCopied] = useState(false);
  const [showQr, setShowQr] = useState(false);
  useEffect(() => setOrigin(window.location.origin), []);
  const can = hasLevel(team.permissions, "checkin", "view");
  const link = team.linkToken ? `${origin}/checkin/${team.linkToken}` : "";
  const extras = [
    hasLevel(team.permissions, "seating", "view") && "table numbers",
    hasLevel(team.permissions, "tickets", "view") && "balances",
  ].filter(Boolean) as string[];

  return (
    <div>
      <p className="label">No-login check-in link</p>
      {!can ? (
        <p className="text-sm text-ink-faint">Give this team Check-in access to create a link volunteers can use without an account.</p>
      ) : !team.linkToken ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className="flex-1 text-sm text-ink-soft">For door volunteers without an account: anyone with the link can {hasLevel(team.permissions, "checkin", "edit") ? "check guests in" : "see arrivals"}, and nothing else.</p>
          <button disabled={busy} onClick={() => onSet("on")} className="btn-secondary shrink-0">Create link</button>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex gap-2">
            <input className="input flex-1 text-sm" readOnly value={link} onFocus={(e) => e.currentTarget.select()} aria-label="Check-in link" />
            <button onClick={async () => { try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1600); } catch {} }} className="btn-primary shrink-0">{copied ? "Copied!" : "Copy"}</button>
          </div>
          <p className="text-xs text-ink-faint">
            Opens check-in only{extras.length ? `, showing ${extras.join(" and ")}` : ""}, with no sign-in. Volunteers enter their name, which is recorded with each check-in.
            If the link gets forwarded too widely, replace it: the old one stops working.
          </p>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => setShowQr((v) => !v)} className="btn-ghost text-sm">{showQr ? "Hide QR code" : "Show QR code"}</button>
            <button disabled={busy} onClick={() => { if (confirm("Replace the link? The current one will stop working.")) onSet("new"); }} className="btn-ghost text-sm">Replace link</button>
            <button disabled={busy} onClick={() => { if (confirm("Turn off the check-in link? Anyone using it will lose access.")) onSet("off"); }} className="btn-ghost text-sm text-clay-600">Turn off</button>
          </div>
          {showQr && link && (
            <div className="inline-block rounded border border-paper-line bg-white p-3"><QRCodeSVG value={link} size={150} fgColor="#1E2233" /></div>
          )}
        </div>
      )}
    </div>
  );
}

export type { Team as SupportTeam, Feature };
