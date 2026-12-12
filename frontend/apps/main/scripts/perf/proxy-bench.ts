/// <reference types="node" />
/**
 * Local CPU cost of one proxy run (proxy.ts) for typical paths, in-process, maintenance
 * gate in its cached state. This is the work saved per request for paths the matcher skips;
 * on Vercel each skipped request also saves a function invocation (the proxy runs before
 * the CDN cache). Local CPU is not Vercel Active CPU.
 *
 *   cd frontend/apps/main && ../../../node_modules/.bin/tsx --conditions=react-server scripts/perf/proxy-bench.ts
 */
import { NextRequest } from "next/server";

process.env.MAINTENANCE_GATE_ENABLED = "false";
const { proxy } = await import("../../proxy");
const paths = ["/api/live/home", "/api/media/thumb?key=a.webp&w=320", "/", "/news", "/login"];
const N = 3000;
for (const path of paths) {
  for (let i = 0; i < 200; i++) await proxy(new NextRequest(`https://epelawa.com${path}`));
  const c0 = process.cpuUsage();
  const t0 = performance.now();
  for (let i = 0; i < N; i++) await proxy(new NextRequest(`https://epelawa.com${path}`));
  const c = process.cpuUsage(c0);
  console.log(`${path.padEnd(36)} ${((c.user + c.system) / 1000 / N).toFixed(3)} ms CPU/run  ${((performance.now() - t0) / N).toFixed(3)} ms wall/run`);
}
