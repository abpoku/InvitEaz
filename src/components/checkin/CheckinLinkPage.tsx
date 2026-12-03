"use client";

import { useEffect, useState } from "react";
import { EnvelopeMark } from "@/components/EnvelopeMark";
import { CheckInManager } from "@/components/checkin/CheckInManager";

const NAME_KEY = "inviteaz.checkin.name";

/** The no-login check-in page. Asks the volunteer's name once (kept on this phone) so each check-in
 * records who let the guest in, then shows the same check-in screen as the Check-in tab. */
export function CheckinLinkPage({ token }: { token: string }) {
  const [name, setName] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [ready, setReady] = useState(false);
  const [event, setEvent] = useState<string | null>(null);
  const [gone, setGone] = useState<string | null>(null);

  useEffect(() => {
    try { const saved = localStorage.getItem(NAME_KEY); if (saved) { setName(saved); setDraft(saved); } } catch {}
    setReady(true);
    (async () => {
      try {
        const res = await fetch(`/api/checkin/${token}`, { cache: "no-store" });
        let d: any = {};
        try { d = await res.json(); } catch {}
        if (!res.ok) setGone(d.error || "This check-in link isn't active.");
        else setEvent(d.eventName);
      } catch {}
    })();
  }, [token]);

  function save(e: React.FormEvent) {
    e.preventDefault();
    const v = draft.trim().slice(0, 60);
    if (!v) return;
    try { localStorage.setItem(NAME_KEY, v); } catch {}
    setName(v);
  }

  return (
    <div className="min-h-screen bg-paper">
      <header className="border-b border-paper-line bg-white">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3 sm:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <EnvelopeMark className="h-5 w-7 shrink-0" />
            <div className="min-w-0">
              <p className="truncate font-serif text-lg text-ink">{event || "Guest check-in"}</p>
              {event && <p className="text-xs text-ink-faint">Guest check-in</p>}
            </div>
          </div>
          {name && (
            <button onClick={() => setName(null)} className="shrink-0 text-xs text-ink-faint hover:text-ink-soft">
              {name} · change
            </button>
          )}
        </div>
      </header>

      {gone ? (
        <p className="mx-auto max-w-md p-8 text-center text-sm text-ink-soft">{gone}</p>
      ) : !ready ? null : !name ? (
        <form onSubmit={save} className="mx-auto max-w-sm space-y-3 p-8">
          <p className="font-serif text-xl text-ink">Who&apos;s checking guests in?</p>
          <p className="text-sm text-ink-soft">Your name is saved with each check-in, so the organizer knows who let each guest in.</p>
          <input className="input h-12 text-base" autoFocus placeholder="Your name" value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={60} aria-label="Your name" />
          <button className="btn-primary w-full" disabled={!draft.trim()}>Start checking in</button>
        </form>
      ) : (
        <CheckInManager api={`/api/checkin/${token}`} by={name} />
      )}
    </div>
  );
}
