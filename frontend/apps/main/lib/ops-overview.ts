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
export type OpsOverview = { checkedAt: string | null; metrics: OpsMetric[]; alerts: OpsAlert[]; drills: OpsDrill[] };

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
  return { checkedAt: text(data.checked_at, 40) || null, metrics, alerts, drills };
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
