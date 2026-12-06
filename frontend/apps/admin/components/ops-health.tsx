"use client";

import { useActionState } from "react";
import { Alert, SubmitButton } from "@epelawa/ui";
import { requestRestoreTest, type ActionState } from "../app/(protected)/backups/actions";
import { metricValueText, restoreTestSummary, selfHealSummary, type OpsOverview } from "../../main/lib/ops-overview";
import styles from "../app/(protected)/backups/backups.module.css";

const IDLE: ActionState = { status: "idle", message: "" };
const LEVEL_TEXT = { ok: "OK", warning: "Warning", critical: "Critical", unknown: "Unknown" } as const;

function when(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? "" : date.toLocaleString("en-NG", { timeZone: "Africa/Lagos", dateStyle: "medium", timeStyle: "short" });
}

/**
 * Health & restore tests: the numbers the hourly usage check watches (admins
 * get a notification when one crosses a level), recent alerts, and the weekly
 * restore test that proves the newest backup actually restores.
 */
export default function OpsHealth({ overview, canTest, dispatchConfigured }: { overview: OpsOverview | null; canTest: boolean; dispatchConfigured: boolean }) {
  const [state, action] = useActionState(requestRestoreTest, IDLE);
  if (!overview) {
    return (
      <section className={styles.panel} aria-labelledby="health-heading">
        <h2 id="health-heading">Health &amp; restore tests</h2>
        <Alert variant="error">The health numbers could not be read right now.</Alert>
      </section>
    );
  }
  const summary = restoreTestSummary(overview.drills);
  const heal = selfHealSummary(overview.selfHeal);
  return (
    <section className={styles.panel} aria-labelledby="health-heading">
      <div className={styles.panelHead}>
        <div>
          <h2 id="health-heading">Health &amp; restore tests</h2>
        </div>
        {canTest && dispatchConfigured ? (
          <form action={action}>
            <SubmitButton variant="secondary" pendingLabel="Starting…" disabled={state.status === "success"}>Run restore test</SubmitButton>
          </form>
        ) : null}
      </div>
      <p className={styles.muted}>
        Checked every hour. When a number crosses its warning or critical level, every full admin gets a notification (once a day per level).
        Every Sunday the newest backup is restored into a throwaway database (never the live one) and every table is compared with the backup.
      </p>
      <Alert variant={summary.tone === "success" ? "success" : summary.tone === "danger" ? "error" : "warning"}>{summary.text}</Alert>
      {state.status !== "idle" ? <Alert variant={state.status === "success" ? "success" : "error"}>{state.message}</Alert> : null}

      <ul className={styles.metrics}>
        {overview.metrics.map((metric) => (
          <li key={metric.metric} className={styles.metric} data-level={metric.level}>
            <span className={styles.metricLabel}>{metric.label}</span>
            <strong className={styles.metricValue}>{metricValueText(metric)}</strong>
            <span className={styles.itemMeta}>{LEVEL_TEXT[metric.level]} · warns at {metric.warn}, critical at {metric.critical}</span>
          </li>
        ))}
      </ul>

      <h3 className={styles.subhead}>Self-check</h3>
      <p className={styles.muted}>
        Every 30 minutes the database checks itself: the tables staff screens read, the owner accounts, stuck jobs and the scheduled jobs.
        It fixes what it safely can and lists the rest here.{overview.selfHeal ? ` Last run ${when(overview.selfHeal.ranAt)}.` : ""}
      </p>
      <Alert variant={heal.tone === "success" ? "success" : heal.tone === "danger" ? "error" : "warning"}>{heal.text}</Alert>
      {overview.selfHeal && (overview.selfHeal.problems.length || overview.selfHeal.repaired.length) ? (
        <ul className={styles.list}>
          {overview.selfHeal.problems.map((item, index) => (
            <li key={`p${index}`} className={styles.item} data-level="critical">
              <div className={styles.itemMain}><span className={styles.itemName}>Needs a person</span><span className={styles.itemMeta}>{item.text}</span></div>
            </li>
          ))}
          {overview.selfHeal.repaired.map((item, index) => (
            <li key={`r${index}`} className={styles.item}>
              <div className={styles.itemMain}><span className={styles.itemName}>Fixed automatically</span><span className={styles.itemMeta}>{item.text}</span></div>
            </li>
          ))}
        </ul>
      ) : null}

      {overview.drills.length ? (
        <>
          <h3 className={styles.subhead}>Restore tests</h3>
          <ul className={styles.list}>
            {overview.drills.map((drill) => (
              <li key={drill.id} className={styles.item}>
                <div className={styles.itemMain}>
                  <span className={styles.itemName}>{drill.ok ? "Passed" : "Failed"} · {when(drill.created_at)}</span>
                  <span className={styles.itemMeta}>{drill.detail}</span>
                  {drill.mismatches.length ? (
                    <span className={styles.itemMeta}>
                      {drill.mismatches.slice(0, 5).map((m) => `${m.table}: ${m.restored < 0 ? "missing" : `${m.restored} of ${m.expected}`}`).join("; ")}
                    </span>
                  ) : null}
                  <code className={styles.key}>{drill.backup_key}</code>
                </div>
                {drill.run_url ? <a className={styles.cancelButton} href={drill.run_url} target="_blank" rel="noreferrer">Run log</a> : null}
              </li>
            ))}
          </ul>
        </>
      ) : null}

      {overview.alerts.length ? (
        <>
          <h3 className={styles.subhead}>Recent alerts</h3>
          <ul className={styles.list}>
            {overview.alerts.map((alert) => (
              <li key={alert.id} className={styles.item} data-level={alert.level}>
                <div className={styles.itemMain}>
                  <span className={styles.itemName}>{alert.level === "critical" ? "Critical" : "Warning"} · {when(alert.created_at)}</span>
                  <span className={styles.itemMeta}>{alert.message}</span>
                </div>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}
