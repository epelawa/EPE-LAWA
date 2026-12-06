import type { FanoutResult } from "./push-fanout";

/** A row that keeps failing for this long is given up (the database also skips rows older than 30 min). */
export const GIVE_UP_AFTER_MS = 10 * 60_000;

export type PushOutcome = "sent" | "skipped" | "failed" | "retry" | "release";

/**
 * What the queue row becomes:
 * - sent: at least one device accepted it;
 * - skipped: the member has no working device (nothing to retry);
 * - retry: every device failed or a device list could not be read; the row
 *   stays claimed and is offered again when its 2-minute lease ends
 *   (member_push_tick wakes the worker), until it is 10 minutes old → failed;
 * - release: not started (time ran out) → back to pending straight away.
 */
export function pushOutcome(result: FanoutResult | null, createdAt: string, now = Date.now()): PushOutcome {
  const old = now - Date.parse(createdAt) > GIVE_UP_AFTER_MS;
  if (!result) return old ? "failed" : "retry";
  if (result.deferred && !result.sent) return "release";
  if (result.sent > 0) return "sent";
  if (result.failed > 0 || result.lookupFailed) return old ? "failed" : "retry";
  return "skipped";
}

