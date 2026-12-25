import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const root = fileURLToPath(new URL("../../", import.meta.url));
const require = createRequire(import.meta.url);
const configure = require("../apps/mobile/app.config.js");

function withoutProviderEnv(callback) {
  const names = ["GOOGLE_SERVICES_JSON", "EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID", "EAS_BUILD", "EAS_BUILD_PLATFORM", "EAS_BUILD_PROFILE"];
  const saved = names.map((name) => process.env[name]);
  for (const name of names) delete process.env[name];
  try { callback(); }
  finally {
    names.forEach((name, index) => {
      if (saved[index] === undefined) delete process.env[name];
      else process.env[name] = saved[index];
    });
  }
}

test("Firebase credential-bearing files are ignored and not tracked", () => {
  const tracked = execFileSync("git", ["ls-files", "--", "frontend/apps/mobile/google-services.json"], { cwd: root, encoding: "utf8" });
  assert.equal(tracked.trim(), "");
  const ignored = execFileSync("git", ["check-ignore", "--no-index", "frontend/apps/mobile/google-services.json"], { cwd: root, encoding: "utf8" });
  assert.match(ignored, /google-services\.json/);
  const ignore = readFileSync(new URL("../../.gitignore", import.meta.url), "utf8");
  assert.match(ignore, /^GoogleService-Info\.plist$/m);
});

test("mobile config supports injected Firebase file without changing app identity", () => {
  withoutProviderEnv(() => {
    process.env.GOOGLE_SERVICES_JSON = "/run/secrets/firebase-android.json";
    const config = { name: "EPE LAWA", android: { package: "com.epelawa.mobile" }, ios: { bundleIdentifier: "com.epelawa.mobile" } };
    const result = configure({ config });
    assert.equal(result.android.googleServicesFile, process.env.GOOGLE_SERVICES_JSON);
    assert.equal(result.android.package, config.android.package);
    assert.deepEqual(result.ios, config.ios);
    assert.equal(config.android.googleServicesFile, undefined, "input config is not mutated");
  });
});

test("clean checkout config does not require Firebase credentials", () => {
  withoutProviderEnv(() => {
    const config = { name: "EPE LAWA", android: { package: "com.epelawa.mobile" } };
    // A developer may supply an ignored local file; with no injected env the
    // result is either the local path or no path, never a credential value.
    const result = configure({ config });
    assert.ok([undefined, "./google-services.json"].includes(result.android.googleServicesFile));
    assert.equal(result.android.package, config.android.package);
  });
});

test("remote Android production builds fail closed when Firebase file is unavailable", () => {
  withoutProviderEnv(() => {
    process.env.GOOGLE_SERVICES_JSON = "/nonexistent/credential-guard-test/firebase.json";
    process.env.EAS_BUILD = "true";
    process.env.EAS_BUILD_PLATFORM = "android";
    const config = { android: { package: "com.epelawa.mobile" } };
    for (const profile of ["production", "production-release", "production-apk"]) {
      process.env.EAS_BUILD_PROFILE = profile;
      assert.throws(() => configure({ config }), (error) => {
        assert.match(error.message, /require the GOOGLE_SERVICES_JSON EAS file variable/);
        assert.ok(!error.message.includes(process.env.GOOGLE_SERVICES_JSON), "do not log injected paths");
        return true;
      });
    }
    process.env.EAS_BUILD_PROFILE = "preview";
    assert.doesNotThrow(() => configure({ config }));
    process.env.EAS_BUILD_PROFILE = "production";
    process.env.EAS_BUILD_PLATFORM = "ios";
    assert.doesNotThrow(() => configure({ config }));
  });
});

test("remote Android production config accepts an existing injected file", () => {
  const dir = mkdtempSync(join(tmpdir(), "epe-firebase-config-"));
  try {
    // Config resolution checks presence only; the native Firebase plugin validates
    // the full provider schema later. This fixture contains no credential.
    const file = join(dir, "fixture.json");
    writeFileSync(file, "{}");
    withoutProviderEnv(() => {
      process.env.GOOGLE_SERVICES_JSON = file;
      process.env.EAS_BUILD = "true";
      process.env.EAS_BUILD_PLATFORM = "android";
      process.env.EAS_BUILD_PROFILE = "production-release";
      const result = configure({ config: { android: { package: "com.epelawa.mobile" } } });
      assert.equal(result.android.googleServicesFile, file);
      assert.equal(result.android.package, "com.epelawa.mobile");
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
