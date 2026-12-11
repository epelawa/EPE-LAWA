"use client";

import { useSyncExternalStore } from "react";
import { LAGOS_TIME_ZONE } from "../../../lib/clock12";
import styles from "./profile.module.css";

const subscribe = () => () => undefined;
const todayInEpe = () => new Intl.DateTimeFormat("en-GB", { weekday: "long", timeZone: LAGOS_TIME_ZONE }).format(new Date()).toLowerCase();

/** The weekly hours (worked out on the server), with today's row marked on Epe time in the browser: the page itself is cached. */
export default function HoursTable({ rows }: { rows: Array<{ day: string; label: string; text: string; closed: boolean }> }) {
  const today = useSyncExternalStore(subscribe, todayInEpe, () => "");
  return <dl className={styles.hours}>{rows.map((row) => <div key={row.day} data-today={row.day === today ? "true" : undefined} data-closed={row.closed ? "true" : undefined}>
    <dt>{row.label}{row.day === today ? <span className={styles.todayTag}>Today</span> : null}</dt>
    <dd>{row.text}</dd>
  </div>)}</dl>;
}
