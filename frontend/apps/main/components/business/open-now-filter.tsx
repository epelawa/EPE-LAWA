"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { businessOpenNow, parseBusinessHours } from "../../lib/business-hours";

const subscribe = () => () => undefined;

/** Marks a directory card open/closed on Epe time, in the browser (the page itself is cached). */
export function OpenNowMark({ hours }: { hours: unknown }) {
  const open = useSyncExternalStore(subscribe, () => businessOpenNow(parseBusinessHours(hours)), () => null);
  if (open === null) return null;
  return <span className={open ? "open-now-mark open-now-mark--open" : "open-now-mark"} data-open={open ? "true" : "false"}>{open ? "Open now" : "Closed now"}</span>;
}

/**
 * "Open now" filter for the listing on screen: a pressed toggle that hides cards which are
 * closed or have no hours. It works on the current page of results, so it needs no extra query.
 */
export default function OpenNowFilter({ targetId }: { targetId: string }) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const list = document.getElementById(targetId);
    if (!list) return;
    if (on) list.setAttribute("data-open-only", ""); else list.removeAttribute("data-open-only");
  }, [on, targetId]);
  return <button type="button" className="open-now-filter" aria-pressed={on} aria-controls={targetId} onClick={() => setOn((value) => !value)}>
    <span aria-hidden="true" className="open-now-filter__dot" />Open now only
  </button>;
}
