"use client";

import { useEffect, useState, type ReactNode } from "react";
import SponsorCarousel, { type SponsorCard } from "./sponsor-carousel";
import { logoDisplayUrl } from "../lib/media";

type Row = { slug: string | null; name: string | null; category_label: string | null; area: string | null; logo_key: string | null; description: string | null };

/**
 * Ads added, paused or removed on the Ads desk show or disappear at once: the
 * database sends a public "changed" nudge on the public-ads topic and this
 * re-reads the same public view the server rendered (no page reload).
 * Until something changes, the server-rendered banner is shown as is.
 */
export default function SponsorLive({
  children,
  fallback,
  compact = false,
  radio = false,
  limit = 12,
}: {
  children: ReactNode;
  fallback: ReactNode;
  compact?: boolean;
  radio?: boolean;
  limit?: number;
}) {
  const [live, setLive] = useState<SponsorCard[] | null>(null);

  useEffect(() => {
    let cleanup: (() => void) | undefined;
    let cancelled = false;
    let timer: number | undefined;
    void import("../lib/supabase.client").then(({ createClient }) => {
      if (cancelled) return;
      const client = createClient();
      const reload = async () => {
        const { data, error } = await client
          .from("business_ad_carousel")
          .select("slug,name,category_label,area,logo_key,description")
          .order("position", { ascending: true })
          .limit(limit);
        if (cancelled || error) return;
        setLive(
          ((data ?? []) as Row[])
            .filter((row): row is Row & { slug: string; name: string } => Boolean(row.slug && row.name))
            .map((row) => ({ name: row.name, slug: row.slug, category: row.category_label, area: row.area, logoUrl: logoDisplayUrl(row.logo_key), description: row.description })),
        );
      };
      const channel = client
        .channel("public-ads")
        .on("broadcast", { event: "changed" }, () => {
          // Several rows can change together (reorder); read once.
          window.clearTimeout(timer);
          timer = window.setTimeout(() => void reload(), 400);
        })
        .subscribe();
      cleanup = () => { void client.removeChannel(channel); };
    }).catch(() => undefined);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      cleanup?.();
    };
  }, [limit]);

  if (live === null) return <>{children}</>;
  if (live.length === 0) return <>{fallback}</>;
  return <SponsorCarousel key={live.map((sponsor) => sponsor.slug).join("|")} sponsors={live} compact={compact} radio={radio} />;
}
