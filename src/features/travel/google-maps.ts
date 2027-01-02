// Plain links that need no account or key: nothing goes to Google before a click
import type { LatLon, RouteLeg } from "./model";
import type { Travel } from "./routes";

const MODE: Record<Travel, string> = { walk: "walking", car: "driving", straight: "transit" };
// Google accepts at most 9 stops between the start and the end
const MAX_STOPS = 11;
const coords = (p: LatLon) => `${p.lat},${p.lon}`;
const link = (path: string, params: Record<string, string>) => `https://www.google.com/maps/${path}/?${new URLSearchParams({ api: "1", ...params })}`;

// With an address Google finds the place itself, with its opinions and hours, otherwise it is only a pin
export const placeLink = (at: LatLon, name: string, address: string) => link("search", { query: address ? [!address.startsWith(name) && name, address].filter(Boolean).join(", ") : coords(at) });
export const legLink = (l: RouteLeg) => link("dir", { origin: coords(l.from), destination: coords(l.to), travelmode: MODE[l.travel] });
// null = no route, or more stops than Google accepts
export function dayLink(legs: RouteLeg[]): string | null {
  const stops = legs.length ? [legs[0].from, ...legs.map((l) => l.to)] : [];
  if (stops.length < 2 || stops.length > MAX_STOPS) return null;
  const between = stops.slice(1, -1).map(coords).join("|");
  return link("dir", { origin: coords(stops[0]), destination: coords(stops.at(-1)!), ...(between && { waypoints: between }), travelmode: legs.every((l) => l.travel === "walk") ? "walking" : "driving" });
}
