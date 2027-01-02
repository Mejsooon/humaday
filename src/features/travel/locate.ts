// Where the places of a trip are. Server only: one call can keep the public map servers busy for most of a minute, so it
// is not an action that a browser could call.
import "server-only";

import { plain, sameWord, words } from "@/features/food/library";
import { isKnownCity, samePlaceName } from "./airports";
import { findAddress, findCity, findNamed, findNear, type Box, type FoundCity, type NamedPlace, type Place, type Reach } from "./geo";
import { distanceKm, type LatLon, type Trip } from "./model";

// Public map servers cut off our whole server for asking too often, so each account has a limit. shortcut: the counter
// lives in the memory of one process, so each server instance counts on its own; move it to a table or Redis when the
// map servers start to object
const PER_MINUTE = 30;
const LONGEST_WINDOW_MS = 10 * 60_000;
const requests = new Map<string, number[]>();
const timesOf = (key: string, windowMs: number) => (requests.get(key) ?? []).filter((t) => t > Date.now() - windowMs);
export function tooOften(key: string, limit = PER_MINUTE, windowMs = 60_000): boolean {
  const now = Date.now();
  // Accounts without recent requests go, so the map does not grow
  for (const [id, times] of requests) if (times[times.length - 1] <= now - LONGEST_WINDOW_MS) requests.delete(id);
  if (timesOf(key, windowMs).length >= limit) return true;
  requests.set(key, [...timesOf(key, LONGEST_WINDOW_MS), now]);
  return false;
}

export type Destination = FoundCity & { isCountryOnly?: true };
// "Tatry, Polska": the country tells places of one name apart; when it does not fit the destination, the name alone
// counts. A title that is no place ("Objazd autem") leaves the country. null = not found, undefined = no answer.
export async function findDestination(title: string, country: string): Promise<Destination | null | undefined> {
  if (!country) return findCity(title);
  const exact = await findCity(`${title}, ${country}`, true);
  if (exact !== null) return exact;
  const named = await findCity(title, true);
  if (named !== null) return named;
  const whole = await findCity(country, true);
  return whole && { ...whole, isCountryOnly: true };
}

// "Lizbona z Olą" is no place, but the Lisbon saved before says more than the middle of its country
type Before = Pick<Trip, "title" | "country" | "at">;
export const isVaguer = (found: Destination | null | undefined, next: Pick<Trip, "title" | "country">, before: Before): boolean =>
  Boolean(found?.isCountryOnly && before.at && samePlaceName(next.title, before.title) && (next.country === before.country || !before.country));

export type Missing = "unknown" | "ambiguous" | "noAnswer" | "noArea" | "notChecked";
export type Located = (Pick<Place, "address" | "kind"> & { at: LatLon }) | { at: null; why: Missing };

const FAR_KM = 200;
// Places of one name are one place when they are this close (a ruin and the village next to it) or share their area (the
// islands and the region named after them)
const SAME_PLACE_KM = 30;
const overlap = ([w1, s1, e1, n1]: Box, [w2, s2, e2, n2]: Box) => w1 <= e2 && w2 <= e1 && s1 <= n2 && s2 <= n1;
const isSamePlace = (a: NamedPlace, b: NamedPlace) => distanceKm(a, b) <= SAME_PLACE_KM || overlap(a.box, b.box);
// About as long as the map servers need for the largest plan of one action
export const SEARCH_MS = 45_000;
// In 10 minutes: the largest plans with corrections. Nominatim has refused our requests after about 60 in a few minutes.
const PLACES_IN_WINDOW = 50;

const found = ({ address, kind, lat, lon }: Place): Located => ({ address, kind, at: { lat, lon } });
const missing = (why: Missing): Located => ({ at: null, why });

// The map always answers something, so only a place of this whole name counts
function isNamed(place: string, names: string[], without: string[] = []): boolean {
  const own = words(place).filter((w) => !without.some((t) => sameWord(w, t)));
  const known = names.flatMap(words);
  return own.length > 0 && own.every((w) => known.some((n) => sameWord(w, n)));
}
// What follows the comma only says where the place is ("Ribeira, Porto"). The server requires it, so it is not in the name.
async function findByName(place: string, reach: Reach) {
  const name = place.split(",")[0];
  return (await findNamed(place, reach))?.filter((p) => isNamed(name, p.names) || p.names.some((n) => plain(n) === plain(name).trim()));
}

async function locateNear(place: string, title: string, at: LatLon): Promise<Located> {
  const isClose = (p: Place) => distanceKm(p, at) < FAR_KM;
  const near = (await findNear(`${place}, ${title}`.slice(0, 120), at))?.find((p) => isNamed(place, [p.title], words(title)) && isClose(p));
  if (near) return found(near);
  const named = await findByName(place, { near: at, km: FAR_KM });
  const [closest] = (named ?? []).filter(isClose).sort((a, b) => distanceKm(a, at) - distanceKm(b, at));
  return closest ? found(closest) : missing(named ? "unknown" : "noAnswer");
}

// In a whole country one name can be many places. The best known one counts only when no other comes close to it.
async function locateWithin(place: string, reach: Reach): Promise<Located> {
  const named = await findByName(place, reach);
  if (!named) return missing("noAnswer");
  const [best, ...others] = [...named].sort((a, b) => b.importance - a.importance);
  if (!best) return missing("unknown");
  return others.some((p) => p.importance >= best.importance / 2 && !isSamePlace(p, best)) ? missing("ambiguous") : found(best);
}

// A plan is often sent again after a correction, and then its places are not counted twice
function isOverLimit(userId: string, place: string): boolean {
  const key = `place:${userId}:${place}`;
  if (timesOf(key, LONGEST_WINDOW_MS).length > 0) return false;
  if (tooOften(`places:${userId}`, PLACES_IN_WINDOW, LONGEST_WINDOW_MS)) return true;
  requests.set(key, [Date.now()]);
  return false;
}

// One answer for each place, in their order. A wrong marker is worse than none, so a place that is not certain has the
// reason instead. before: the trip as it is saved, when this change gives it another title or country.
export async function locatePlaces(userId: string, trip: Before & { before?: Before }, places: string[], until = Date.now() + SEARCH_MS): Promise<Located[]> {
  if (places.length === 0) return [];
  const destination = await findDestination(trip.title, trip.country);
  // A city stays one point, also Singapore, which is a country, and Tokyo with its far islands
  const isCity = isKnownCity(trip.title);
  const own = trip.at ?? (trip.before && isVaguer(destination, trip, trip.before) ? trip.before.at : null);
  const at = own ?? destination ?? null;
  // The saved position can be the middle of a country, and around it there are only wrong places
  if (destination === undefined && !(isCity && own)) return places.map(() => missing("noAnswer"));
  // A trip that stands somewhere else than the middle of the found area has its own, closer place
  const reach = !isCity && destination?.reach && (!own || distanceKm(own, destination) < 1) ? destination.reach : null;
  if (!reach && !at) return places.map(() => missing("noArea"));
  const result: Located[] = [];
  // One after another: the limit of the map servers counts for the whole app
  for (const place of places) {
    const isLate = Date.now() > until || isOverLimit(userId, place);
    result.push(isLate ? missing("notChecked") : reach ? await locateWithin(place, reach) : await locateNear(place, trip.title, at!));
  }
  return result;
}

// A stay is often known only by its street, which has no name to compare, so an address with a house number takes the
// first answer, as the address of the whole trip does
export async function locateStay(userId: string, trip: Before, place: string, until?: number): Promise<Located> {
  const [named] = await locatePlaces(userId, trip, [place], until);
  if (named.at || named.why !== "unknown" || !/\d/.test(place)) return named;
  const at = await findAddress(place, trip.at);
  return at ? { address: place, kind: "bed", at } : missing(at === null ? "unknown" : "noAnswer");
}
