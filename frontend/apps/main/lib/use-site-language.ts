"use client";

import { useSyncExternalStore } from "react";
import { SITE_LANG_COOKIE, isSiteLanguage, type SiteLanguage } from "./i18n-messages";

/**
 * The visitor's language, read from the `ep_lang` cookie in the browser.
 * Public pages are served from the CDN cache, so the server always renders
 * English; the choice is applied right after the page loads. The language
 * switch reloads the page, so the value never changes while a page is open.
 */
function read(): SiteLanguage {
  const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${SITE_LANG_COOKIE}=([^;]+)`));
  const value = match ? decodeURIComponent(match[1]) : "";
  return isSiteLanguage(value) ? value : "en";
}

const subscribe = () => () => undefined;

export function useSiteLanguage(): SiteLanguage {
  return useSyncExternalStore(subscribe, read, () => "en");
}
