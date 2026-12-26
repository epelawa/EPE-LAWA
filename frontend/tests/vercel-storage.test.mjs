import { existsSync, readdirSync, readFileSync, statSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { spawnSync, execFileSync } from "node:child_process";
import { test } from "node:test";
import assert from "node:assert/strict";

const repo = (relative) => new URL(`../../${relative}`, import.meta.url);
const read = (relative) => readFileSync(repo(relative), "utf8");

const vercelConfig = JSON.parse(read("frontend/apps/main/vercel.json"));
const ignoreScript = read("scripts/vercel-ignore-build.sh");
const mainConfig = read("frontend/apps/main/next.config.ts");

test("functions run next to the database (Paris) and only the live site deploys automatically", () => {
  assert.deepEqual(vercelConfig.regions, ["cdg1"], "the database is in eu-west-3 (Paris); functions must sit beside it");
  assert.equal(vercelConfig.git.deploymentEnabled["arena/*"], false);
  assert.equal(vercelConfig.git.deploymentEnabled["vibe/*"], false);
  assert.equal(vercelConfig.ignoreCommand, "bash ../../../scripts/vercel-ignore-build.sh");
  assert.ok(vercelConfig.ignoreCommand.length <= 256, "Vercel limits the ignore command to 256 characters");
  assert.ok(existsSync(new URL("../apps/main/../../../scripts/vercel-ignore-build.sh", import.meta.url)));
});

test("the build-skip script skips previews and website-irrelevant changes, and builds when unsure", () => {
  assert.match(ignoreScript, /\[preview\]/);
  for (const path of ["frontend/apps/main", "frontend/apps/admin", "frontend/packages", "frontend/deployment-id.ts", "patches", "pnpm-lock.yaml", "turbo.json"]) {
    assert.ok(ignoreScript.includes(`  ${path}`), `${path} must count as a website change`);
  }
  const run = (env) => spawnSync("bash", ["../../../scripts/vercel-ignore-build.sh"], {
    cwd: repo("frontend/apps/main"),
    env: { PATH: process.env.PATH, ...env },
    encoding: "utf8",
  }).status;
  assert.equal(run({ VERCEL_ENV: "preview", VERCEL_GIT_COMMIT_REF: "arena/test", VERCEL_GIT_COMMIT_MESSAGE: "Small fix" }), 0);
  assert.equal(run({ VERCEL_ENV: "preview", VERCEL_GIT_COMMIT_REF: "feature", VERCEL_GIT_COMMIT_MESSAGE: "Check this [preview]" }), 1);
  assert.equal(run({ VERCEL_ENV: "production", VERCEL_GIT_COMMIT_REF: "main" }), 1, "no earlier deployment: build");
  assert.equal(run({ VERCEL_ENV: "production", VERCEL_GIT_COMMIT_REF: "main", VERCEL_GIT_PREVIOUS_SHA: "0".repeat(40) }), 1, "unknown commit: build");
  const head = spawnSync("git", ["rev-parse", "HEAD"], { cwd: repo(""), encoding: "utf8" }).stdout.trim();
  assert.equal(run({ VERCEL_ENV: "production", VERCEL_GIT_COMMIT_REF: "main", VERCEL_GIT_PREVIOUS_SHA: head }), 0, "nothing changed: skip");
});

test("the build-skip script executes against isolated shared-input changes", () => {
  const fixture = mkdtempSync(join(tmpdir(), "epelawa-build-skip-"));
  const git = (...args) => execFileSync("git", args, { cwd: fixture, encoding: "utf8" }).trim();
  const files = ["frontend/deployment-id.ts", "patches/dependency.patch", "frontend/apps/main/page.tsx", "frontend/apps/mobile/app.tsx", "docs/notes.md"];
  try {
    git("init", "--quiet");
    git("config", "user.name", "Isolated test");
    git("config", "user.email", "test@example.invalid");
    for (const file of files) {
      const path = join(fixture, file);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, "base\n");
    }
    git("add", ".");
    git("commit", "--quiet", "-m", "isolated baseline");
    const baseline = git("rev-parse", "HEAD");
    for (const [index, file] of files.entries()) {
      writeFileSync(join(fixture, file), "changed\n");
      git("add", file);
      git("commit", "--quiet", "-m", "isolated input change");
      const run = spawnSync("bash", ["-c", ignoreScript], {
        cwd: fixture,
        env: { PATH: process.env.PATH, VERCEL_ENV: "production", VERCEL_GIT_COMMIT_REF: "main", VERCEL_GIT_PREVIOUS_SHA: baseline },
        encoding: "utf8",
      });
      assert.equal(run.status, index < 3 ? 1 : 0, `${file}: ${run.stdout} ${run.stderr}`);
      git("revert", "--no-edit", "HEAD");
    }
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
});

test("public pages show logos without bundling the 19 MB image-processing library", () => {
  const media = read("frontend/apps/main/lib/media.ts");
  assert.match(media, /export function logoDisplayUrl/);
  assert.doesNotMatch(media, /image-optimizer|sharp/);
  for (const file of [
    "frontend/apps/main/components/sponsor-slot.tsx",
    "frontend/apps/main/components/business/business-ui.tsx",
    "frontend/apps/main/app/business-directory/[slug]/page.tsx",
    "frontend/apps/admin/app/(protected)/ads/page.tsx",
  ]) {
    const source = read(file);
    assert.doesNotMatch(source, /lib\/media-r2"/, `${file} must import the display helper from lib/media`);
    assert.match(source, /lib\/media"/);
  }
  const ogExclude = mainConfig.slice(mainConfig.indexOf('"/map/opengraph-image*"'));
  assert.match(ogExclude, /"\.\.\/\.\.\/\.\.\/node_modules\/\.pnpm\/\*\*\/node_modules\/sharp\/\*\*"/);
  assert.match(ogExclude, /"\.\.\/\.\.\/\.\.\/node_modules\/\.pnpm\/\*\*\/node_modules\/@img\/\*\*"/);
});

test("the website does not ship unused full-size photos", () => {
  const heroDir = repo("frontend/apps/main/public/hero");
  const originals = readdirSync(heroDir).filter((name) => /\.(jpe?g|png)$/i.test(name));
  assert.deepEqual(originals, [], "only the optimized hero variants are deployed");
  assert.equal(existsSync(repo("frontend/apps/main/public/news-media/Welcome_to_Epe.jpg")), false);
  const tooLarge = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const child = new URL(`${entry.name}${entry.isDirectory() ? "/" : ""}`, dir);
      if (entry.isDirectory()) walk(child);
      else if (statSync(child).size > 1_000_000) tooLarge.push(child.pathname);
    }
  };
  walk(repo("frontend/apps/main/public/"));
  assert.deepEqual(tooLarge, [], "no single public file over 1 MB");
});

test("the phone splash is the white animated logo; no launch video ships", () => {
  assert.equal(existsSync(repo("EPE_LAWA_Splash_HD.mp4")), false);
  assert.equal(existsSync(repo("EPE_LAWA_Splash_final_frame.png")), false);
  assert.equal(existsSync(repo("frontend/apps/mobile/assets/splash/splash-video.mp4")), false);
  assert.equal(existsSync(repo("frontend/apps/mobile/src/components/ui/launch-video.tsx")), false);
  const config = readFileSync(repo("frontend/apps/mobile/app.json"), "utf8");
  assert.doesNotMatch(config, /#0A1C3D/i, "no navy launch or icon background");
  assert.match(config, /"backgroundColor": "#FAF9F5"/, "white like the app icon");
  assert.match(readFileSync(repo("frontend/apps/mobile/src/components/ui/animated-splash.tsx"), "utf8"), /LAUNCH_WHITE = "#FAF9F5"/);
});
