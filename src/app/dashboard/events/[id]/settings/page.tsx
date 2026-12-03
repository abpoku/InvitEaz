import { notFound } from "next/navigation";
import { getEventById, listMembers, getMembership, isCloneScopedRole } from "@/lib/models/events";
import { requireUser } from "@/lib/session";
import { EventSettingsForm } from "@/components/settings/EventSettingsForm";
import { CoPlannersPanel } from "@/components/settings/CoPlannersPanel";
import { DangerZone } from "@/components/settings/DangerZone";
import { GuestPageSettings } from "@/components/settings/GuestPageSettings";

export default async function SettingsPage({ params }: { params: { id: string } }) {
  const event = (await getEventById(params.id))!;
  const user = await requireUser();
  const membership = await getMembership(params.id, user.id);
  if (!membership || isCloneScopedRole(membership.role) || membership.role === "support") notFound();
  const members = (await listMembers(params.id)) as any[];
  const isOwner = event.owner_id === user.id;

  return (
    <div className="p-4 sm:p-8 mx-auto max-w-3xl space-y-8">
      <div>
        <h2 className="font-serif text-xl text-ink">Settings</h2>
        <p className="mt-1 text-sm text-ink-soft">Edit event details, the program and guest page, manage co-planners, and control who can RSVP.</p>
      </div>

      <EventSettingsForm event={event} />
      <div id="guest-page" className="space-y-8 scroll-mt-4">
        <GuestPageSettings eventId={params.id} canEdit={membership.role === "owner" || membership.role === "admin"} />
      </div>
      <CoPlannersPanel eventId={params.id} members={members} isOwner={isOwner} />
      {isOwner && <DangerZone eventId={params.id} eventName={event.name} />}
    </div>
  );
}
