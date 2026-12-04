import type { SeatingGuest, SeatingItem } from "@/lib/seating";
import type { Highlight, HighlightMark } from "@/lib/highlights";

export interface SeatingRequest {
  id: string;
  invitee_id: string;
  invitee_name: string;
  assembly_id: string | null;
  from_table_id: string | null;
  to_table_id: string | null;
  requested_by: string;
  requested_at: string;
}

/** GET /api/events/[id]/seating */
export interface SeatingData {
  items: SeatingItem[];
  usage: Record<string, { seats: number; guests: number }>;
  guests: SeatingGuest[];
  requests: SeatingRequest[];
  clones: { id: string; name: string; index: number }[];
  guestsCanSee: boolean;   // guests see their table on their invitation link
  highlights: Highlight[];
  marks: HighlightMark[];  // notes withheld (null) on other clones' guests for clone planners
  me: {
    role: string;
    email: string;
    assemblyId: string | null;
    canEditLayout: boolean;
    canSeat: boolean;
    canApprove: boolean;
    needsApproval: boolean;   // co-planner: moving/unseating someone seated becomes an owner request
  };
}

/** dataTransfer type for dragging guests between the guest panel and tables. */
export const GUEST_DRAG = "application/x-inviteaz-guests";
