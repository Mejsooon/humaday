// Server only and without user data. An error or no response is undefined; null = the server answered that it does not
// know the place.
import "server-only";

import tzlookup from "@photostructure/tz-lookup";
import { z } from "zod";

import { distanceKm, type LatLon, type PointKind } from "./model";
import type { SavedRoute } from "./routes";

export type Place = LatLon & { title: string; address: string; kind: PointKind };
// Where to look for places: in a whole country, in a large area, or around one point
export type Reach = { country: string } | { box: Box } | { near: LatLon; km: number };
export type Box = [west: number, south: number, east: number, north: number];
// reach: only of a country or an area too large to be one point
export type FoundCity = LatLon & { country: string; tz: string | null; reach?: Reach };
// names: in every language the map knows. importance: 0 to 1, how well known the place is
export type NamedPlace = Place & { names: string[]; importance: number; box: Box };

const LIMIT_MS = 4000;
const WEEK_S = 7 * 24 * 3600;
const short = (s: string, n: number) => s.slice(0, n).trim();

// A repeated request comes from the cache: public servers have strict limits
async function fetchJson<T>(url: URL, schema: z.ZodType<T>, onRefusal?: () => void): Promise<T | null> {
  // E2e tests do not ask other people's servers
  if (process.env.GEO_DISABLED === "1") return null;
  try {
    const response = await fetch(url, {
      headers: { "User-Agent": process.env.GEO_USER_AGENT || "trip-planner/1.0" },
      signal: AbortSignal.timeout(LIMIT_MS),
      next: { revalidate: WEEK_S },
    });
    if (!response.ok) {
      // 5xx is an outage, the rest (also the 629 of Nominatim) says that we ask for too much
      if (response.status < 500 || response.status > 599) onRefusal?.();
      return null;
    }
    const result = schema.safeParse(await response.json());
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

// The policy of Nominatim allows one request a second for the whole app, and Photon asks for restraint. shortcut: counted in
// one process, like the limit of an account
const TURN_MS = 1100;
// A longer queue means too many people at once; then a place waits for another try
const MAX_WAIT_MS = 10_000;
const FAILURES = 2;
const REST_MS = 60_000;
const REFUSED_REST_MS = 10 * 60_000;
const servers = new Map<string, { next: number; failures: number; restsUntil: number }>();
// Answers of this process, so a repeated question does not take a turn
const MAX_ANSWERS = 500;
const answers = new Map<string, unknown>();
async function fetchInTurn<T>(url: URL, schema: z.ZodType<T>): Promise<T | null> {
  if (process.env.GEO_DISABLED === "1") return null;
  const known = answers.get(url.href);
  if (known !== undefined) return known as T;
  const server = servers.get(url.host) ?? { next: 0, failures: 0, restsUntil: 0 };
  servers.set(url.host, server);
  const now = Date.now();
  // A server that does not answer would hold up every place of a long plan
  if (now < server.restsUntil) return null;
  const turn = Math.max(now, server.next);
  if (turn - now > MAX_WAIT_MS) return null;
  server.next = turn + TURN_MS;
  if (turn > now) await new Promise((resolve) => setTimeout(resolve, turn - now));
  if (Date.now() < server.restsUntil) return null;
  // Asking on after a refusal would get the whole app blocked for longer
  const answer = await fetchJson(url, schema, () => {
    console.error("Map server refused", url.host);
    server.restsUntil = Date.now() + REFUSED_REST_MS;
  });
  server.failures = answer === null ? server.failures + 1 : 0;
  if (server.failures >= FAILURES) Object.assign(server, { failures: 0, restsUntil: Math.max(server.restsUntil, Date.now() + REST_MS) });
  if (answer !== null) {
    if (answers.size >= MAX_ANSWERS) answers.clear();
    answers.set(url.href, answer);
  }
  return answer;
}

const latitude = z.number().min(-90).max(90);
const longitude = z.number().min(-180).max(180);
const optionalText = z.string().optional();
const photonSchema = z.object({
  features: z.array(
    z.object({
      geometry: z.object({ coordinates: z.tuple([longitude, latitude]) }),
      properties: z.object({ name: optionalText, street: optionalText, housenumber: optionalText, city: optionalText, osm_key: optionalText, osm_value: optionalText }),
    }),
  ),
});
const nominatimSchema = z.array(
  z.object({
    lat: z.coerce.number().pipe(latitude),
    lon: z.coerce.number().pipe(longitude),
    name: optionalText,
    display_name: z.string(),
    category: optionalText,
    type: optionalText,
    addresstype: optionalText,
    importance: z.number().optional(),
    // South, north, west, east
    boundingbox: z.tuple([z.coerce.number(), z.coerce.number(), z.coerce.number(), z.coerce.number()]).optional(),
    namedetails: z.record(z.string(), z.string()).nullish(),
    address: z.object({ road: optionalText, house_number: optionalText, city: optionalText, town: optionalText, village: optionalText, country: optionalText, country_code: optionalText }).optional(),
  }),
);

const FOOD = ["restaurant", "cafe", "bar", "pub", "fast_food", "food_court", "ice_cream", "biergarten", "bakery", "pastry", "confectionery", "marketplace"];
const LODGING = ["hotel", "hostel", "guest_house", "apartment", "motel", "chalet", "camp_site", "alpine_hut"];
function kindOf(key = "", value = ""): PointKind {
  if (key === "aeroway") return "air";
  if (key === "railway" || key === "public_transport" || ["bus_station", "bus_stop", "ferry_terminal"].includes(value)) return "transit";
  if (key === "tourism" && LODGING.includes(value)) return "bed";
  return FOOD.includes(value) ? "food" : "see";
}

// About 1 km: enough for "nearest to the stay", and the exact address is not sent
const roughly = (x: number) => x.toFixed(2);

const boxAround = ({ lat, lon }: LatLon, latMargin: number, lonMargin = latMargin): Box => [lon - lonMargin, lat - latMargin, lon + lonMargin, lat + latMargin];
const KM_IN_DEGREE = 111;
const viewbox = (box: Box) => box.map(roughly).join(",");

async function nominatim(q: string, limit: number, options: Record<string, string> = {}) {
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.search = new URLSearchParams({ q, format: "jsonv2", addressdetails: "1", "accept-language": "pl", limit: String(limit), ...options }).toString();
  return fetchInTurn(url, nominatimSchema);
}
const around = (near: LatLon | null): Record<string, string> => (near ? { viewbox: viewbox(boxAround(near, 0.5)) } : {});

type Match = z.infer<typeof nominatimSchema>[number];
function boxOf({ boundingbox, lat, lon }: Match): Box {
  const [south, north, west, east] = boundingbox ?? [lat, lat, lon, lon];
  return [west, south, east, north];
}
function toPlace(m: Match): Place {
  const street = [m.address?.road, m.address?.house_number].filter(Boolean).join(" ");
  const city = m.address?.city ?? m.address?.town ?? m.address?.village;
  return {
    title: short(m.name || street || m.display_name.split(",")[0], 120),
    address: short([street, city].filter(Boolean).join(", ") || m.display_name, 200),
    lat: m.lat,
    lon: m.lon,
    kind: kindOf(m.category, m.type),
  };
}

// null = no answer
async function photon(q: string, near: LatLon | null, ask: <T>(url: URL, schema: z.ZodType<T>) => Promise<T | null>): Promise<Place[] | null> {
  const url = new URL("https://photon.komoot.io/api/");
  url.search = new URLSearchParams({ q, limit: "8", ...(near && { lat: roughly(near.lat), lon: roughly(near.lon) }) }).toString();
  const answer = await ask(url, photonSchema);
  return (
    answer?.features.map(({ geometry: { coordinates: c }, properties: p }): Place => {
      const street = [p.street, p.housenumber].filter(Boolean).join(" ");
      return { title: short(p.name || street || q, 120), address: short([street, p.city].filter(Boolean).join(", "), 200), lat: c[1], lon: c[0], kind: kindOf(p.osm_key, p.osm_value) };
    }) ?? null
  );
}

// exact: asks Nominatim too. Its policy forbids suggestions while typing, so only on an explicit request.
export async function searchPlaces(q: string, near: LatLon | null, exact: boolean): Promise<Place[]> {
  const found = (await photon(q, near, fetchJson)) ?? [];
  if (found.length || !exact) return found;
  return ((await nominatim(q, 8, around(near))) ?? []).map(toPlace);
}

// For many places one after another. null = the map does not answer
export const findNear = (q: string, near: LatLon): Promise<Place[] | null> => photon(q, near, fetchInTurn);

// Only what lies within the reach. null = the map does not answer
export async function findNamed(q: string, reach: Reach): Promise<NamedPlace[] | null> {
  const where: Record<string, string> =
    "country" in reach
      ? { countrycodes: reach.country }
      : { bounded: "1", viewbox: viewbox("box" in reach ? reach.box : boxAround(reach.near, reach.km / KM_IN_DEGREE, reach.km / (KM_IN_DEGREE * Math.max(0.1, Math.cos((reach.near.lat * Math.PI) / 180))))) };
  const result = await nominatim(q, 8, { namedetails: "1", ...where });
  return result && result.map((m) => ({ ...toPlace(m), names: [m.name ?? "", ...Object.values(m.namedetails ?? {})], importance: m.importance ?? 0, box: boxOf(m) }));
}

export function timezoneAt({ lat, lon }: LatLon): string | null {
  try {
    return tzlookup(lat, lon);
  } catch {
    return null;
  }
}

// An area with more than this from one corner to the other does not fit around its middle
const LARGE_KM = 400;
const AREAS = ["boundary", "place", "natural"];
// A theme park is a destination, a sculpture or a bar with the name of the trip is not
const KNOWN_THING = 0.2;
// onlyKnown: an area or a well known single thing. null = not found, undefined = the map does not answer
export async function findCity(q: string, onlyKnown = false): Promise<FoundCity | null | undefined> {
  const result = await nominatim(q, 1);
  const m = result?.[0];
  if (!m) return result === null ? undefined : null;
  if (onlyKnown && !AREAS.includes(m.category ?? "") && (m.importance ?? 0) < KNOWN_THING) return null;
  const countryCode = m.address?.country_code?.toUpperCase() ?? "";
  const country = /^[A-Z]{2}$/.test(countryCode) ? new Intl.DisplayNames("pl", { type: "region" }).of(countryCode) : undefined;
  const box = boxOf(m);
  const [west, south, east, north] = box;
  const isLarge = distanceKm({ lat: south, lon: west }, { lat: north, lon: east }) > LARGE_KM;
  const reach: Reach | null = m.addresstype === "country" && country ? { country: countryCode.toLowerCase() } : isLarge ? { box } : null;
  return { lat: m.lat, lon: m.lon, country: short(country ?? m.address?.country ?? "", 60), tz: timezoneAt(m), ...(reach && { reach }) };
}

// null = not found, undefined = the map does not answer
export async function findAddress(q: string, near: LatLon | null): Promise<LatLon | null | undefined> {
  const result = await nominatim(q, 1, around(near));
  const m = result?.[0];
  return m ? { lat: m.lat, lon: m.lon } : result === null ? undefined : null;
}

const routeSchema = z.object({ code: z.literal("Ok"), routes: z.array(z.object({ distance: z.number(), duration: z.number(), geometry: z.string().max(190_000) })).min(1) });
// A longer route gets a simplified line: no visible difference on the map, and it takes tens of times less space
const FULL_LINE_KM = 30;
const PROFILE = { walk: "routed-foot", car: "routed-car" };

// OSRM on OpenStreetMap data, the FOSSGIS server; null = no route or no answer
export async function findRoute(travel: "walk" | "car", from: LatLon, to: LatLon): Promise<Omit<SavedRoute, "key"> | null> {
  const p = (x: LatLon) => `${x.lon.toFixed(5)},${x.lat.toFixed(5)}`;
  const url = new URL(`https://routing.openstreetmap.de/${PROFILE[travel]}/route/v1/driving/${p(from)};${p(to)}`);
  url.search = new URLSearchParams({ overview: distanceKm(from, to) > FULL_LINE_KM ? "simplified" : "full", geometries: "polyline" }).toString();
  const r = (await fetchJson(url, routeSchema))?.routes[0];
  return r ? { km: Math.round(r.distance / 10) / 100, min: Math.round(r.duration / 60), line: r.geometry } : null;
}
