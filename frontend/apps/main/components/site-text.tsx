"use client";

import { t } from "../lib/i18n-messages";
import { useSiteLanguage } from "../lib/use-site-language";

/** One translated interface string for server-rendered chrome (footer). */
export default function SiteText({ k }: { k: string }) {
  return <>{t(useSiteLanguage(), k)}</>;
}
