"use client";

import { createContext, useContext } from "react";
import { normalizeProgram, type GuestBlockSetting, type GuestProgram, type ProgramItem } from "@/lib/guest-page";

/** Set by the planner's preview (Settings → Guest page). The guest pages then load from the
 * planner preview API instead of the public one, never submit anything, fit inside the preview
 * frame, and show the planner's *unsaved* layout/program edits. */
export interface GuestPreview {
  dataUrl: string;                 // planner preview API URL for this guest/household
  fileUrl: string;                 // the planner's program-file URL
  layout?: GuestBlockSetting[];    // unsaved layout edits
  program?: ProgramItem[];         // unsaved program edits
}

export const GuestPreviewContext = createContext<GuestPreview | null>(null);
export const useGuestPreview = () => useContext(GuestPreviewContext);

export const PREVIEW_SUBMIT_NOTE = "This is a preview — nothing was sent. Guests see a confirmation here after they respond.";

/** Swap in the planner's unsaved layout and program. A program with no items and no file is null,
 * the same rule the server uses (guestProgramFor). */
export function withPreviewEdits<T extends { layout: GuestBlockSetting[]; program: GuestProgram | null }>(data: T, preview: GuestPreview | null): T {
  if (!preview) return data;
  // Same cleanup the server applies on save (blank rows dropped, text trimmed).
  const items = preview.program ? normalizeProgram(preview.program) : data.program?.items ?? [];
  const file = data.program?.file ?? null;
  return {
    ...data,
    layout: preview.layout ?? data.layout,
    program: items.length || file ? { items, file } : null,
  };
}
