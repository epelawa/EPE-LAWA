// Load test for the public, read-only side of EPE LAWA. See docs/scale-and-recovery.md.
//
//   k6 run -e BASE_URL=https://<preview>.vercel.app -e PROFILE=smoke scripts/load/k6-public.js
//
// Profiles: smoke (2 users, 1 min), average (50), peak (200), spike (0 to 400 in 30 s).
// Optional: SUPABASE_URL and SUPABASE_ANON_KEY (both public, as in the app) add
// the app's direct database reads; STORY_PATH picks the story page (default:
// the newest story, found from /news).
//
// It only reads. Never point it at sign-in, comments, uploads, forms or push:
// those hit real rate limits, send real email and write real rows.
import http from "k6/http";
import { check, group, sleep } from "k6";

const BASE_URL = (__ENV.BASE_URL || "").replace(/\/+$/, "");
const SUPABASE_URL = (__ENV.SUPABASE_URL || "").replace(/\/+$/, "");
const SUPABASE_ANON_KEY = __ENV.SUPABASE_ANON_KEY || "";
const PROFILE = __ENV.PROFILE || "smoke";

if (!/^https:\/\//.test(BASE_URL)) throw new Error("Set BASE_URL to the https address to test.");
// Any address on the live host (with a port, path or trailing dot) is production.
if (/^https:\/\/(www\.)?epelawa\.com\.?(:\d+)?(\/|$)/i.test(BASE_URL) && __ENV.I_MEAN_PRODUCTION !== "yes") {
  throw new Error("This is the live site. Test a preview deployment, or add -e I_MEAN_PRODUCTION=yes during a quiet hour.");
}

const PROFILES = {
  smoke: [{ duration: "1m", target: 2 }],
  average: [{ duration: "3m", target: 50 }, { duration: "10m", target: 50 }, { duration: "2m", target: 0 }],
  peak: [{ duration: "5m", target: 200 }, { duration: "5m", target: 200 }, { duration: "2m", target: 0 }],
  spike: [{ duration: "30s", target: 400 }, { duration: "2m", target: 400 }, { duration: "1m", target: 0 }],
};
if (!PROFILES[PROFILE]) throw new Error(`Unknown PROFILE ${PROFILE}; use ${Object.keys(PROFILES).join(", ")}.`);

export const options = {
  scenarios: { readers: { executor: "ramping-vus", startVUs: 0, stages: PROFILES[PROFILE], gracefulRampDown: "30s" } },
  thresholds: {
    http_req_failed: ["rate<0.01"],
    "http_req_duration{kind:page}": ["p(95)<1500"],
    "http_req_duration{kind:api}": ["p(95)<800"],
    "http_req_duration{kind:db}": ["p(95)<600"],
    checks: ["rate>0.99"],
  },
};

const PAGE_HEADERS = { "User-Agent": "epelawa-load-test/1 (k6)", Accept: "text/html" };

export function setup() {
  if (__ENV.STORY_PATH) return { story: __ENV.STORY_PATH };
  const news = http.get(`${BASE_URL}/news`, { headers: PAGE_HEADERS });
  const match = news.body && String(news.body).match(/href="(\/news\/[a-z0-9-]+)"/);
  return { story: match ? match[1] : null };
}

function page(path) {
  const response = http.get(`${BASE_URL}${path}`, { headers: PAGE_HEADERS, tags: { kind: "page", name: path.startsWith("/news/") ? "/news/[slug]" : path } });
  check(response, { [`${path} 200`]: (r) => r.status === 200 });
}

export default function (data) {
  // A typical reader: home, a story, then one of the directories.
  group("reader", () => {
    page("/");
    sleep(2 + Math.random() * 3);
    if (data.story) {
      page(data.story);
      sleep(5 + Math.random() * 10);
    }
    page(Math.random() < 0.5 ? "/business-directory" : "/events");
    sleep(2 + Math.random() * 3);
  });

  group("api", () => {
    // Searches are rate limited per network, and every k6 user shares one: 429 is expected.
    const search = http.get(`${BASE_URL}/api/search?q=epe`, { tags: { kind: "api", name: "/api/search" }, responseCallback: http.expectedStatuses(200, 429) });
    check(search, { "search 200": (r) => r.status === 200 || r.status === 429 });
    const health = http.get(`${BASE_URL}/api/health`, { tags: { kind: "api", name: "/api/health" } });
    check(health, { "health 200": (r) => r.status === 200 });
  });

  if (SUPABASE_URL && SUPABASE_ANON_KEY) {
    // The app reads the news list straight from the database.
    group("app reads", () => {
      const list = http.get(`${SUPABASE_URL}/rest/v1/published_articles?select=id,slug,title&order=published_at.desc&limit=20`, {
        headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
        tags: { kind: "db", name: "published_articles" },
      });
      check(list, { "news list 200": (r) => r.status === 200 });
    });
  }
  sleep(1 + Math.random() * 2);
}
