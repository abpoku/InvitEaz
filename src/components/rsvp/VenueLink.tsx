"use client";

import { useEffect, useState } from "react";
import { MapPin } from "lucide-react";
import { mapsHref, mapsPlatform, venueQuery, type MapsPlatform, type VenueParts } from "@/lib/maps";

/** The event's location line on guest pages. In person with an address: a link that opens the
 * guest's maps app. Starts as a Google Maps link (works everywhere, and matches the server render),
 * then switches to the device's own maps app once we know what device this is. */
/** `bare`: no pin icon (the caller draws its own, e.g. the event card's icon rows). */
export function VenueLink({ event, className, bare }: { event: VenueParts & { location_type?: string | null }; className?: string; bare?: boolean }) {
  const [platform, setPlatform] = useState<MapsPlatform>("other");
  useEffect(() => { setPlatform(mapsPlatform(navigator.userAgent)); }, []);

  if (event.location_type === "virtual") return <p className={className}>Virtual event — link provided after you RSVP</p>;
  const label = [event.venue_name, event.address, event.city, event.state].filter(Boolean).join(", ");
  if (!label) return <p className={className}>Location to be announced</p>;

  const href = mapsHref(venueQuery(event), platform);
  const web = href.startsWith("https:");
  return (
    <p className={className}>
      <a
        href={href}
        {...(web ? { target: "_blank", rel: "noopener noreferrer" } : {})}
        className="inline-flex items-start gap-1 text-wine-700 underline decoration-wine-200 underline-offset-2 hover:decoration-wine-500"
        title="Open in your maps app"
      >
        {!bare && <MapPin className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}
        <span>{label}</span>
      </a>
    </p>
  );
}
