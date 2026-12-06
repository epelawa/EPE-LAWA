/**
 * Orders the models for a job by how they behaved in the last few hours
 * (from `ai_model_calls`), so a person waiting for an answer is not made to sit
 * through models that keep timing out, sending empty replies or answering
 * "too many requests". Nothing is dropped: models that keep failing are moved to
 * the end of the list and are still tried if time allows.
 */

export type RecentCall = {
  model: string;
  ok: boolean;
  latency_ms: number | null;
  http_status: number | null;
  created_at: string;
};

/** How far back the ranking looks. */
export const RANKING_WINDOW_MS = 3 * 3_600_000;
/** A model that said "too many requests" this recently waits at the back. */
const RATE_LIMIT_COOLDOWN_MS = 10 * 60_000;
/** Score for a model with no recent calls: behind proven fast models, ahead of failing ones. */
const UNKNOWN_SCORE = 18;

type Stats = { ok: number; fail: number; okLatency: number; lastRateLimit: number };

export function rankByRecentCalls(plan: readonly string[], calls: readonly RecentCall[], now = Date.now()): string[] {
  const stats = new Map<string, Stats>();
  for (const call of calls) {
    const at = Date.parse(call.created_at);
    if (!Number.isFinite(at) || now - at > RANKING_WINDOW_MS) continue;
    const entry = stats.get(call.model) ?? { ok: 0, fail: 0, okLatency: 0, lastRateLimit: 0 };
    if (call.ok) {
      entry.ok += 1;
      entry.okLatency += Math.max(0, call.latency_ms ?? 0);
    } else {
      entry.fail += 1;
      if (call.http_status === 429) entry.lastRateLimit = Math.max(entry.lastRateLimit, at);
    }
    stats.set(call.model, entry);
  }
  const score = (model: string): number => {
    const entry = stats.get(model);
    if (!entry) return UNKNOWN_SCORE;
    const resting = now - entry.lastRateLimit < RATE_LIMIT_COOLDOWN_MS;
    if ((entry.ok === 0 && entry.fail >= 3) || resting) return 1000 + entry.fail;
    // Expected seconds per good answer: average good-answer time ÷ success rate (smoothed).
    const average = entry.ok ? entry.okLatency / entry.ok / 1000 : 20;
    const rate = (entry.ok + 1) / (entry.ok + entry.fail + 2);
    return average / rate;
  };
  const scored = plan.map((model, index) => ({ model, index, score: score(model) }));
  scored.sort((a, b) => a.score - b.score || a.index - b.index);
  return scored.map((entry) => entry.model);
}
