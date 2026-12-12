/**
 * Local HTTP load test against a LOCAL `next start` (never production, never external services).
 * For each path and concurrency level it sends a fixed number of GET requests and reports
 * requests/s, latency p50/p95/max, error count and the server's CPU per request, read from
 * /proc for the server process tree (Linux only). Local CPU is not Vercel Active CPU.
 *
 *   node scripts/perf/http-load.mjs --base http://127.0.0.1:3100 --pid <next pid> \
 *     --paths /,/news,/api/live/home --levels 1,10,50,100 --requests 200 [--json out.json]
 */
import { readFileSync, readdirSync, writeFileSync } from "node:fs";

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const base = arg("base", "http://127.0.0.1:3100");
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(base)) throw new Error("local servers only");
const rootPid = Number(arg("pid", "0"));
const paths = arg("paths", "/").split(",");
const levels = arg("levels", "1,10,50,100").split(",").map(Number);
const perLevel = Number(arg("requests", "200"));
const TICK = 100; // USER_HZ on Linux

function treeCpuMs() {
  if (!rootPid) return 0;
  const parent = new Map();
  const ticks = new Map();
  for (const entry of readdirSync("/proc")) {
    if (!/^\d+$/.test(entry)) continue;
    try {
      const stat = readFileSync(`/proc/${entry}/stat`, "utf8");
      const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
      parent.set(Number(entry), Number(fields[1]));
      ticks.set(Number(entry), Number(fields[11]) + Number(fields[12]));
    } catch { /* process ended */ }
  }
  let total = 0;
  for (const [pid, t] of ticks) {
    let p = pid;
    while (p && p !== rootPid) p = parent.get(p) ?? 0;
    if (p === rootPid) total += t;
  }
  return (total * 1000) / TICK;
}

const pct = (v, p) => { const s = [...v].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] ?? 0; };
const results = [];
for (const path of paths) {
  // Warm the route (compile caches, ISR entry) so the first level is not a cold start.
  for (let i = 0; i < 3; i++) await fetch(base + path).then((r) => r.arrayBuffer()).catch(() => null);
  for (const concurrency of levels) {
    const total = Math.max(perLevel, concurrency);
    const latencies = [];
    let errors = 0;
    let next = 0;
    const statuses = {};
    const cpu0 = treeCpuMs();
    const t0 = performance.now();
    await Promise.all(Array.from({ length: concurrency }, async () => {
      while (next < total) {
        next++;
        const s = performance.now();
        try {
          const response = await fetch(base + path, { headers: { "user-agent": "epe-lawa-local-load-test" } });
          await response.arrayBuffer();
          statuses[response.status] = (statuses[response.status] ?? 0) + 1;
          if (response.status >= 500) errors++;
        } catch { errors++; }
        latencies.push(performance.now() - s);
      }
    }));
    const wall = performance.now() - t0;
    const cpu = treeCpuMs() - cpu0;
    results.push({ path, concurrency, requests: total, rps: +(total / (wall / 1000)).toFixed(1), p50: Math.round(pct(latencies, 50)), p95: Math.round(pct(latencies, 95)), max: Math.round(Math.max(...latencies)), errors, statuses: JSON.stringify(statuses), serverCpuMsPerRequest: rootPid ? +(cpu / total).toFixed(2) : null });
    console.log(JSON.stringify(results.at(-1)));
  }
}
const out = arg("json", "");
if (out) writeFileSync(out, JSON.stringify({ base, levels, perLevel, results }, null, 2));
