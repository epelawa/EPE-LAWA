-- EPE LAWA — remove the human check (Cloudflare Turnstile and the built-in
-- proof-of-work challenge). Forward-only. Follows
-- 20261208100000_auth_email_queue_tracking.sql.
--
-- The owner asked for Turnstile and every human-check widget to be removed
-- from all public, member and staff forms. Sign-in stays protected by the
-- per-network budget (form_rate_buckets) and the per-account lock
-- (auth_signin_throttle); public forms keep their honeypots and rate limits.
-- Nothing calls public.human_check_spend any more, so it and its table go.
--
-- Apply only after the application release that stops calling it is live.

drop function if exists public.human_check_spend(text, timestamptz);
drop table if exists public.human_check_spent;
