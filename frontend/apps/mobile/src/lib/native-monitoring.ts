import { APP_BUILD_ID } from "./config";

type NativeErrorReport = { message: string; stack: string | null };
type SentryModule = typeof import("@sentry/react-native");

const MAX_PENDING = 20;
const pending: NativeErrorReport[] = [];
let sdk: SentryModule | null = null;
let startRequested = false;
let startPromise: Promise<void> | null = null;

export function privateNativeMonitoringEvent<T extends object>(event: T): T {
  const clean = { ...event } as Record<string, unknown>;
  const allowed = new Set(["event_id", "timestamp", "type", "level", "platform", "release", "environment", "sdk", "exception", "message", "debug_meta"]);
  for (const key of Object.keys(clean)) if (!allowed.has(key)) delete clean[key];
  if (clean.message) clean.message = "Application error";
  if (clean.exception && typeof clean.exception === "object") {
    const values = (clean.exception as { values?: unknown }).values;
    clean.exception = {
      values: Array.isArray(values) ? values.map((value) => {
        const item = value && typeof value === "object" ? value as Record<string, unknown> : {};
        const stacktrace = item.stacktrace && typeof item.stacktrace === "object" ? item.stacktrace as { frames?: unknown } : null;
        const frames = stacktrace && Array.isArray(stacktrace.frames) ? stacktrace.frames.slice(-40).map((frame) => {
          const itemFrame = frame && typeof frame === "object" ? frame as Record<string, unknown> : {};
          return {
            filename: typeof itemFrame.filename === "string" ? itemFrame.filename.split(/[?#]/)[0].replace(/https?:\/\/[^/]+/, "") : undefined,
            lineno: itemFrame.lineno,
            colno: itemFrame.colno,
            in_app: itemFrame.in_app,
          };
        }) : [];
        return {
          type: typeof item.type === "string" && /^[\w.]{1,80}$/.test(item.type) ? item.type : "Error",
          value: "Error details withheld for privacy",
          stacktrace: stacktrace ? { frames } : undefined,
        };
      }) : [],
    };
  }
  return clean as T;
}

function capture(report: NativeErrorReport): void {
  if (!sdk) return;
  try {
    const error = new Error("Application error");
    error.name = "EpeLawaError";
    error.stack = report.stack ?? undefined;
    sdk.captureException(error);
  } catch {
    return;
  }
}

export function captureNativeError(report: NativeErrorReport): void {
  if (!startRequested) return;
  if (!sdk) {
    pending.push(report);
    if (pending.length > MAX_PENDING) pending.splice(0, pending.length - MAX_PENDING);
    return;
  }
  capture(report);
}

export function startNativeMonitoring(): Promise<void> {
  const dsn = process.env.EXPO_PUBLIC_SENTRY_DSN?.trim();
  if (__DEV__ || !dsn) return Promise.resolve();
  startRequested = true;
  if (!startPromise) {
    startPromise = (async () => {
      try {
        const imported = await import("@sentry/react-native");
        sdk = imported;
        imported.init({
          dsn,
          enabled: true,
          environment: process.env.EXPO_PUBLIC_SENTRY_ENVIRONMENT || "production",
          release: APP_BUILD_ID,
          defaultIntegrations: false,
          sendDefaultPii: false,
          enableNative: false,
          enableNativeCrashHandling: false,
          enableAutoSessionTracking: false,
          enableAutoPerformanceTracing: false,
          enableAppStartTracking: false,
          enableNativeFramesTracking: false,
          enableStallTracking: false,
          enableWatchdogTerminationTracking: false,
          enableAppHangTracking: false,
          enableJsHangTracking: false,
          enableNetworkBreadcrumbs: false,
          enableNetworkEventBreadcrumbs: false,
          enableAutoBreadcrumbTracking: false,
          enableActivityLifecycleBreadcrumbs: false,
          enableAppLifecycleBreadcrumbs: false,
          enableSystemEventBreadcrumbs: false,
          enableAppComponentBreadcrumbs: false,
          enableUserInteractionBreadcrumbs: false,
          enableCaptureFailedRequests: false,
          attachScreenshot: false,
          attachViewHierarchy: false,
          attachThreads: false,
          attachAllThreads: false,
          enableMemoryIntrospection: false,
          enableMetricKit: false,
          maxBreadcrumbs: 0,
          maxQueueSize: MAX_PENDING,
          maxCacheItems: MAX_PENDING,
          tracesSampleRate: 0,
          profilesSampleRate: 0,
          replaysSessionSampleRate: 0,
          replaysOnErrorSampleRate: 0,
          tracePropagationTargets: [],
          beforeBreadcrumb: () => null,
          beforeSend: (event) => privateNativeMonitoringEvent(event),
        });
        for (const report of pending.splice(0)) capture(report);
      } catch {
        sdk = null;
      }
    })();
  }
  return startPromise;
}
