/**
 * Admin mode → Backups → Health & restore tests. The same numbers as the
 * website's Backups desk (staff_ops_overview(), which checks backup.read),
 * read defensively so an unexpected value never breaks the screen.
 */
import { staffRpc } from "./api";

export type OpsLevel = "ok" | "warning" | "critical" | "unknown";
export type OpsMetric = { metric: string; label: string; unit: string; value: number | null; warn: number; critical: number; level: OpsLevel; advice: string };
export type OpsDrill = { id: number; ok: boolean; tables: number; restored_rows: number; detail: string; backup_key: string; created_at: string };
export type OpsAlert = { id: number; level: "warning" | "critical"; message: string; created_at: string };
export type SelfHeal = { ranAt: string; repaired: string[]; problems: string[]; repairsWeek: number };
export type OpsOverview = { metrics: OpsMetric[]; drills: OpsDrill[]; alerts: OpsAlert[]; selfHeal: SelfHeal | null };

// Same wording as the website's Backups desk (main/lib/ops-overview.ts).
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

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const arr = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.map(obj) : []);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};

export function selfHealText(item: Record<string, unknown>): string {
  const kind = str(item.kind);
  const base = SELF_HEAL_TEXT[kind] ?? (kind.replace(/_/g, " ") || "Unknown finding");
  const subject = str(item.table) || str(item.job);
  const count = num(item.count) ?? num(item.failures_day);
  return `${base}${subject ? `: ${subject}` : ""}${count !== null ? ` (${count})` : ""}`;
}

function readSelfHeal(raw: unknown): SelfHeal | null {
  const data = obj(raw);
  if (!str(data.ran_at)) return null;
  return {
    ranAt: str(data.ran_at),
    repaired: arr(data.repaired).slice(0, 30).map(selfHealText),
    problems: arr(data.problems).slice(0, 30).map(selfHealText),
    repairsWeek: num(data.repairs_week) ?? 0,
  };
}

export function readOps(raw: unknown): OpsOverview {
  const data = obj(raw);
  return {
    selfHeal: readSelfHeal(data.self_heal),
    metrics: arr(data.metrics).filter((m) => str(m.metric)).map((m) => ({
      metric: str(m.metric), label: str(m.label) || str(m.metric), unit: str(m.unit), value: num(m.value),
      warn: num(m.warn) ?? 0, critical: num(m.critical) ?? 0,
      level: (["ok", "warning", "critical"] as const).find((l) => l === m.level) ?? "unknown", advice: str(m.advice),
    })),
    drills: arr(data.drills).filter((d) => str(d.backup_key)).map((d) => ({
      id: num(d.id) ?? 0, ok: d.ok === true, tables: num(d.tables) ?? 0, restored_rows: num(d.restored_rows) ?? 0,
      detail: str(d.detail), backup_key: str(d.backup_key), created_at: str(d.created_at),
    })),
    alerts: arr(data.alerts).filter((a) => str(a.message)).map((a) => ({
      id: num(a.id) ?? 0, level: a.level === "critical" ? "critical" : "warning", message: str(a.message), created_at: str(a.created_at),
    })),
  };
}

export async function fetchOps(): Promise<OpsOverview> {
  return readOps(await staffRpc("staff_ops_overview"));
}

export function valueText(metric: OpsMetric): string {
  if (metric.value === null) return "Unknown";
  const value = Number.isInteger(metric.value) ? String(metric.value) : metric.value.toFixed(1);
  return metric.unit === "%" ? `${value}%` : `${value} ${metric.unit}`;
}
