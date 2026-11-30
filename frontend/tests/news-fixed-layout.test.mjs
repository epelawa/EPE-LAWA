import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("../apps/main/", import.meta.url);
const page = await readFile(new URL("app/news/page.tsx", root), "utf8");
const article = await readFile(
  new URL("app/news/[slug]/page.tsx", root),
  "utf8",
);
const styles = await readFile(
  new URL("app/news/news.module.css", root),
  "utf8",
);
const articleStyles = await readFile(
  new URL("app/news/[slug]/article.module.css", root),
  "utf8",
);
const listingStyles = await readFile(
  new URL("app/news/listing.module.css", root),
  "utf8",
);
const footer = await readFile(
  new URL("components/news-footer.tsx", root),
  "utf8",
);
const newsletter = await readFile(
  new URL("components/newsletter-form.tsx", root),
  "utf8",
);

test("News has one fixed composition, without a client timer or layout selector", () => {
  assert.doesNotMatch(
    page,
    /NewsLayoutFrame|news-daily-layout|data-news-layout|initialLayout/,
  );
  assert.doesNotMatch(
    page,
    /setInterval|setTimeout|useEffect|selectNewsLayout/,
  );
  assert.doesNotMatch(
    styles,
    /data-news-layout|breaking-ranked|magazine-sections|reader-focused|compact-topical/,
  );
});

test("the lead image and top headline covers eagerly load and fill their containers", () => {
  assert.match(
    page,
    /className=\{styles\.featureImage\}[^>]*loading="eager" fetchPriority="high"/,
  );
  assert.match(page, /className=\{styles\.storyImage\} src=\{image\} alt=""/);
  assert.doesNotMatch(page, /fetchPriority="auto"/);
  // Commit c45ecab moved the search landmark to a labelled GET form.
  assert.match(
    page,
    /<form action="\/news" method="get" role="search" className=\{styles\.editorialSearch\}>/,
  );
  assert.match(
    page,
    /<label className="sr-only" htmlFor="news-query">Search stories, topics and authors<\/label>/,
  );
  assert.match(
    listingStyles,
    /\.featureImage,\.storyImage \{[^}]*object-fit: cover/,
  );
});

test("article hero cover eagerly loads, never lazily, and uses full-container cover fit", () => {
  assert.match(article, /loading="eager" fetchPriority="high"/);
  assert.match(article, /className=\{a\.coverImage\}[^>]*loading="eager" fetchPriority="high"/);
  assert.doesNotMatch(article, /articleHeroImage[^\n]*loading="lazy"/);
  assert.match(articleStyles, /\.coverImage \{[^}]*object-fit: cover/);
  assert.match(articleStyles, /\.relatedImage \{[^}]*object-fit: cover/);
});

test("editorial text scales with user settings and headlines wrap cleanly", () => {
  assert.doesNotMatch(styles, /font-size:[^;}]*px/);
  assert.match(styles, /font-size:clamp\(2rem, 1rem \+ 2\.5vw, 2\.875rem\)/);
  assert.match(styles, /text-wrap:balance/);
  assert.doesNotMatch(styles, /font-size:[^;}]*clamp\([^)]*vw[^)]*px/);
});

test("footer has one link list (no categories, no topic list) and newsletter signup fails closed", () => {
  assert.doesNotMatch(footer, /from\("categories"\)/);
  assert.match(footer, /FOOTER_LINKS/);
  assert.doesNotMatch(footer, /EPE_LINKS|footer\.browseTopics/);
  assert.match(newsletter, /type="email"/);
  assert.match(newsletter, /disabled/);
  assert.match(newsletter, /temporarily unavailable/);
});
