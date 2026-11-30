/**
 * One Turnstile action per protected surface. The widget is rendered with the
 * action and the server requires siteverify to echo the SAME action, so a token
 * solved on the newsletter box cannot be replayed against sign-in. Client-safe.
 * Cloudflare rule: 1–32 characters, letters, numbers, "_" or "-".
 */
export const TURNSTILE_ACTIONS = [
  "member_signin",
  "staff_signin",
  "newsletter",
  "support",
  "enquiry",
  "comment",
  "news_correction",
  "business_submit",
  "careers",
  "event_submit",
  "history_story",
  "history_correction",
  "tourism",
  "map_correction",
] as const;

export type TurnstileAction = (typeof TURNSTILE_ACTIONS)[number];
