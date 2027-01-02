/** Native-independent, at-most-once automatic dispatch. This is not a server
 * idempotency protocol: an attempted change with no confirmed answer requires
 * human reconciliation, never an automatic replay. */
export const QUEUE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const QUEUE_MAX_ITEMS = 200;
export const QUEUE_MAX_ARG_BYTES = 32 * 1024;
export const QUEUEABLE_RPCS = new Set([
  "staff_chat_report_resolve", "comment_staff_delete", "staff_decide_appeal",
  "staff_decide_business_claim", "business_review_moderate", "business_review_decide",
  "staff_resolve_correction", "map_correction_decide", "staff_support_update", "admin_member_message",
]);
export const QUEUEABLE_ACTIONS = new Set(["support.reply"]);
export type QueueInput = { kind: "rpc" | "action"; name: string; args: Record<string, unknown> };
export type QueuedItem = QueueInput & {
  id: string; at: number; owner: string; state: "queued" | "uncertain";
};
export type QueueDocument = { version: 3; items: QueuedItem[] };
export type QueueOutcome = "sent" | "network" | "not-dispatched" | { refused: string };
export type QueueDependencies = {
  read: () => Promise<unknown>;
  write: (document: QueueDocument) => Promise<void>;
  owner: () => Promise<string | null>;
  send: (item: QueuedItem) => Promise<QueueOutcome>;
  online: () => boolean;
  changed: (items: QueuedItem[], loaded: boolean, flushing: boolean, lastConfirmedAt: number | null) => void;
  notice: (message: string) => void;
  now?: () => number;
  id?: () => string;
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value) && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}
function jsonValue(value: unknown, depth = 0): boolean {
  if (depth > 12) return false;
  if (value === null || typeof value === "boolean" || typeof value === "string") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.every((entry) => jsonValue(entry, depth + 1));
  return record(value) && Object.entries(value).every(([key, entry]) => !["__proto__", "constructor", "prototype"].includes(key) && jsonValue(entry, depth + 1));
}
export function validQueueInput(value: unknown): value is QueueInput {
  if (!record(value) || typeof value.name !== "string" || !record(value.args) || !jsonValue(value.args)) return false;
  if (!(value.kind === "rpc" ? QUEUEABLE_RPCS : value.kind === "action" ? QUEUEABLE_ACTIONS : new Set()).has(value.name)) return false;
  // Conservative UTF-16 budget bounds UTF-8 too, without requiring native globals.
  return JSON.stringify(value.args).length * 3 <= QUEUE_MAX_ARG_BYTES;
}
export function cleanQueue(value: unknown, now = Date.now()): QueuedItem[] {
  if (!Array.isArray(value) || value.length > QUEUE_MAX_ITEMS) throw new Error("Offline queue has an invalid size. No changes were sent.");
  const ids = new Set<string>();
  return value.filter((entry): entry is QueuedItem => {
    if (!record(entry) || !validQueueInput({ ...entry }) || typeof entry.id !== "string" || !/^[a-zA-Z0-9-]{1,100}$/.test(entry.id) || ids.has(entry.id)) return false;
    if (typeof entry.owner !== "string" || !UUID.test(entry.owner) || typeof entry.at !== "number" || !Number.isFinite(entry.at) || entry.at <= 0 || entry.at > now + 60_000) return false;
    if (entry.state !== "queued" && entry.state !== "uncertain") return false;
    ids.add(entry.id);
    // Uncertain writes never expire silently: the owner must reconcile them.
    return entry.state === "uncertain" || now - entry.at <= QUEUE_MAX_AGE_MS;
  });
}
export function sendableFor(items: QueuedItem[], userId: string | null, now = Date.now()): QueuedItem[] {
  if (!userId) return [];
  return items.filter((item) => item.owner === userId && item.state === "queued" && now - item.at <= QUEUE_MAX_AGE_MS);
}
export function uncertainFor(items: QueuedItem[], userId: string | null): QueuedItem[] {
  return userId ? items.filter((item) => item.owner === userId && item.state === "uncertain") : [];
}

/** Safe owner-only reconciliation destinations. Never turn a stored arbitrary URL
 * or message body into navigation/copy. Other sections retain their existing filters. */
export function queueReviewTarget(item: QueuedItem): { path: string; reference: string | null } {
  const fields: Record<string, [string, string]> = {
    "support.reply": ["/admin/support", "id"], staff_support_update: ["/admin/support", "p_id"],
    staff_chat_report_resolve: ["/admin/moderation", "p_report"], comment_staff_delete: ["/admin/moderation", "p_comment_id"],
    staff_decide_appeal: ["/admin/appeals", "p_appeal_id"], staff_decide_business_claim: ["/admin/businesses", "p_claim_id"],
    business_review_moderate: ["/admin/businesses", "p_review_id"], business_review_decide: ["/admin/businesses", "p_business_id"],
    staff_resolve_correction: ["/admin/reports", "p_report_id"], map_correction_decide: ["/admin/reports", "p_submission_id"],
    admin_member_message: ["/admin/members", "p_user_id"],
  };
  const [section, key] = fields[item.name] ?? ["/admin", ""];
  const value = item.args[key];
  const reference = typeof value === "string" && UUID.test(value) ? value : null;
  return { path: section === "/admin/support" && reference ? `${section}/${reference}` : section, reference };
}

export class AdminOfflineQueue {
  private items: QueuedItem[] = [];
  private loaded = false;
  private flushing = false;
  private lastConfirmedAt: number | null = null;
  private loading: Promise<void> | null = null;
  private mutations: Promise<void> = Promise.resolve();
  private sequence = 0;
  constructor(private readonly deps: QueueDependencies) {}
  private now() { return (this.deps.now ?? Date.now)(); }
  private publish() { this.deps.changed(this.items, this.loaded, this.flushing, this.lastConfirmedAt); }
  private serial<T>(work: () => Promise<T>): Promise<T> {
    const result = this.mutations.then(work);
    this.mutations = result.then(() => {}, () => {});
    return result;
  }
  private async commit(items: QueuedItem[], confirmedAt?: number) {
    await this.deps.write({ version: 3, items });
    this.items = items;
    if (confirmedAt !== undefined) this.lastConfirmedAt = confirmedAt;
    this.publish();
  }
  load(): Promise<void> {
    if (this.loaded) return Promise.resolve();
    if (this.loading) return this.loading;
    this.loading = this.serial(async () => {
      const value = await this.deps.read();
      if (value !== null && (!record(value) || value.version !== 3 || !Array.isArray(value.items))) throw new Error("Offline changes could not be read. Nothing was sent or overwritten.");
      const raw = value === null ? [] : (value as QueueDocument).items;
      const items = cleanQueue(raw, this.now());
      // Persist migration/validation before publishing any sendable entries.
      await this.commit(items);
      this.loaded = true;
      this.publish();
      if (items.length !== raw.length) this.deps.notice("Some saved changes were invalid or expired and were not sent. Check the affected records before making them again.");
    }).finally(() => { this.loading = null; });
    return this.loading;
  }
  async add(input: QueueInput): Promise<boolean> {
    if (!validQueueInput(input)) return false;
    // Take a JSON snapshot before waiting for storage/session operations.
    const copy: QueueInput = { kind: input.kind, name: input.name, args: JSON.parse(JSON.stringify(input.args)) as Record<string, unknown> };
    await this.load();
    return this.serial(async () => {
      const owner = await this.deps.owner();
      if (!owner || !UUID.test(owner)) return false;
      if (this.items.length >= QUEUE_MAX_ITEMS) {
        this.deps.notice("The offline queue is full. Review pending changes first; no earlier change was removed.");
        return false;
      }
      const id = this.deps.id?.() ?? `${this.now()}-${++this.sequence}-${Math.random().toString(36).slice(2, 10)}`;
      if (this.items.some((item) => item.id === id)) return false;
      const next: QueuedItem = { ...copy, owner, id, at: this.now(), state: "queued" };
      await this.commit([...this.items, next]);
      return true;
    });
  }
  /** Acknowledgement removes only local uncertainty, never changes the server. */
  async acknowledge(id: string): Promise<boolean> {
    await this.load();
    return this.serial(async () => {
      const owner = await this.deps.owner();
      const item = this.items.find((entry) => entry.id === id && entry.owner === owner && entry.state === "uncertain");
      if (!item) return false;
      await this.commit(this.items.filter((entry) => entry !== item));
      return true;
    });
  }
  async flush(): Promise<void> {
    await this.load();
    if (this.flushing || !this.deps.online()) return;
    this.flushing = true;
    this.publish();
    try {
      // Bounded launch batch; repeated connectivity events cannot start a second sender.
      for (let index = 0; index < QUEUE_MAX_ITEMS && this.deps.online(); index++) {
        const item = await this.serial(async () => {
          const owner = await this.deps.owner();
          const expired = this.items.filter((entry) => entry.owner === owner && entry.state === "queued" && this.now() - entry.at > QUEUE_MAX_AGE_MS);
          if (expired.length) {
            const expiredIds = new Set(expired.map((entry) => entry.id));
            await this.commit(this.items.filter((entry) => !expiredIds.has(entry.id)));
            this.deps.notice("Some offline decisions expired after a day and were not sent. Refresh their records before deciding again.");
          }
          const next = sendableFor(this.items, owner, this.now())[0];
          if (!next) return null;
          const attempted: QueuedItem = { ...next, state: "uncertain" };
          // Write-ahead barrier: on crash/timeout/restart, never automatically resend.
          await this.commit(this.items.map((entry) => entry.id === next.id ? attempted : entry));
          return attempted;
        });
        if (!item) break;
        let result: QueueOutcome;
        try { result = await this.deps.send(item); } catch { result = "network"; }
        if (result === "network") {
          this.deps.notice("A saved change has no confirmed answer. Check its record before trying again; it will not be resent automatically.");
          break;
        }
        await this.serial(async () => {
          if (result === "not-dispatched") {
            await this.commit(this.items.map((entry) => entry.id === item.id ? { ...entry, state: "queued" } : entry));
          } else {
            const confirmedAt = result === "sent" ? this.now() : undefined;
            await this.commit(this.items.filter((entry) => entry.id !== item.id), confirmedAt);
            this.deps.notice(result === "sent" ? "An offline change was confirmed saved." : "An offline change was refused. Refresh its record before deciding again.");
          }
        });
        if (result === "not-dispatched") break;
      }
    } finally {
      this.flushing = false;
      this.publish();
    }
  }
}
