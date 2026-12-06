/**
 * The Backups desk's "Health & restore tests" data (staff_ops_overview()),
 * checked field by field so a surprise from the database never breaks the page.
 */
export type OpsLevel = "ok" | "warning" | "critical" | "unknown";
export type OpsMetric = { metric: string; label: string; unit: string; value: number | null; warn: number; critical: number; level: OpsLevel; advice: string };
export type OpsAlert = { id: number; metric: string; level: "warning" | "critical"; message: string; created_at: string };
export type OpsDrill = {
  id: number; backup_key: string; ok: boolean; tables: number; restored_rows: number;
  mismatches: { table: string; expected: number; restored: number }[]; seconds: number | null; detail: string | null; run_url: string | null; created_at: string;
};
export type SelfHealItem = { kind: string; text: string };
export type SelfHeal = { ranAt: string; source: string; repaired: SelfHealItem[]; problems: SelfHealItem[]; repairsWeek: number };
export type OpsOverview = { checkedAt: string | null; metrics: OpsMetric[]; alerts: OpsAlert[]; drills: OpsDrill[]; selfHeal: SelfHeal | null };

const LEVELS: OpsLevel[] = ["ok", "warning", "critical", "unknown"];
const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const text = (value: unknown, max = 2000): string => (typeof value === "string" ? value.slice(0, max) : "");
const num = (value: unknown): number | null => {
  const parsed = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
  return Number.isFinite(parsed) ? parsed : null;
};
const safeRunUrl = (value: unknown): string | null => {
  const url = text(value, 300);
  return /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/actions\/runs\/\d+$/.test(url) ? url : null;
};

export function readOpsOverview(raw: unknown): OpsOverview {
  const data = record(raw);
  const metrics = list(data.metrics).map(record).filter((m) => text(m.metric)).map((m): OpsMetric => ({
    metric: text(m.metric, 40),
    label: text(m.label, 80) || text(m.metric, 40),
    unit: text(m.unit, 20),
    value: num(m.value),
    warn: num(m.warn) ?? 0,
    critical: num(m.critical) ?? 0,
    level: LEVELS.includes(m.level as OpsLevel) ? (m.level as OpsLevel) : "unknown",
    advice: text(m.advice, 300),
  }));
  const alerts = list(data.alerts).map(record).filter((a) => text(a.message)).map((a): OpsAlert => ({
    id: num(a.id) ?? 0,
    metric: text(a.metric, 40),
    level: a.level === "critical" ? "critical" : "warning",
    message: text(a.message, 1000),
    created_at: text(a.created_at, 40),
  }));
  const drills = list(data.drills).map(record).filter((d) => text(d.backup_key)).map((d): OpsDrill => ({
    id: num(d.id) ?? 0,
    backup_key: text(d.backup_key, 300),
    ok: d.ok === true,
    tables: num(d.tables) ?? 0,
    restored_rows: num(d.restored_rows) ?? 0,
    mismatches: list(d.mismatches).map(record).map((m) => ({ table: text(m.table, 200), expected: num(m.expected) ?? 0, restored: num(m.restored) ?? -1 })).slice(0, 20),
    seconds: num(d.seconds),
    detail: text(d.detail) || null,
    run_url: safeRunUrl(d.run_url),
    created_at: text(d.created_at, 40),
  }));
  return { checkedAt: text(data.checked_at, 40) || null, metrics, alerts, drills, selfHeal: readSelfHeal(data.self_heal) };
}

const SELF_HEAL_TEXT: Record<string, string> = {
  grant: "Re-opened a table the staff screens read",
  owner_reactivated: "Re-activated an owner account",
  staff_profile_created: "Created a member profile for a staff account",
  member_profile_created: "Created missing member profiles (needed to comment and vote)",
  storage_jobs_closed: "Closed stuck storage jobs",
  ai_runs_closed: "Closed stuck AI runs",
  scheduled_pushes_requeued: "Requeued scheduled notifications",
  cron_reenabled: "Switched a scheduled job back on",
  capabilities_added: "Added missing permissions to the roles list",
  policy_without_grant: "A table has rules but staff cannot read it",
  grant_table_missing: "A table the apps expect no longer exists",
  staff_profile_failed: "Could not create a staff member profile",
  member_profile_failed: "Could not create a member profile",
  member_push_stuck: "Member notifications stuck for over a day",
  auth_email_stuck: "Sign-in emails stuck for over a day",
  cron_missing: "A scheduled job is missing",
  cron_failing: "A scheduled job keeps failing",
};

/** One line per self-check finding: "Closed stuck AI runs (2)", "A scheduled job keeps failing: epe-…". */
export function selfHealItemText(raw: Record<string, unknown>): string {
  const kind = text(raw.kind, 60);
  const base = SELF_HEAL_TEXT[kind] ?? (kind.replace(/_/g, " ") || "Unknown finding");
  const subject = text(raw.table, 80) || text(raw.job, 80);
  const count = num(raw.count) ?? num(raw.failures_day);
  return `${base}${subject ? `: ${subject}` : ""}${count !== null ? ` (${count})` : ""}`;
}

export function readSelfHeal(raw: unknown): SelfHeal | null {
  const data = record(raw);
  const ranAt = text(data.ran_at, 40);
  if (!ranAt) return null;
  const items = (value: unknown) => list(value).map(record).slice(0, 30).map((item) => ({ kind: text(item.kind, 60), text: selfHealItemText(item) }));
  return { ranAt, source: text(data.source, 20), repaired: items(data.repaired), problems: items(data.problems), repairsWeek: num(data.repairs_week) ?? 0 };
}

/** Headline for the self-check panel. */
export function selfHealSummary(selfHeal: SelfHeal | null): { tone: "success" | "warning" | "danger"; text: string } {
  if (!selfHeal) return { tone: "warning", text: "The self-check has not run yet. It runs every 30 minutes." };
  if (selfHeal.problems.length) return { tone: "danger", text: `${selfHeal.problems.length} thing(s) need a person. Everything else was checked and is fine.` };
  const week = selfHeal.repairsWeek;
  return { tone: "success", text: week ? `All good. ${week} fix(es) applied automatically in the last 7 days.` : "All good. Nothing has needed fixing in the last 7 days." };
}

/** "33.2 MB", "16.7 %", "4 alerts". */
export function metricValueText(metric: Pick<OpsMetric, "value" | "unit">): string {
  if (metric.value === null) return "Unknown";
  const value = Number.isInteger(metric.value) ? String(metric.value) : metric.value.toFixed(1);
  return metric.unit === "%" ? `${value}%` : `${value} ${metric.unit}`;
}

/** The newest test, and whether the backups are currently proven restorable. */
export function restoreTestSummary(drills: OpsDrill[]): { tone: "success" | "warning" | "danger"; text: string } {
  const latest = drills[0];
  if (!latest) return { tone: "warning", text: "No restore test has run yet. Run one to prove the backups can be restored." };
  if (!latest.ok) return { tone: "danger", text: `The last restore test failed. ${latest.detail ?? ""}`.trim() };
  return { tone: "success", text: `The last restore test passed: ${latest.tables} tables, ${latest.restored_rows.toLocaleString("en-NG")} rows restored exactly.` };
}
