import { CommunicationsCenter } from "@/components/messages/CommunicationsCenter";
import { listGroups } from "@/lib/models/invitees";
import { getEventById } from "@/lib/models/events";
import { twilioConfigured } from "@/lib/sms";
import { listAssemblies } from "@/lib/models/assemblies";
import { getEventAccess } from "@/lib/session";
import { hasLevel } from "@/lib/team-access";
import { NoAccess } from "@/components/NoAccess";

export default async function MessagesPage({ params }: { params: { id: string } }) {
  const me = await getEventAccess(params.id);
  if (!me || !hasLevel(me.perms, "messages", "view")) return <NoAccess title="Messages" what="messages" />;
  const assemblyId = me.assemblyId;

  const [groups, assemblies, event] = await Promise.all([
    listGroups(params.id, assemblyId),
    assemblyId ? Promise.resolve([]) : listAssemblies(params.id),
    getEventById(params.id),
  ]);

  return (
    <CommunicationsCenter
      eventId={params.id}
      eventName={event?.name || "the event"}
      groups={groups}
      assemblies={assemblies}
      twilioConfigured={twilioConfigured()}
      canSend={hasLevel(me.perms, "messages", "send")}
    />
  );
}
