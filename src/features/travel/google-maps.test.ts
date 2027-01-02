import { expect, it } from "vitest";

import { dayLink, legLink, placeLink } from "./google-maps";
import { tripRoutes } from "./model";
import { lisbon } from "./test-data";

const paramsOf = (url: string) => Object.fromEntries(new URL(url).searchParams);
const AT = { lat: 38.7876, lon: -9.3906 };

it("a place with an address is looked for by name, otherwise it is a pin", () => {
  expect(paramsOf(placeLink(AT, "Pałac Pena", "Estrada da Pena, Sintra"))).toEqual({ api: "1", query: "Pałac Pena, Estrada da Pena, Sintra" });
  expect(paramsOf(placeLink(AT, "Hotel Rio", "Hotel Rio, Rua Nova 1")).query).toBe("Hotel Rio, Rua Nova 1");
  expect(paramsOf(placeLink(AT, "Pałac Pena", "")).query).toBe("38.7876,-9.3906");
});

it("a leg keeps its mode, and a day goes through all its stops", () => {
  const { legs } = tripRoutes(lisbon())[1];
  const [stay, monastery, bakery] = ["38.7118,-9.13", "38.6979,-9.2068", "38.6975,-9.2032"];
  expect(paramsOf(legLink(legs[0]))).toEqual({ api: "1", origin: stay, destination: monastery, travelmode: "driving" });
  expect(paramsOf(legLink({ ...legs[0], travel: "straight" })).travelmode).toBe("transit");
  expect(paramsOf(dayLink(legs)!)).toEqual({ api: "1", origin: stay, destination: stay, waypoints: `${monastery}|${bakery}|38.7193,-9.1324`, travelmode: "driving" });
  expect(paramsOf(dayLink(legs.map((l) => ({ ...l, travel: "walk" as const })))!).travelmode).toBe("walking");
});

it("there is no link without a route or with too many stops", () => {
  const [leg] = tripRoutes(lisbon())[1].legs;
  expect([dayLink([]), dayLink(Array(11).fill(leg))]).toEqual([null, null]);
  expect(dayLink(Array(10).fill(leg))).not.toBeNull();
});
