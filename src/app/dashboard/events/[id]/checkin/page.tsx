import { getEventAccess } from "@/lib/session";
import { hasLevel } from "@/lib/team-access";
import { NoAccess } from "@/components/NoAccess";
import { CheckInManager } from "@/components/checkin/CheckInManager";

export default async function CheckinPage({ params }: { params: { id: string } }) {
  const me = await getEventAccess(params.id);
  if (!me || !hasLevel(me.perms, "checkin", "view")) return <NoAccess title="Check-in" what="check-in" />;
  return <CheckInManager api={`/api/events/${params.id}/checkin`} />;
}
