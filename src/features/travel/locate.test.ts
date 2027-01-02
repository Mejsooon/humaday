import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { locatePlaces as LocatePlaces, locateStay as LocateStay } from "./locate";

const json = (body: unknown, status = 200) => ({ ok: status === 200, status, json: async () => body });
type Spot = { names: string[]; lat: number; lon: number; country?: string; importance?: number; type?: [category: string, type: string, addresstype: string]; box?: [number, number, number, number] };
const spot = (names: string | string[], lat: number, lon: number, o: Partial<Spot> = {}): Spot => ({ names: [names].flat(), lat, lon, ...o });
const nominatim = ({ names, lat, lon, country = "no", importance = 0.3, type = ["tourism", "attraction", "tourism"], box }: Spot) => ({
  lat: String(lat), lon: String(lon), name: names[0], display_name: names[0], category: type[0], type: type[1], addresstype: type[2], importance,
  address: { country_code: country, country }, namedetails: Object.fromEntries(names.map((n, i) => [`name:${i}`, n])), ...(box && { boundingbox: box.map(String) }),
});
const photon = ({ names, lat, lon }: Spot) => ({ geometry: { coordinates: [lon, lat] }, properties: { name: names[0] } });

const NORWAY = spot("Norwegia", 64.5, 11.5, { type: ["boundary", "administrative", "country"], box: [57.9, 71.2, 4.5, 31.1], importance: 0.9 });
const LISBON = spot("Lizbona", 38.71, -9.14, { country: "pt", type: ["boundary", "administrative", "city"], box: [38.69, 38.8, -9.23, -9.09] });
const TOUR = { title: "Fiordy i góry, objazd autem", country: "Norwegia", at: null };
const CITY = { title: "Lizbona", country: "Portugalia", at: { lat: 38.71, lon: -9.14 } };

// What the two servers know, by the exact question; anything else is not found
let known: Record<string, Spot[]>;
let photonKnows: Record<string, Spot[]>;
let isDown: Record<"photon" | "nominatim", boolean>;
let refuses: boolean;
let asked: { host: "photon" | "nominatim"; q: string; at: number; params: URLSearchParams }[];
let locatePlaces: typeof LocatePlaces;
let locateStay: typeof LocateStay;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout"] });
  [known, photonKnows, isDown, asked] = [{ Norwegia: [NORWAY], "Lizbona, Portugalia": [LISBON] }, {}, { photon: false, nominatim: false }, []];
  refuses = false;
  vi.stubGlobal("fetch", async (url: URL) => {
    const host = url.host.startsWith("photon") ? "photon" : "nominatim";
    const q = url.searchParams.get("q")!;
    asked.push({ host, q, at: Date.now(), params: url.searchParams });
    if (isDown[host]) {
      await new Promise((resolve) => setTimeout(resolve, 4000));
      throw new DOMException("too long", "TimeoutError");
    }
    if (refuses) return json("", 629);
    return host === "photon" ? json({ features: (photonKnows[q] ?? []).map(photon) }) : json((known[q] ?? []).map(nominatim));
  });
  // The counters and remembered answers live as long as the module
  vi.resetModules();
  ({ locatePlaces, locateStay } = await import("./locate"));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function locate(...[trip, places]: [Parameters<typeof LocatePlaces>[1], string[]]) {
  let result: Awaited<ReturnType<typeof LocatePlaces>> | undefined;
  void locatePlaces("user", trip, places).then((r) => (result = r));
  while (!result) await vi.advanceTimersByTimeAsync(100);
  return result;
}
const askedOf = (host: "photon" | "nominatim") => asked.filter((a) => a.host === host);

it("a stay is found by its name or by its street with a number, and another unknown name is not guessed", async () => {
  const stay = async (place: string) => {
    let result: Awaited<ReturnType<typeof LocateStay>> | undefined;
    void locateStay("user", TOUR, place).then((r) => (result = r));
    while (!result) await vi.advanceTimersByTimeAsync(100);
    return result;
  };
  known["Fjord Hotel, Bergen"] = [spot("Fjord Hotel", 60.39, 5.32)];
  known["Bryggen 5, Bergen"] = [spot("", 60.4, 5.33)];
  known["Cicha przystań"] = [spot("Coś innego", 60, 5)];
  expect(await stay("Fjord Hotel, Bergen")).toMatchObject({ at: { lat: 60.39 } });
  expect(await stay("Bryggen 5, Bergen")).toMatchObject({ at: { lat: 60.4 }, address: "Bryggen 5, Bergen" });
  expect(await stay("Cicha przystań")).toEqual({ at: null, why: "unknown" });
});

describe("a tour with a descriptive title", () => {
  it("is looked for in its country, also far from the middle, without the title in the question", async () => {
    // A sculpture abroad with the same name as the trip is not its destination
    known[TOUR.title] = [spot(TOUR.title, 52, 20, { country: "pl", importance: 0, type: ["tourism", "artwork", "tourism"] })];
    known["North Cape"] = [spot(["Nordkapp", "North Cape"], 71.17, 25.78)];
    known["Kanion Sjoa"] = [spot(["Sjoa", "Kanion Sjoa"], 61.68, 9.55)];
    expect(await locate(TOUR, ["North Cape", "Kanion Sjoa"])).toMatchObject([{ at: { lat: 71.17, lon: 25.78 } }, { at: { lat: 61.68, lon: 9.55 } }]);
    const last = asked.at(-1)!;
    expect([last.q, last.params.get("countrycodes")]).toEqual(["Kanion Sjoa", "no"]);
    expect(askedOf("photon")).toEqual([]);
  });

  it("works the same for a trip already saved with the middle of the country", async () => {
    known["North Cape"] = [spot(["Nordkapp", "North Cape"], 71.17, 25.78)];
    expect(await locate({ ...TOUR, at: { lat: 64.5, lon: 11.5 } }, ["North Cape"])).toMatchObject([{ at: { lat: 71.17 } }]);
  });

  it("gives no marker to another name or to one of several equal places, and the town after a comma decides", async () => {
    known["Stary Rynek"] = [spot("Rynek", 60, 10)];
    known.Sandvika = [spot("Sandvika", 59.89, 10.53, { importance: 0.4 }), spot("Sandvika", 64.46, 13.59, { importance: 0.3 })];
    known["Sandvika, Lierne"] = [spot("Sandvika", 64.46, 13.59)];
    known.Lofoten = [spot("Lofoten", 68.2, 14, { box: [67.6, 68.6, 12.5, 15.2] }), spot("Lofoten", 68.0, 13, { box: [67.7, 68.5, 12.8, 15] })];
    known.Geiranger = [spot("Geiranger", 62.1, 7.2, { importance: 0.5 }), spot("Geiranger", 59.9, 10.7, { importance: 0.05 })];
    expect(await locate(TOUR, ["Stary Rynek", "Sandvika", "Sandvika, Lierne", "Geiranger", "Lofoten"])).toMatchObject([
      { at: null, why: "unknown" },
      { at: null, why: "ambiguous" },
      { at: { lat: 64.46 } },
      { at: { lat: 62.1 } },
      { at: { lat: 68.2 } },
    ]);
  });

  it("is not pinned to an unknown thing of its name, nor searched around the middle of the country when the map is silent", async () => {
    known[`${TOUR.title}, Norwegia`] = [spot(TOUR.title, 59, 10, { importance: 0, type: ["tourism", "artwork", "tourism"] })];
    known["North Cape"] = [spot("North Cape", 71.17, 25.78)];
    expect(await locate(TOUR, ["North Cape"])).toMatchObject([{ at: { lat: 71.17 } }]);
    isDown.nominatim = true;
    photonKnows["Sandvika, Inny objazd"] = [spot("Sandvika", 64.46, 13.59)];
    expect(await locate({ title: "Inny objazd", country: "Norwegia", at: { lat: 64.5, lon: 11.5 } }, ["Sandvika"])).toEqual([{ at: null, why: "noAnswer" }]);
  });

  it("without a country there is nowhere to look", async () => {
    expect(await locate({ ...TOUR, country: "" }, ["North Cape"])).toEqual([{ at: null, why: "noArea" }]);
  });
});

describe("a trip to one city", () => {
  it("asks as before: near the city, with its name, and not further than 200 km", async () => {
    photonKnows["Livraria Lello, Lizbona"] = [spot("Livraria Lello", 41.15, -8.61)];
    photonKnows["Clube de Fado, Lizbona"] = [spot("Inny klub", 38.71, -9.13), spot("Clube de Fado", 38.71, -9.13)];
    expect(await locate(CITY, ["Clube de Fado", "Livraria Lello"])).toMatchObject([{ at: { lat: 38.71, lon: -9.13 } }, { at: null, why: "unknown" }]);
    expect(askedOf("photon").map((a) => [a.q, a.params.get("lat")])).toEqual([["Clube de Fado, Lizbona", "38.71"], ["Livraria Lello, Lizbona", "38.71"]]);
  });

  it("keeps its area when its title has become descriptive", async () => {
    known.Portugalia = [spot("Portugalia", 39.6, -8, { country: "pt", type: ["boundary", "administrative", "country"] })];
    known["Livraria Lello"] = [spot("Livraria Lello", 41.15, -8.61)];
    expect(await locate({ ...CITY, title: "Lizbona z Olą" }, ["Livraria Lello"])).toEqual([{ at: null, why: "unknown" }]);
    expect(await locate({ ...CITY, title: "Lizbona z Olą", at: null, before: CITY }, ["Livraria Lello"])).toEqual([{ at: null, why: "unknown" }]);
  });

  it("stays a city also when the map draws it very large", async () => {
    known["Tokio, Japonia"] = [spot("Tokio", 35.68, 139.76, { country: "jp", type: ["boundary", "administrative", "province"], box: [20.2, 35.9, 135.8, 154.2] })];
    photonKnows["Ichiran, Tokio"] = [spot("Ichiran", 35.66, 139.7)];
    expect(await locate({ title: "Tokio", country: "Japonia", at: null }, ["Ichiran"])).toMatchObject([{ at: { lat: 35.66 } }]);
  });

  it("takes the second server when the first is down, and stops waiting for the first", async () => {
    isDown.photon = true;
    for (const n of [1, 2, 3, 4]) known[`Muzeum ${n}00`] = [spot(`Muzeum ${n}00`, 38.7, -9.1)];
    const result = await locate(CITY, [1, 2, 3, 4].map((n) => `Muzeum ${n}00`));
    expect(result.every((r) => r.at)).toBe(true);
    expect(askedOf("photon")).toHaveLength(2);
  });
});

describe("the limits of the map servers", () => {
  const MANY = Array.from({ length: 120 }, (_, i) => `Punkt ${100 + i}`);
  beforeEach(() => {
    for (const name of MANY) known[name] = [spot(name, 61, 9)];
  });

  it("a plan over 30 places loses none, with at most one question a second", async () => {
    const result = await locate(TOUR, MANY.slice(0, 32));
    expect(result.every((r) => r.at)).toBe(true);
    const times = askedOf("nominatim").map((a) => a.at);
    expect(Math.min(...times.slice(1).map((t, i) => t - times[i]))).toBeGreaterThanOrEqual(1000);
  });

  it("what does not fit in the time says so, and the next try finds it", async () => {
    const first = await locate(TOUR, MANY.slice(0, 45));
    const left = MANY.slice(0, 45).filter((_, i) => first[i].at === null);
    expect(left.length).toBeGreaterThan(0);
    expect(first.every((r) => r.at !== null || r.why === "notChecked")).toBe(true);
    vi.setSystemTime(Date.now() + 10 * 60_000);
    expect((await locate(TOUR, left)).every((r) => r.at)).toBe(true);
  });

  it("one account has a limit", async () => {
    await locate(TOUR, MANY.slice(0, 30));
    // The same plan sent again
    await locate(TOUR, MANY.slice(0, 30));
    expect((await locate(TOUR, MANY.slice(30, 55))).filter((r) => r.at === null)).toHaveLength(5);
  });

  it("a server that refuses is not asked again for ten minutes", async () => {
    await locate(TOUR, ["Punkt 100"]);
    refuses = true;
    const before = asked.length;
    expect(new Set((await locate(TOUR, MANY.slice(1, 10))).map((r) => r.at === null && r.why))).toEqual(new Set(["noAnswer"]));
    expect(asked.length - before).toBe(1);
    refuses = false;
    vi.setSystemTime(Date.now() + 10 * 60_000);
    expect((await locate(TOUR, ["Punkt 101"]))[0].at).not.toBeNull();
  });

  it("servers that do not answer end the search soon, for every place", async () => {
    isDown.nominatim = isDown.photon = true;
    const start = Date.now();
    expect(new Set((await locate(CITY, MANY.slice(0, 25))).map((r) => r.at === null && r.why))).toEqual(new Set(["noAnswer"]));
    expect(await locate(TOUR, ["North Cape"])).toEqual([{ at: null, why: "noAnswer" }]);
    expect(Date.now() - start).toBeLessThan(25_000);
  });
});
