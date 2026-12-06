/**
 * The app can be newer than the website it talks to: a phone gets a new build
 * before the matching website update is live. The website then answers a new
 * request with 404/405 (the route does not exist yet) or "Unknown ... action"
 * (it does not know the action yet). That is not a permission problem, so the
 * app says plainly what is going on instead of "your role does not allow this".
 */
export const SERVER_BEHIND_MESSAGE =
  "This needs the latest EPE LAWA website update, which is not live yet. It will work as soon as it is. Nothing is wrong with your account.";

const UNKNOWN_ACTION = /^unknown (admin )?action\.?$/i;

export function isServerBehind(status: number, message?: string | null): boolean {
  if (status === 404 || status === 405) return true;
  return (status === 400 || status === 200) && typeof message === "string" && UNKNOWN_ACTION.test(message.trim());
}
