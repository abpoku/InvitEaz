/** Links that open a venue in the guest's own maps app. Pure — no browser APIs. */

export interface VenueParts {
  venue_name?: string | null; address?: string | null; city?: string | null;
  state?: string | null; zip?: string | null; country?: string | null;
}

/** What maps search for: the venue name plus its full address, so a named place resolves even
 * when the street address alone is ambiguous. Empty when nothing is set. */
export function venueQuery(v: VenueParts): string {
  return [v.venue_name, v.address, v.city, [v.state, v.zip].filter(Boolean).join(" "), v.country]
    .map((s) => (s || "").trim()).filter(Boolean).join(", ");
}

export type MapsPlatform = "apple" | "android" | "other";

/** Which maps app a user agent should get: Apple Maps on iPhone/iPad/Mac (iPadOS reports itself as
 * a Mac), the geo: handler on Android (opens whatever map app is the default), Google Maps on the
 * web everywhere else. */
export function mapsPlatform(userAgent: string): MapsPlatform {
  if (/Android/i.test(userAgent)) return "android";
  if (/iPhone|iPad|iPod|Macintosh|Mac OS X/i.test(userAgent)) return "apple";
  return "other";
}

export function mapsHref(query: string, platform: MapsPlatform): string {
  const q = encodeURIComponent(query);
  if (platform === "apple") return `https://maps.apple.com/?q=${q}`;
  if (platform === "android") return `geo:0,0?q=${q}`;
  return `https://www.google.com/maps/search/?api=1&query=${q}`;
}
