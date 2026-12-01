"use client";

import { AlignLeft, CalendarDays, Clock, Hourglass, MapPin, Shirt, Video } from "lucide-react";
import { formatDate, formatTime } from "@/lib/utils";
import { VenueLink } from "@/components/rsvp/VenueLink";

/** One detail line: a small tinted icon tile, then the text. */
function Row({ icon: Icon, label, children }: { icon: typeof Clock; label: string; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-3">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-wine-50 text-wine-700" aria-hidden="true">
        <Icon className="h-4 w-4" />
      </span>
      <div className="min-w-0 flex-1 pt-1.5 text-sm text-ink-soft leading-snug">
        <span className="sr-only">{label}: </span>
        {children}
      </div>
    </li>
  );
}

/** The event card at the top of every guest page (/r/, /g/, /e/). */
export function EventHeader({ event }: { event: any }) {
  const virtual = event.location_type === "virtual";
  // Planners can hide the deadline (Settings → "Show the deadline to guests"); it's still enforced.
  const deadline = event.rsvp_deadline && event.show_rsvp_deadline !== 0 ? new Date(event.rsvp_deadline) : null;
  return (
    <div className="card p-6">
      <h1 className="font-serif text-2xl text-ink leading-tight">{event.name}</h1>

      <ul className="mt-5 space-y-3">
        <Row icon={CalendarDays} label="Date">
          <span className="font-medium text-ink">{formatDate(event.event_date)}</span>
        </Row>
        {event.event_time && (
          <Row icon={Clock} label="Time">
            {formatTime(event.event_time)}{event.end_time ? ` – ${formatTime(event.end_time)}` : ""}
          </Row>
        )}
        <Row icon={virtual ? Video : MapPin} label="Location">
          <VenueLink event={event} bare />
        </Row>
        {event.dress_code && (
          <Row icon={Shirt} label="Dress code">
            <span className="text-ink-faint">Dress code · </span>{event.dress_code}
          </Row>
        )}
      </ul>

      {event.description && (
        <div className="mt-5 border-t border-paper-line pt-5">
          <ul>
            <Row icon={AlignLeft} label="About this event">
              <p className="leading-relaxed whitespace-pre-line">{event.description}</p>
            </Row>
          </ul>
        </div>
      )}

      {deadline && !Number.isNaN(deadline.getTime()) && (
        <div className="mt-5 flex items-center gap-2.5 rounded-lg bg-brass-50 px-3.5 py-2.5 text-sm text-brass-600">
          <Hourglass className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Please respond by{" "}
            <span className="font-medium">
              {deadline.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" })}
              {" at "}
              {deadline.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}
            </span>
          </span>
        </div>
      )}
    </div>
  );
}
