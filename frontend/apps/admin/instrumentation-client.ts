import * as Sentry from '@sentry/nextjs';
import { privateMonitoringEvent, monitoringDataCollection } from '../main/lib/monitoring-privacy';

Sentry.init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  enabled: Boolean(process.env.NEXT_PUBLIC_SENTRY_DSN),
  environment: process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT || process.env.NODE_ENV,
  release: process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA,
  dataCollection: monitoringDataCollection,
  tracePropagationTargets: [],
  tracesSampleRate: 0,
  replaysSessionSampleRate: 0,
  replaysOnErrorSampleRate: 0,
  beforeSend: (event) => privateMonitoringEvent(event),
  beforeBreadcrumb: () => null,
});
