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
export type OpsOverview = { metrics: OpsMetric[]; drills: OpsDrill[]; alerts: OpsAlert[] };

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const arr = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.map(obj) : []);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};

export function readOps(raw: unknown): OpsOverview {
  const data = obj(raw);
  return {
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
