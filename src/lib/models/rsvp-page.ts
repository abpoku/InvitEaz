import { getInvitationByToken, markInvitationOpened, groupMembers } from "@/lib/models/invitees";
import { getEventById, computeEffectiveStatus } from "@/lib/models/events";
import { listQuestions, getLatestResponse, getAnswersForResponse } from "@/lib/models/rsvp";
import { donationNoteFor } from "@/lib/donation-note";
import { guestSeatingFor } from "@/lib/models/seating";
import { guestHouseholdFor, guestLayoutFor, guestProgramFor } from "@/lib/models/guest-page";
import { guestTicketsFor } from "@/lib/models/ticketing";
import { guestCheckinFor } from "@/lib/models/checkin";

/** Everything the individual invitation page (/r/[token]) shows. `markOpened: false` is the
 * planner's preview (Settings → Guest page), which must not count as the guest opening it. */
export async function loadRsvpPage(token: string, { markOpened = true }: { markOpened?: boolean } = {}):
  Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; status: number; error: string }> {
  const invitation = await getInvitationByToken(token);
  if (!invitation) return { ok: false, status: 404, error: "This invitation link isn't valid." };

  const event = await getEventById(invitation.event_id);
  if (!event) return { ok: false, status: 404, error: "This event no longer exists." };

  if (markOpened) await markInvitationOpened(invitation.id);

  const questions = await listQuestions(event.id);
  const latest = await getLatestResponse(invitation.id);
  const answers = latest ? await getAnswersForResponse(latest.id) : [];
  const members = invitation.invitee?.group_id ? await groupMembers(invitation.invitee.group_id) : [];
  const [seating, program, household, tickets, checkin] = await Promise.all([
    invitation.invitee ? guestSeatingFor(event, [invitation.invitee.id]) : null,
    guestProgramFor(event),
    guestHouseholdFor(invitation.invitee?.group_id),
    guestTicketsFor(event.id, invitation.invitee),
    // The check-in code is their own link as a QR code — shown once they've said they're coming.
    invitation.invitee && latest?.rsvp_status === "attending"
      ? guestCheckinFor(event.id, `/r/${token}`, [invitation.invitee.id], members.length ? members.map((m: { id: string }) => m.id) : [invitation.invitee.id])
      : null,
  ]);

  const locked = event.status === "cancelled"
    ? false
    : computeEffectiveStatus(event) === "rsvp_closed" || computeEffectiveStatus(event) === "completed";

  return {
    ok: true,
    data: {
      event: { ...event, effective_status: computeEffectiveStatus(event) },
      invitee: invitation.invitee,
      questions,
      groupMembers: members,
      donationNote: donationNoteFor(event),
      seating,
      program,
      household,
      tickets,
      checkin,
      layout: guestLayoutFor(event),
      existingResponse: latest ? { ...latest, answers } : null,
      locked,
    },
  };
}
