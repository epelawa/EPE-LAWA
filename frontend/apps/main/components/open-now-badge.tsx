"use client";

import { useSyncExternalStore } from "react";
import { businessOpenNow, type BusinessHours } from "../lib/business-hours";
import { StatusBadge } from "./design-system";

const subscribe = () => () => undefined;

/**
 * "Open now" / "Closed now" depends on the current Epe time, so it is worked out
 * in the browser: the page itself is cached and may have been built hours ago.
 */
export default function OpenNowBadge({ hours }: { hours: BusinessHours }) {
  const open = useSyncExternalStore(subscribe, () => businessOpenNow(hours), () => null);
  if (open === null) return null;
  return open ? <StatusBadge tone="success">Open now</StatusBadge> : <StatusBadge tone="warning">Closed now</StatusBadge>;
}
