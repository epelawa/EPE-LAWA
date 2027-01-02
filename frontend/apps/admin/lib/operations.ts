import 'server-only';
export type ProviderSignal = { source: string; state: 'connected' | 'unavailable' | 'not_configured'; checkedAt: string; summary: string; href?: string };
export async function sentrySignal(): Promise<ProviderSignal> {
  const base: ProviderSignal = { source: 'Sentry', state: 'not_configured', checkedAt: new Date().toISOString(), summary: 'Issue API not configured. SDK configuration alone does not prove ingestion.' };
  const { SENTRY_ORG: org, SENTRY_PROJECT: project, SENTRY_READ_TOKEN: token } = process.env;
  if (!org || !project || !token || !/^[\w-]+$/.test(org) || !/^[\w-]+$/.test(project)) return base;
  try {
    const response = await fetch(`https://sentry.io/api/0/projects/${org}/${project}/issues/?query=is%3Aunresolved&statsPeriod=24h&limit=20`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store', signal: AbortSignal.timeout(2500) });
    if (!response.ok) throw new Error('provider');
    const issues = await response.json();
    if (!Array.isArray(issues)) throw new Error('shape');
    return { ...base, state: 'connected', summary: `${issues.length}${issues.length === 20 ? '+' : ''} unresolved issues returned. This is not an ingestion heartbeat or proof that every client is reporting.`, href: `https://${org}.sentry.io/issues/` };
  } catch { return { ...base, state: 'unavailable', summary: 'Issue API unavailable. Health and ingestion are unknown.' }; }
}
