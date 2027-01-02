import * as Sentry from '@sentry/nextjs';
import { privateMonitoringEvent, monitoringDataCollection } from '../main/lib/monitoring-privacy';

Sentry.init({
  dsn: process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN,
  enabled: Boolean(process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN),
  environment: process.env.VERCEL_ENV || process.env.NODE_ENV,
  release: process.env.VERCEL_GIT_COMMIT_SHA,
  dataCollection: monitoringDataCollection,
  tracePropagationTargets: [],
  tracesSampleRate: 0,
  beforeSend: (event) => privateMonitoringEvent(event),
  beforeBreadcrumb: () => null,
});
