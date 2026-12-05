import { afterEach, expect, it, vi } from "vitest";
import sitemap from "../apps/main/app/sitemap";
import { publicDb } from "../apps/main/lib/supabase-public";

// The sitemap reads published rows through the cookie-free public client, so it can be cached.
vi.mock("../apps/main/lib/supabase-public", () => ({ publicDb: vi.fn() }));
afterEach(() => vi.unstubAllEnvs());

it("uses the most recent published story for the news index last modification", async () => {
  vi.stubEnv("ALLOW_INDEXING", "true");
  const latest = "2026-11-26T10:00:00Z";
  const query = {
    select: () => query, not: () => query, order: () => query,
    limit: async () => ({ data: [
      { slug: "latest", published_at: latest },
      { slug: "older", published_at: "2026-11-12T10:00:00Z" },
    ] }),
  };
  vi.mocked(publicDb).mockReturnValue({ from: () => query } as unknown as ReturnType<typeof publicDb>);
  const result = await sitemap();
  expect(result.find(({ url }) => new URL(url).pathname === "/news")?.lastModified).toEqual(new Date(latest));
});
