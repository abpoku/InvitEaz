import { listPickupItems, pickupTotals, pickupFieldOptions } from "@/lib/models/pickups";
import { PICKUP_LIMITS } from "@/lib/pickups";

/** Shared by the pickups routes (route files may only export handlers). */
export async function pickupsPayload(eventId: string) {
  const [items, totals, fields] = await Promise.all([listPickupItems(eventId), pickupTotals(eventId), pickupFieldOptions(eventId)]);
  return { items, totals, fields };
}

export function cleanItem(body: any): { name: string; description: string | null } | { error: string } {
  const name = typeof body.name === "string" ? body.name.trim().slice(0, PICKUP_LIMITS.name) : "";
  if (!name) return { error: "Give the item a name." };
  const description = typeof body.description === "string" && body.description.trim() ? body.description.trim().slice(0, PICKUP_LIMITS.description) : null;
  return { name, description };
}

