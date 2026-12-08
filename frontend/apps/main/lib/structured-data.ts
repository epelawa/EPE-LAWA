import { absoluteUrl } from "./site";

/**
 * JSON-LD builders for Google readiness. Everything here is derived from
 * records that already exist (published articles, real site identity) — never
 * invented metrics, ratings or review counts.
 */

/** Escape for safe embedding inside an inline <script> tag. */
export function jsonLdScript(data: object): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

export function websiteSchema(): object {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "EPE LAWA",
    alternateName: "The Voice of Epe Division",
    url: absoluteUrl("/"),
    inLanguage: ["en", "yo"],
    potentialAction: {
      "@type": "SearchAction",
      target: {
        "@type": "EntryPoint",
        urlTemplate: `${absoluteUrl("/")}?open=search&q={search_term_string}`,
      },
      "query-input": "required name=search_term_string",
    },
  };
}

export function organizationSchema(): object {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: "EPE LAWA",
    url: absoluteUrl("/"),
    logo: absoluteUrl("/brand-logo.png"),
  };
}

export function breadcrumbSchema(items: { name: string; path: string }[]): object {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: absoluteUrl(item.path),
    })),
  };
}

export type NewsArticleSchemaInput = {
  slug: string;
  title: string;
  summary: string | null;
  published_at: string | null;
  cover_url?: string | null;
  cover_alt: string | null;
  author_name: string;
  author_slug: string;
  section: { slug: string; label: string };
  tags: { slug: string; label: string }[] | null;
};

export function newsArticleSchema(article: NewsArticleSchemaInput): object {
  const datePublished = article.published_at ?? undefined;
  const image = article.cover_url?.startsWith("/")
    ? absoluteUrl(article.cover_url)
    : article.cover_url ?? undefined;
  return {
    "@context": "https://schema.org",
    "@type": "NewsArticle",
    headline: article.title.slice(0, 110),
    ...(article.summary ? { description: article.summary } : {}),
    ...(image ? { image: [image] } : {}),
    ...(datePublished ? { datePublished, dateModified: datePublished } : {}),
    mainEntityOfPage: { "@type": "WebPage", "@id": absoluteUrl(`/news/${encodeURIComponent(article.slug)}`) },
    author: { "@type": "Person", name: article.author_name, url: absoluteUrl(`/news/author/${article.author_slug}`) },
    publisher: {
      "@type": "Organization",
      name: "EPE LAWA",
      logo: { "@type": "ImageObject", url: absoluteUrl("/brand-logo.png") },
    },
    ...(article.section.label ? { articleSection: article.section.label } : {}),
    ...(article.tags?.length ? { keywords: article.tags.map(tag => tag.label).join(", ") } : {}),
    ...(article.section.label ? { isPartOf: { "@type": "CollectionPage", name: article.section.label, url: absoluteUrl("/news") } } : {}),
  };
}

/** TouristAttraction for a published destination: only stored, reviewed fields; no ratings or invented geo. */
export function touristAttractionSchema(place: { slug: string; name: string; description: string; location_label: string | null; media_url: string | null }): object {
  return {
    "@context": "https://schema.org",
    "@type": "TouristAttraction",
    name: place.name,
    description: place.description.replace(/\s+/g, " ").trim().slice(0, 500),
    url: absoluteUrl(`/tourism/${encodeURIComponent(place.slug)}`),
    ...(place.media_url ? { image: place.media_url } : {}),
    ...(place.location_label ? { address: { "@type": "PostalAddress", addressLocality: place.location_label, addressRegion: "Lagos State", addressCountry: "NG" } } : {}),
  };
}

/** schema.org Event for a published community event; the venue is a free-text place in Epe Division. */
export function eventSchema(event: { slug: string; title: string; description: string | null; venue: string | null; starts_at: string; ends_at: string | null; image?: string | null }): object {
  return {
    "@context": "https://schema.org",
    "@type": "Event",
    name: event.title,
    startDate: event.starts_at,
    ...(event.ends_at ? { endDate: event.ends_at } : {}),
    eventStatus: "https://schema.org/EventScheduled",
    eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
    url: absoluteUrl(`/events#event-${event.slug}`),
    ...(event.description ? { description: event.description.replace(/\s+/g, " ").trim().slice(0, 500) } : {}),
    ...(event.image ? { image: event.image } : {}),
    location: { "@type": "Place", name: event.venue || "Epe Division", address: { "@type": "PostalAddress", addressLocality: event.venue || "Epe", addressRegion: "Lagos State", addressCountry: "NG" } },
    organizer: { "@type": "Organization", name: "EPE LAWA", url: absoluteUrl("/") },
  };
}
