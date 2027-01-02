import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

test("admin Sentry uses the same privacy filter and conditional Next.js wrapper", () => {
  const server = read("frontend/apps/admin/sentry.server.config.ts");
  const client = read("frontend/apps/admin/instrumentation-client.ts");
  const instrumentation = read("frontend/apps/admin/instrumentation.ts");
  const config = read("frontend/apps/admin/next.config.ts");
  const privacy = read("frontend/apps/main/lib/monitoring-privacy.ts");
  for (const source of [server, client]) {
    assert.match(source, /privateMonitoringEvent/);
    assert.match(source, /monitoringDataCollection/);
    assert.match(source, /beforeBreadcrumb: \(\) => null/);
  }
  assert.match(instrumentation, /captureRequestError/);
  assert.match(config, /withSentryConfig/);
  assert.match(config, /sentryConfigured/);
  assert.match(privacy, /userInfo:false/);
  assert.match(privacy, /httpBodies:\[\]/);
});

test("admin error boundaries report without exposing private error details", () => {
  for (const path of ["frontend/apps/admin/app/error.tsx", "frontend/apps/admin/app/global-error.tsx"]) {
    const source = read(path);
    assert.match(source, /captureException/);
    assert.doesNotMatch(source, /error\.message|error\.stack/);
  }
});
