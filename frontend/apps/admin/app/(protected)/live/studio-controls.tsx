"use client";

import type { ButtonHTMLAttributes } from "react";
import styles from "./studio.module.css";

export type StudioIconName = "camera" | "radio" | "play" | "pause" | "stop" | "eye" | "mic" | "micOff" | "switch" | "reconnect" | "close" | "check" | "heart" | "live" | "alert";

export function StudioIcon({ name, size = 20 }: { name: StudioIconName; size?: number }) {
  return (
    <svg aria-hidden="true" focusable="false" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      {name === "camera" ? <><path d="M4 7h3l1.5-2h7L17 7h3a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z" /><circle cx="12" cy="13" r="3.5" /></> : null}
      {name === "radio" ? <><circle cx="12" cy="12" r="2.5" /><path d="M7.8 7.8a6 6 0 0 0 0 8.4M16.2 7.8a6 6 0 0 1 0 8.4M4.8 4.8a10.5 10.5 0 0 0 0 14.4M19.2 4.8a10.5 10.5 0 0 1 0 14.4" /></> : null}
      {name === "play" ? <path d="m8 5 11 7-11 7V5Z" fill="currentColor" stroke="none" /> : null}
      {name === "pause" ? <><rect x="6" y="5" width="4" height="14" rx="1" fill="currentColor" stroke="none" /><rect x="14" y="5" width="4" height="14" rx="1" fill="currentColor" stroke="none" /></> : null}
      {name === "stop" ? <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none" /> : null}
      {name === "eye" ? <><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" /><circle cx="12" cy="12" r="3" /></> : null}
      {name === "mic" ? <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3M8 21h8" /></> : null}
      {name === "micOff" ? <><path d="M9 7a3 3 0 0 1 6 0v4M9 11v1a3 3 0 0 0 4.5 2.6M5 11a7 7 0 0 0 11.7 5.2M12 18v3M8 21h8M4 4l16 16" /></> : null}
      {name === "switch" ? <><path d="M4 8h13l-3-3M20 16H7l3 3" /><path d="m17 5 3 3-3 3M7 13l-3 3 3 3" /></> : null}
      {name === "reconnect" ? <><path d="M20 7v5h-5M4 17v-5h5" /><path d="M6.1 8a7 7 0 0 1 11.8-1L20 12M4 12l2.1 5a7 7 0 0 0 11.8-1" /></> : null}
      {name === "close" ? <path d="m6 6 12 12M18 6 6 18" /> : null}
      {name === "check" ? <path d="m5 12.5 4.5 4.5L19 7" /> : null}
      {name === "heart" ? <path d="M20.8 5.8a5.2 5.2 0 0 0-7.4 0L12 7.2l-1.4-1.4a5.2 5.2 0 0 0-7.4 7.4L12 21l8.8-7.8a5.2 5.2 0 0 0 0-7.4Z" /> : null}
      {name === "live" ? <><circle cx="12" cy="12" r="3" fill="currentColor" stroke="none" /><path d="M7.8 7.8a6 6 0 0 0 0 8.4M16.2 7.8a6 6 0 0 1 0 8.4" /></> : null}
      {name === "alert" ? <><path d="m12 3 10 18H2L12 3Z" /><path d="M12 9v5M12 17.5v.1" /></> : null}
    </svg>
  );
}

export function StudioIconButton({ label, icon, className = "", ...props }: {
  label: string;
  icon: StudioIconName;
  className?: string;
} & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" className={`${styles.iconButton} ${className}`} aria-label={label} title={label} {...props}>
      <StudioIcon name={icon} />
      <span className={styles.srOnly}>{label}</span>
    </button>
  );
}
