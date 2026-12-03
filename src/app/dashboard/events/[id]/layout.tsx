import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { getEventById, getMembership, computeEffectiveStatus, getEventStats, isCloneScopedRole } from "@/lib/models/events";
import { getAssembly, getAssemblyStats, listAssemblies } from "@/lib/models/assemblies";
import { StatusBadge } from "@/components/StatusBadge";
import { formatDateShort, formatTime } from "@/lib/utils";
import { EventActions } from "@/components/EventActions";
import { EventTabs } from "@/components/EventTabs";
import { EventHeaderStats } from "@/components/EventHeaderStats";
import { PageFrame } from "@/components/PageFrame";
import { countPendingRequests } from "@/lib/models/seating";
import { hasLevel, permissionsFor } from "@/lib/team-access";

export default async function EventLayout({ children, params }: { children: React.ReactNode; params: { id: string } }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const event = await getEventById(params.id);
  if (!event) notFound();

  const membership = await getMembership(params.id, user.id);
  if (!membership) notFound();

  const isCloneScoped = isCloneScopedRole(membership.role);
  const assembly = isCloneScoped && membership.assembly_id ? await getAssembly(membership.assembly_id) : null;
  const stats = isCloneScoped
    ? await getAssemblyStats(params.id, membership.assembly_id)
    : await getEventStats(params.id);
  const status = computeEffectiveStatus(event);

  // Each clone's numbers (plus Unassigned), so the header can follow a tab's clone filter without a
  // round trip. Full-event roles only — a clone-scoped planner's stats above are already their clone.
  const clones = isCloneScoped ? [] : await listAssemblies(params.id);
  const byClone = clones.length > 0
    ? Object.fromEntries(await Promise.all([
        ...clones.map(async (c) => [c.id, { name: c.name, stats: await getAssemblyStats(params.id, c.id) }] as const),
        (async () => ["unassigned", { name: "Unassigned", stats: await getAssemblyStats(params.id, null) }] as const)(),
      ]))
    : undefined;

  const perms = permissionsFor(membership);
  // Headcount in the header is guest-list information: a support team sees it only with Guest list,
  // Reports or Check-in access.
  const showStats = membership.role !== "support" || (["guests", "reports", "checkin"] as const).some((f) => hasLevel(perms, f, "view"));

  // Seating changes clone planners asked for — only the owner can approve, so only the owner gets the badge.
  const seatingPending = membership.role === "owner" ? await countPendingRequests(params.id) : 0;

  return (
    <div>
      <div data-print-hide className="border-b border-paper-line">
        <PageFrame className="px-4 sm:px-8 py-4 sm:py-6">
        <Link href="/dashboard" className="text-sm text-ink-faint hover:text-ink-soft">← All events</Link>
        <div className="mt-2 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 sm:gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="font-serif text-2xl text-ink break-words">{event.name}</h1>
              <StatusBadge status={status} />
              {assembly && <span className="chip bg-wine-500/10 text-wine-600">{assembly.name}</span>}
              {membership.team_name && <span className="chip bg-wine-500/10 text-wine-600">{membership.team_name} team</span>}
            </div>
            <p className="mt-1 text-sm text-ink-soft">
              {formatDateShort(event.event_date)} at {formatTime(event.event_time)}
              {event.city ? ` · ${event.city}` : event.location_type === "virtual" ? " · Virtual" : ""}
            </p>
          </div>
          <EventActions event={event} status={status} role={membership.role} />
        </div>

        {showStats && <EventHeaderStats stats={stats} byClone={byClone} />}

        <nav className="mt-4 -mb-4 sm:mt-6 sm:-mb-6 max-sm:-mx-4">
          <EventTabs eventId={params.id} role={membership.role} perms={perms} seatingPending={seatingPending} />
        </nav>
        </PageFrame>
      </div>
      <div>{children}</div>
    </div>
  );
}
