// Fixture isolation, not an application cache implementation. The public suite
// changes synthetic database modes between tests; never retain a prior mode's
// ISR or fetch result. Browser/service-worker/offline caches are left untouched.
module.exports = class PublicSmokeCache {
  constructor() {
    if (process.env.EPE_PUBLIC_SMOKE !== "1" || process.env.NEXT_PUBLIC_SUPABASE_URL !== "https://localhost:54322") {
      throw new Error("Public smoke cache requires the isolated TLS fixture.");
    }
  }
  async get() { return null; }
  async set() {}
  async revalidateTag() {}
  resetRequestCache() {}
};
