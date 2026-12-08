"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { appHandlesPath, appIntentUrl } from "../lib/app-links";
import styles from "./open-in-app.module.css";

const DISMISSED = "epelawa:open-in-app:dismissed";
const QUIET_DAYS = 7;

/**
 * A small "Open in app" card for people reading epelawa.com in a phone browser
 * on Android. Continue opens the same page in the EPE LAWA app. If the app is
 * not on the phone, Chrome comes straight back here and the card says so.
 * Closing it keeps it away for a week. Never shown inside the app itself, on
 * staff pages, or on pages the app cannot show.
 */
export default function OpenInAppBanner() {
  const pathname = usePathname() ?? "/";
  const [state, setState] = useState<"hidden" | "offer" | "missing">("hidden");

  useEffect(() => {
    const ua = navigator.userAgent;
    // Inside the app (its WebView, or a browser tab the app opened) there is nothing to offer.
    const fromApp = document.referrer.startsWith("android-app://com.epelawa.mobile");
    const android = /Android/i.test(ua) && !/; wv\)|EPELAWA/i.test(ua) && !fromApp;
    if (!android || !appHandlesPath(pathname)) {
      setState("hidden");
      return;
    }
    if (window.location.hash === "#no-app") {
      setState("missing");
      return;
    }
    let quietUntil = 0;
    try {
      quietUntil = Number(window.localStorage.getItem(DISMISSED) ?? "0");
    } catch {
      quietUntil = 0;
    }
    setState(Date.now() < quietUntil ? "hidden" : "offer");
    const onHash = () => { if (window.location.hash === "#no-app") setState("missing"); };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [pathname]);

  if (state === "hidden") return null;

  const close = () => {
    try {
      window.localStorage.setItem(DISMISSED, String(Date.now() + QUIET_DAYS * 86_400_000));
    } catch {
      // private mode: it simply comes back next visit
    }
    if (window.location.hash === "#no-app") history.replaceState(null, "", window.location.pathname + window.location.search);
    setState("hidden");
  };

  const open = () => {
    window.location.href = appIntentUrl(window.location.pathname, window.location.search, window.location.origin);
  };

  return (
    <aside className={styles.bar} aria-label="Open in the EPE LAWA app" data-open-in-app="">
      <img src="/brand-logo.webp" alt="" className={styles.logo} width={36} height={36} />
      <div className={styles.text}>
        <span className={styles.title}>{state === "missing" ? "The app is not on this phone yet" : "Open in the EPE LAWA app"}</span>
        <span className={styles.note}>{state === "missing" ? "You can keep reading here." : "Faster, and works with weak network."}</span>
      </div>
      {state === "offer" ? <button type="button" className={styles.go} onClick={open}>Continue</button> : null}
      <button type="button" className={styles.close} onClick={close} aria-label="Close">×</button>
    </aside>
  );
}
