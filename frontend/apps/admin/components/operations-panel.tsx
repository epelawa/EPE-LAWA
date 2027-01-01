import { Panel, SubmitButton } from '@epelawa/ui';
import { adminHref } from '../lib/admin-path';
import { sentrySignal } from '../lib/operations';
import { redisConfigured } from '../../main/lib/live-snapshot-cache';
import { incidentUpdate, refreshLiveCache } from '../app/(protected)/app-problems/actions';
export type Incident = { report_id: number; state: string; note: string; observed_at: string; updated_at: string };
export async function OperationsPanel({ snapshot }: { snapshot: Record<string, unknown> | null }) {
  const sentry = snapshot ? await sentrySignal() : { source: "Sentry", state: "unavailable", summary: "Full-admin diagnostics permission and migration readiness required.", href: undefined };
  const db = snapshot?.database as Record<string, number | string | null> | undefined;
  return <Panel>
    <h2>Operations · diagnostics</h2>
    <p>Checked on request, not continuously polled. Missing data is unknown—not a healthy result.</p>
    <ul>
      <li>Database diagnostics: {snapshot ? 'connected' : 'unavailable or not permitted'}. Anonymous ticker filter: {snapshot ? snapshot.ticker_active_read === true ? 'permitted' : 'permission mismatch' : 'unknown'}.</li>
      <li>Sentry: {sentry.state} — {sentry.summary} {sentry.href ? <a href={sentry.href} rel="noreferrer" target="_blank">Open Sentry</a> : null}</li>
      <li>Redis: {redisConfigured() ? 'configured; request logs show actual hit/fallback results' : 'not configured; origin fallback'}. Public Live snapshot only, maximum 15-second cache lifetime.</li>
      <li>Vercel runtime errors/Fluid cost and Cloudflare delivery/cost: no live ingestion configured here. Review the provider dashboards; build status is not runtime health.</li>
    </ul>
    {db ? <p>Cumulative database counters since {String(db.stats_reset ?? 'unknown reset')}: transactions {String(db.transactions)}, rollbacks {String(db.rollbacks)}, deadlocks {String(db.deadlocks)}. These are not requests, users or a cost estimate.</p> : null}
    <p><a href={adminHref('/settings/cron')}>Cron history</a> · <a href={adminHref('/logs')}>Staff audit</a> · <a href={adminHref('/storage')}>Storage diagnostics</a></p>
    <details><summary>Refresh public Live cache</summary>
      <p>Invalidates only the shared public Live snapshot. Does not clear sessions, drafts, queues, downloads or error evidence. It cannot repair database permissions or provider outages.</p>
      <form action={refreshLiveCache} className="ui-stack-sm"><label><input type="checkbox" name="confirm" value="yes" required /> Refresh this public snapshot only</label><SubmitButton pendingLabel="Refreshing…">Refresh public cache</SubmitButton></form>
    </details>
  </Panel>;
}
export function IncidentForm({ id, lastSeen, incident }: { id: number; lastSeen: string; incident?: Incident }) {
  const regressed = incident?.state === 'resolved' && Date.parse(lastSeen) > Date.parse(incident.observed_at);
  return <form action={incidentUpdate} className="ui-stack-sm">
    <p>Status: {regressed ? 'Regressed — reported again after resolution' : incident?.state ?? 'New'}. Resolution records a review; it does not erase reports.</p>
    <input type="hidden" name="id" value={id} />
    <label>Workflow state<select name="state" defaultValue={regressed ? 'investigating' : incident?.state ?? 'acknowledged'}><option value="acknowledged">Acknowledged</option><option value="investigating">Investigating</option><option value="resolved">Resolved after validation</option></select></label>
    <label>Investigation / validation note (no personal data)<textarea name="note" maxLength={1000} defaultValue={incident?.note ?? ''} /></label>
    <SubmitButton pendingLabel="Saving…">Assign to me and save status</SubmitButton>
  </form>;
}
