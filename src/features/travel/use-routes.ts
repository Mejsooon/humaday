"use client";

// One at a time: the public route server takes one request per second. A fetched route is saved, so the next visit
// does not ask.
import { useEffect, useState } from "react";

import { loadRoute } from "./actions";
import { missingRoutes, withStayLegs, type TripData } from "./model";
import type { SavedRoute } from "./routes";

const PAUSE_MS = 1000;
// The route server does not answer: straight lines stay until the next visit
const MAX_ERRORS = 2;

// saved: the state from the server (which we ask about), shown: what is on screen, with changes on the way
export function useRoutes(saved: TripData, shown: TripData): TripData {
  const [routes, setRoutes] = useState<Record<string, SavedRoute | null>>({});
  const [errors, setErrors] = useState(0);
  const nextMissing = errors < MAX_ERRORS ? missingRoutes(saved).find((b) => !(b.key in routes)) : undefined;
  const { key, day, pointId } = nextMissing ?? {};
  const tripId = saved.trip.id;

  useEffect(() => {
    if (!key || day === undefined || pointId === undefined) return;
    let current = true;
    const t = setTimeout(async () => {
      const r = await loadRoute(tripId, day, pointId).catch(() => null);
      if (!current) return;
      setErrors((n) => (r ? 0 : n + 1));
      setRoutes((s) => ({ ...s, [key]: r, ...(r && { [r.key]: r }) }));
    }, Object.keys(routes).length ? PAUSE_MS : 0);
    return () => {
      current = false;
      clearTimeout(t);
    };
    // The length of the list changes together with the key
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, day, pointId, tripId]);

  const fetched = missingRoutes(shown).filter((b) => routes[b.key]);
  if (!fetched.length) return shown;
  const routeTo = (pointId: string | null, day: number) => routes[fetched.find((b) => b.pointId === pointId && b.day === day)?.key ?? ""];
  const withPoints = { ...shown, points: shown.points.map((p) => ({ ...p, route: routeTo(p.id, p.day) ?? p.route })) };
  return withStayLegs(withPoints, fetched.filter((b) => b.pointId === null), (l) => ({ ...l, route: routeTo(null, l.day) ?? l.route }));
}
