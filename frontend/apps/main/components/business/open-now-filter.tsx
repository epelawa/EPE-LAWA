"use client";

import { useSyncExternalStore } from "react";
import Link from "../site-link";
import { businessOpenNow, parseBusinessHours } from "../../lib/business-hours";

const subscribe = () => () => undefined;

/** Marks a directory card open/closed on Epe time, in the browser (the page itself is cached). */
export function OpenNowMark({ hours }: { hours: unknown }) {
  const open = useSyncExternalStore(subscribe, () => businessOpenNow(parseBusinessHours(hours)), () => null);
  if (open === null) return null;
  return <span className={open ? "open-now-mark open-now-mark--open" : "open-now-mark"} data-open={open ? "true" : "false"}>{open ? "Open now" : "Closed now"}</span>;
}

/**
 * "Open now only": a link that turns the server-side filter on or off. The server checks
 * the published hours of every matching listing on Epe time, so it covers all pages.
 */
export default function OpenNowFilter({ on, href }: { on: boolean; href: string }) {
  return <Link href={href} className="open-now-filter" data-on={on ? "true" : undefined} aria-current={on ? "true" : undefined} scroll={false}>
    <span aria-hidden="true" className="open-now-filter__dot" />Open now only<span className="sr-only">{on ? " (on, select to show all businesses)" : ""}</span>
  </Link>;
}
