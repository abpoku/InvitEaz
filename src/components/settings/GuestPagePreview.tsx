"use client";

import { useEffect, useMemo, useState } from "react";
import { X } from "lucide-react";
import type { GuestBlockSetting, ProgramItem } from "@/lib/guest-page";
import { GuestPreviewContext, type GuestPreview } from "@/components/rsvp/preview";
import { RsvpExperience } from "@/components/rsvp/RsvpExperience";
import { GroupRsvpExperience } from "@/components/rsvp/GroupRsvpExperience";

interface Options { invitees: { id: string; name: string; group: string | null }[]; groups: { id: string; name: string }[] }

/** A phone-sized preview of the real guest invitation page for any guest (their individual link)
 * or household (its group link), with the planner's unsaved layout/program edits applied. Loads
 * through the planner preview API: nothing is marked opened, and submitting is a no-op. */
export function GuestPagePreview({ eventId, layout, program, onClose }: {
  eventId: string; layout: GuestBlockSetting[]; program: ProgramItem[]; onClose: () => void;
}) {
  const api = `/api/events/${eventId}/guest-page/preview`;
  const [options, setOptions] = useState<Options | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [who, setWho] = useState<string>(""); // "g:<groupId>" or "i:<inviteeId>"

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch(api);
        let data: any = {};
        try { data = await res.json(); } catch {}
        if (!res.ok) { setLoadError(data.error || "We couldn't load your guest list."); return; }
        setOptions(data);
        // Start on a household if there is one — it shows the most sections.
        setWho(data.groups[0] ? `g:${data.groups[0].id}` : data.invitees[0] ? `i:${data.invitees[0].id}` : "");
      } catch {
        setLoadError("We couldn't reach the server. Check your connection and try again.");
      }
    })();
  }, [api]);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", esc);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", esc); document.body.style.overflow = prev; };
  }, [onClose]);

  const [kind, id] = who.split(":") as ["g" | "i", string];
  const preview: GuestPreview | null = useMemo(() => (who ? {
    dataUrl: `${api}?${kind === "g" ? "group" : "invitee"}=${encodeURIComponent(id)}`,
    fileUrl: `/api/events/${eventId}/guest-page/program-file`,
    layout,
    program,
  } : null), [who, kind, id, api, eventId, layout, program]);

  const label = !options ? "" : kind === "g"
    ? `${options.groups.find((g) => g.id === id)?.name || "This household"}'s group link`
    : `${options.invitees.find((i) => i.id === id)?.name || "This guest"}'s invitation link`;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-ink/40 backdrop-blur-[2px]" role="dialog" aria-modal="true" aria-label="Guest page preview">
      <div className="mx-auto flex h-full w-full max-w-md flex-col sm:py-6">
        <div className="flex flex-col gap-2 bg-white px-4 py-3 sm:rounded-t-xl border-b border-paper-line">
          <div className="flex items-center justify-between gap-3">
            <p className="font-serif text-lg text-ink">Guest page preview</p>
            <button onClick={onClose} className="btn-ghost h-8 w-8 p-0" aria-label="Close preview"><X className="h-5 w-5" /></button>
          </div>
          {options && (options.groups.length > 0 || options.invitees.length > 0) && (
            <select className="input py-1.5 text-sm" value={who} onChange={(e) => setWho(e.target.value)} aria-label="Preview as">
              {options.groups.length > 0 && (
                <optgroup label="Household (group) links">
                  {options.groups.map((g) => <option key={g.id} value={`g:${g.id}`}>{g.name}</option>)}
                </optgroup>
              )}
              <optgroup label="Individual links">
                {options.invitees.map((i) => <option key={i.id} value={`i:${i.id}`}>{i.name}{i.group ? ` (${i.group})` : ""}</option>)}
              </optgroup>
            </select>
          )}
          <p className="text-xs text-ink-faint">
            {label && <>Showing {label}. </>}Includes your unsaved changes. Nothing here is sent, and it doesn&apos;t count as the guest opening their link.
          </p>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto bg-paper sm:rounded-b-xl">
          {loadError ? (
            <p className="p-6 text-sm text-clay-600">{loadError}</p>
          ) : !options ? (
            <p className="p-6 text-sm text-ink-faint">Loading…</p>
          ) : !preview ? (
            <p className="p-6 text-sm text-ink-faint">Add a guest first — the preview shows the page as one of your guests would see it.</p>
          ) : (
            <GuestPreviewContext.Provider value={preview}>
              {kind === "g" ? <GroupRsvpExperience key={who} token="preview" /> : <RsvpExperience key={who} token="preview" />}
            </GuestPreviewContext.Provider>
          )}
        </div>
      </div>
    </div>
  );
}
