"use client";

import { useEffect, useState } from "react";
import styles from "./events.module.css";

/**
 * Category chips for the events list. Filtering happens in the browser (the page itself is cached for
 * everyone): the chosen key goes on the list as data-filter and CSS hides the other cards. Without
 * JavaScript every event stays visible.
 */
export default function EventFilter({ options, targetId }: { options: Array<{ key: string; label: string; count: number }>; targetId: string }) {
  const [active, setActive] = useState("");
  useEffect(() => {
    const target = document.getElementById(targetId);
    if (!target) return;
    if (active) target.setAttribute("data-filter", active); else target.removeAttribute("data-filter");
  }, [active, targetId]);
  if (options.length < 2) return null;
  const total = options.reduce((sum, option) => sum + option.count, 0);
  return <div className={styles.filter} role="group" aria-label="Show events by type">
    <button type="button" aria-pressed={!active} onClick={() => setActive("")}>All <span aria-hidden="true">{total}</span></button>
    {options.map((option) => <button key={option.key} type="button" aria-pressed={active === option.key} onClick={() => setActive(active === option.key ? "" : option.key)}>{option.label} <span aria-hidden="true">{option.count}</span><span className="sr-only">, {option.count === 1 ? "1 event" : `${option.count} events`}</span></button>)}
  </div>;
}
