import Link from "next/link";
import { getEventById, getMembership, listMembers, isCloneScopedRole } from "@/lib/models/events";
import { listInvitees } from "@/lib/models/invitees";
import { listQuestions } from "@/lib/models/rsvp";
import { listAssemblies } from "@/lib/models/assemblies";
import { listInviteeFields } from "@/lib/models/invitee-fields";
import { getTicketingConfig } from "@/lib/models/ticketing";
import { requireUser } from "@/lib/session";
import { formatDate, formatTime } from "@/lib/utils";
import { ShareCard } from "@/components/ShareCard";
import { AssembliesManager } from "@/components/assemblies/AssembliesManager";
import { LeadPlannerCoPlanners } from "@/components/assemblies/LeadPlannerCoPlanners";
import { FormBuilder } from "@/components/rsvp-form/FormBuilder";
import { TicketingManager } from "@/components/ticketing/TicketingManager";
import { SupportTeamsManager } from "@/components/teams/SupportTeamsManager";
import { PickupsManager } from "@/components/pickups/PickupsManager";
import { pickupsPayload } from "@/lib/pickups-api";
import { listTeams } from "@/lib/models/support-teams";
import { describePermissions, permissionsFor } from "@/lib/team-access";

export default async function EventOverviewPage({ params }: { params: { id: string } }) {
  const user = await requireUser();
  const membership = await getMembership(params.id, user.id);
  const isLeadPlanner = membership?.role === "lead_planner";
  const isCloneScoped = !!membership && isCloneScopedRole(membership.role);
  const isSupport = membership?.role === "support";
  // Support teams see the event details and their own access — none of the planning setup below.
  const planner = !isCloneScoped && !isSupport;
  const assemblyId = isCloneScoped ? membership!.assembly_id : null;

  const event = (await getEventById(params.id))!;
  const isOwner = event.owner_id === user.id;
  const invitees = planner ? await listInvitees(params.id, assemblyId) : [];
  const questions = await listQuestions(params.id);
  const [assemblies, members] = !planner ? [[], []] : await Promise.all([listAssemblies(params.id), listMembers(params.id)]);
  const ticketingConfig = !planner ? null : await getTicketingConfig(params.id);
  const teams = planner && isOwner ? await listTeams(params.id) : [];
  const pickups = planner ? await pickupsPayload(params.id) : null;
  const dropdownFields = !planner
    ? []
    : (await listInviteeFields(params.id)).filter((f) => f.kind === "custom" && f.field_type === "dropdown" && f.active && f.id !== ticketingConfig?.field?.id);

  const steps = [
    { done: !!event.name && !!event.event_date, label: "Event details added", href: `/dashboard/events/${params.id}/settings` },
    { done: questions.length > 0, label: "RSVP form built", href: `#rsvp-form-section` },
    { done: invitees.length > 0, label: "Invitees added", href: `/dashboard/events/${params.id}/invitees` },
    { done: event.status !== "draft", label: "Event published", href: "" },
  ];

  return (
    <div className="p-4 sm:p-8 mx-auto max-w-6xl grid lg:grid-cols-[1fr_320px] gap-6 sm:gap-8">
      <div className="space-y-6">
        {/* Publishing is a master-planner concern — clone-scoped roles have nothing to do with any of these steps. */}
        {event.status === "draft" && planner && (
          <div className="card p-6">
            <p className="font-serif text-lg text-ink">Get ready to publish</p>
            <ul className="mt-4 space-y-2.5">
              {steps.map((s) => (
                <li key={s.label} className="flex items-center gap-2.5 text-sm">
                  <span className={`w-4 h-4 rounded-full border flex items-center justify-center text-[10px] ${s.done ? "bg-moss-500 border-moss-500 text-white" : "border-ink/25 text-transparent"}`}>✓</span>
                  {s.href ? (
                    <Link href={s.href} className={s.done ? "text-ink-soft" : "text-ink hover:underline"}>{s.label}</Link>
                  ) : (
                    <span className="text-ink-soft">{s.label}</span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="card p-6">
          <p className="font-serif text-lg text-ink">Event details</p>
          <dl className="mt-4 grid grid-cols-[90px_1fr] sm:grid-cols-[120px_1fr] gap-y-3 gap-x-3 text-sm">
            <dt className="text-ink-faint">Date & time</dt>
            <dd className="text-ink">{formatDate(event.event_date)} at {formatTime(event.event_time)}{event.end_time ? ` – ${formatTime(event.end_time)}` : ""}</dd>

            <dt className="text-ink-faint">Location</dt>
            <dd className="text-ink">
              {event.location_type === "virtual"
                ? "Virtual event"
                : [event.venue_name, event.address, event.city, event.state].filter(Boolean).join(", ") || "Not set"}
              {event.location_type === "hybrid" && " · also virtual"}
            </dd>

            {event.description && (
              <>
                <dt className="text-ink-faint">Description</dt>
                <dd className="text-ink-soft">{event.description}</dd>
              </>
            )}

            <dt className="text-ink-faint">RSVP deadline</dt>
            <dd className="text-ink">{event.rsvp_deadline ? new Date(event.rsvp_deadline).toLocaleString() : "Not set"}</dd>

            <dt className="text-ink-faint">Visibility</dt>
            <dd className="text-ink">
              {event.visibility === "invite_only" ? "Invited guests only" : event.visibility === "public" ? "Open link" : "Invites + open link"}
            </dd>

            {event.instructions && (
              <>
                <dt className="text-ink-faint">Instructions</dt>
                <dd className="text-ink-soft">{event.instructions}</dd>
              </>
            )}
          </dl>
        </div>

        {isSupport && (
          <div className="card p-6">
            <p className="font-serif text-lg text-ink">Your access</p>
            <p className="mt-1 text-sm text-ink-soft">
              You&apos;re on the <span className="text-ink">{membership!.team_name}</span> team. The event owner chose what your team can see and do:
            </p>
            <ul className="mt-3 space-y-1.5 text-sm">
              {describePermissions(permissionsFor(membership!)).map((line) => <li key={line} className="text-ink">• {line}</li>)}
              {describePermissions(permissionsFor(membership!)).length === 0 && <li className="text-ink-faint">Nothing yet. Ask the event owner to give your team access.</li>}
            </ul>
          </div>
        )}

        {planner && (
          <div id="rsvp-form-section">
            <FormBuilder eventId={params.id} />
          </div>
        )}

        {planner && ticketingConfig && (
          <TicketingManager
            eventId={params.id}
            canManage={membership?.role === "owner" || membership?.role === "admin"}
            initialConfig={ticketingConfig as any}
            dropdownFields={dropdownFields.map((f) => ({ id: f.id, label: f.label }))}
          />
        )}

        {planner && pickups && (
          <PickupsManager
            eventId={params.id}
            canEdit={membership?.role === "owner" || membership?.role === "admin"}
            ticketing={!!event.ticketing_enabled}
            initial={pickups}
          />
        )}

        {planner && (
          <AssembliesManager
            eventId={params.id}
            canManage={membership?.role === "owner" || membership?.role === "admin"}
            isOwner={isOwner}
            initialAssemblies={assemblies as any}
            initialMembers={members as any}
          />
        )}

        {planner && isOwner && <SupportTeamsManager eventId={params.id} initialTeams={teams} />}

        {isLeadPlanner && membership!.assembly_id && (
          <LeadPlannerCoPlanners eventId={params.id} assemblyId={membership!.assembly_id} />
        )}
      </div>

      <div className="space-y-6">
        <ShareCard slug={event.slug} visibility={event.visibility} status={event.status} />
      </div>
    </div>
  );
}
