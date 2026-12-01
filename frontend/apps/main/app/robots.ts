import type { MetadataRoute } from "next";
import { absoluteUrl, isIndexingAllowed } from "../lib/site";

/**
 * Preview deploys stay excluded; production allows public pages but never the
 * private staff workspace. The sitemap still contains only explicit public routes.
 */
export default function robots(): MetadataRoute.Robots {
  if (!isIndexingAllowed()) {
    return { rules: { userAgent: "*", disallow: "/" } };
  }
  // Crawlers (including AI scrapers) never need the staff workspace, any API
  // route, or the auth entry points; blocking them keeps scraper bursts off
  // the serverless functions.
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/admin", "/api/", "/login", "/auth", "/dashboard"] },
    sitemap: absoluteUrl("/sitemap.xml"),
  };
}
