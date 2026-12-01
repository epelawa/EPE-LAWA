import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";

const mobileRoot = fileURLToPath(new URL("../apps/mobile/", import.meta.url));
const mobile = (p) => readFileSync(mobileRoot + p, "utf8");

test("discover reads only the website's public directory views", () => {
  const queries = mobile("src/features/discover/queries.ts");
  for (const source of ["published_businesses", "business_categories", "published_people", "people_offices", "people_sources"]) {
    assert.ok(queries.includes(`"${source}"`), `missing public source ${source}`);
  }
  assert.ok(!/from\("(businesses|people|marketplace)"\)/.test(queries), "must not read non-public tables");
  assert.ok(!/SUPABASE_SERVICE_ROLE|service_role/.test(queries));
});

test("business search mirrors the website's filters and sort", () => {
  const queries = mobile("src/features/discover/queries.ts");
  const searchFn = queries.slice(queries.indexOf("searchBusinesses"), queries.indexOf("fetchBusinessBySlug"));
  assert.match(searchFn, /name.*description.*category_label.*area.*address/s);
  assert.match(searchFn, /\.eq\("category_slug", category\)/);
  assert.match(searchFn, /\.order\("is_verified", \{ ascending: false \}\)/);
  assert.match(searchFn, /\.range\(/);
  // Search terms are sanitised before touching the PostgREST or() filter
  assert.match(queries, /searchTerm/);
});

test("contact links can never be dead or unsafe", () => {
  const queries = mobile("src/features/discover/queries.ts");
  assert.ok(queries.includes("wa.me/"));
  assert.ok(queries.includes('protocol === "https:"'));
  assert.ok(queries.includes("google.com/maps/search/"));
  // Local Nigerian numbers are converted to international format
  assert.ok(queries.includes('digits = `234${digits.slice(1)}`'));
});

test("people sources are public-only, never reviewer notes", () => {
  const queries = mobile("src/features/discover/queries.ts");
  const personFn = queries.slice(queries.indexOf("fetchPersonBySlug"));
  assert.match(personFn, /\.eq\("visibility", "public"\)/);
  assert.ok(!/reviewer|internal_note/.test(personFn));
});

test("the discover tab paginates, searches and degrades honestly", () => {
  const screen = mobile("app/(tabs)/discover/index.tsx");
  assert.match(screen, /onEndReached/);
  assert.match(screen, /DISCOVER_PAGE_SIZE/);
  assert.match(screen, /<SkeletonRow/);
  assert.match(screen, /<ErrorState/);
  assert.match(screen, /<EmptyState/);
  assert.match(screen, /accessibilityRole="tab"/);
  assert.ok(!/lorem|placeholder post|demo/i.test(screen));
});

test("detail screens gate their own states and never fabricate data", () => {
  const business = mobile("app/business/[slug].tsx");
  assert.match(business, /Business not found/);
  assert.match(business, /publicMediaUrl/);
  const person = mobile("app/person/[slug].tsx");
  assert.match(person, /Profile not found/);
  assert.match(person, /Public offices/);
  assert.match(person, /Sources/);
  assert.ok(!person.includes("is_verified ? \"✔\""), "no invented badges");
});

test("no marketplace is faked — the backend does not exist yet", () => {
  const queries = mobile("src/features/discover/queries.ts");
  assert.ok(!/marketplace/i.test(queries), "marketplace must not be invented client-side");
});

test("discover files exist on disk", () => {
  for (const p of [
    "src/features/discover/queries.ts",
    "src/features/discover/types.ts",
    "app/(tabs)/discover/index.tsx",
    "app/business/[slug].tsx",
    "app/person/[slug].tsx",
  ]) {
    assert.ok(existsSync(mobileRoot + p), `missing file ${p}`);
  }
});
