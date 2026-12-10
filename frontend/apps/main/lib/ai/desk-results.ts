/**
 * What the AI Scheduler and AI processes actions report (their `?result=`
 * codes), in plain words. Shared by the website admin pages and the app's
 * admin screens so both say exactly the same thing.
 */
export type DeskResult = { tone: "success" | "danger" | "warning"; text: string };

export const AI_DESK_RESULTS: Record<string, DeskResult> = {
  saved: { tone: "success", text: "AI settings saved and recorded in AI processes." },
  failed: { tone: "danger", text: "The settings could not be saved. Check the values and try again." },
  denied: { tone: "danger", text: "Only the owner and Super admins can change the AI." },
  "past-time": { tone: "warning", text: "Scheduled switch-on and shutdown times must be in the future." },
  window: { tone: "warning", text: "Daily working hours need a start and an end time that differ." },
  custom: { tone: "warning", text: "A custom value is outside its limits, so nothing was saved. The allowed range is shown under each field." },
  times: { tone: "warning", text: "Add at least one news time, or switch the news schedule back to “Every …”." },
  "schedules-saved": { tone: "success", text: "Job schedules saved. Each job now runs on its own schedule while autopilot is on." },
  "schedules-invalid": { tone: "warning", text: "A job schedule is incomplete (a custom interval outside 5 minutes to 7 days, or “At set times” with no time), so nothing was saved." },
  "schedules-failed": { tone: "danger", text: "The job schedules could not be saved. Try again." },
  "models-saved": { tone: "success", text: "Model choices saved. Each job now tries its models in the order you set." },
  "models-failed": { tone: "danger", text: "The model choices could not be saved. Only free models can be chosen." },
  "models-unknown": { tone: "warning", text: "One of the chosen models is not in the providers' free lists any more, so nothing was saved. The list below is live — choose again." },
  "key-saved": { tone: "success", text: "Key checked with the provider, encrypted and saved. It is never shown again; its free models now appear below." },
  "key-saved-unverified": { tone: "warning", text: "Key encrypted and saved, but the provider could not be reached to check it. If its models do not appear below, save the key again." },
  "key-rejected": { tone: "danger", text: "The provider rejected that key, so it was not saved. Copy the key again from the provider's console." },
  "key-invalid": { tone: "warning", text: "That does not look like an API key for this provider. Nothing was saved." },
  "key-vault": { tone: "danger", text: "Keys cannot be saved yet: the server's encryption secret (AI_KEYS_SECRET) is missing in the hosting environment." },
  "key-failed": { tone: "danger", text: "The key could not be saved. Try again." },
  "key-removed": { tone: "success", text: "Key removed. The provider is no longer used unless its environment variable is set." },
  "providers-saved": { tone: "success", text: "Gateway switch saved. The AI loads and calls only the gateways that are switched on." },
  "providers-failed": { tone: "danger", text: "The gateway switch could not be saved. Try again." },
  "providers-last": { tone: "warning", text: "That is the only gateway with a key that is still switched on, so it stays on. Add another provider key first." },
};

export const AI_PROCESS_RESULTS: Record<string, DeskResult> = {
  resolved: { tone: "success", text: "Escalation marked handled." },
  sent: { tone: "success", text: "The approved AI reply was emailed (with the AI assistant notice) and the enquiry resolved." },
  "send-failed": { tone: "danger", text: "The reply could not be emailed. Check the mail settings and try again." },
  note: { tone: "warning", text: "Write a short note (3+ characters) on how it was handled." },
  failed: { tone: "danger", text: "That action could not be completed. Refresh and try again." },
  denied: { tone: "danger", text: "Only the primary administrators can act on AI escalations." },
};

/** The app's outcome for an AI desk action, from the result code the website action redirected with. */
export function aiDeskOutcome(code: string | undefined, processes = false): { ok: boolean; message: string } | null {
  if (!code) return null;
  const entry = (processes ? AI_PROCESS_RESULTS : AI_DESK_RESULTS)[code];
  return entry ? { ok: entry.tone !== "danger" && !(entry.tone === "warning" && !/saved/.test(code)), message: entry.text } : null;
}
