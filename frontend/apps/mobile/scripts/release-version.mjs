#!/usr/bin/env node
/**
 * Automatic app version for production builds (semantic versioning).
 *
 * Two numbers identify an Android build:
 * - version name (expo.version, "1.0.3"): MAJOR.MINOR.PATCH, what people see
 *   in the Play Store and what the in-app update popup compares;
 * - build number (versionCode): a whole number EAS raises by itself on every
 *   production build (eas.json: appVersionSource "remote", autoIncrement).
 *
 * This script picks the version name, so nobody edits app.json by hand:
 * - the newest release so far is the highest `mobile-vX.Y.Z` / `vX.Y.Z` git tag;
 * - the next one raises it by the chosen part: patch (default: fixes and small
 *   changes, 1.0.3 → 1.0.4), minor (new features, 1.0.4 → 1.1.0) or major
 *   (big changes, 1.4.2 → 2.0.0);
 * - if app.json was deliberately set higher than every tag, that number is used
 *   as it is (a way to start a new line, e.g. 2.0.0);
 * - an explicit version (from a pushed release tag) always wins.
 * app.json in the repository keeps the last base version; the workflow writes
 * the new number into its own checkout before the build and tags the commit
 * mobile-vX.Y.Z afterwards, which is what the next run counts from.
 *
 * CLI: node scripts/release-version.mjs [--bump patch|minor|major] [--version X.Y.Z] [--write]
 * Prints the version; with --write also updates app.json; in GitHub Actions it
 * adds `version=` and `tag=` to $GITHUB_OUTPUT.
 */
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const TAG_PREFIX = "mobile-v";
const SEMVER = /^(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})$/;
export const BUMPS = ["patch", "minor", "major"];

export function parseSemver(value) {
  const match = SEMVER.exec(String(value ?? "").trim());
  return match ? match.slice(1, 4).map(Number) : null;
}

export function compareSemver(a, b) {
  for (let i = 0; i < 3; i += 1) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  return 0;
}

export function bumpSemver(version, part) {
  const [major, minor, patch] = version;
  if (part === "major") return [major + 1, 0, 0];
  if (part === "minor") return [major, minor + 1, 0];
  if (part === "patch") return [major, minor, patch + 1];
  throw new Error(`Unknown version part "${part}" (use patch, minor or major).`);
}

export const formatSemver = (version) => version.join(".");

/** Highest released version among tags like mobile-v1.0.3 or v1.0.3 (anything else is ignored). */
export function latestReleased(tags) {
  let best = null;
  for (const tag of tags) {
    const match = /^(?:mobile-v|v)(.+)$/.exec(String(tag).trim());
    const version = match ? parseSemver(match[1]) : null;
    if (version && (!best || compareSemver(version, best) > 0)) best = version;
  }
  return best;
}

export function nextVersion({ tags, appVersion, bump = "patch", explicit = null }) {
  if (explicit) {
    const version = parseSemver(String(explicit).replace(/^(?:mobile-v|v)/, ""));
    if (!version) throw new Error(`"${explicit}" is not a version like 1.2.3.`);
    return formatSemver(version);
  }
  if (!BUMPS.includes(bump)) throw new Error(`Unknown version part "${bump}" (use patch, minor or major).`);
  const base = parseSemver(appVersion);
  if (!base) throw new Error(`app.json expo.version "${appVersion}" is not a version like 1.2.3.`);
  const latest = latestReleased(tags);
  if (!latest) return formatSemver(base); // the very first release uses app.json as it is
  if (compareSemver(base, latest) > 0) return formatSemver(base); // deliberately raised in app.json
  return formatSemver(bumpSemver(latest, bump));
}

function readArgs(argv) {
  const args = { bump: "patch", explicit: null, write: false };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--bump") args.bump = argv[++i];
    else if (argv[i] === "--version") args.explicit = argv[++i] || null;
    else if (argv[i] === "--write") args.write = true;
    else throw new Error(`Unknown option ${argv[i]}`);
  }
  return args;
}

function main() {
  const args = readArgs(process.argv.slice(2));
  const appJson = join(dirname(fileURLToPath(import.meta.url)), "..", "app.json");
  const app = JSON.parse(readFileSync(appJson, "utf8"));
  const tags = execFileSync("git", ["tag", "--list", `${TAG_PREFIX}*`, "v*"], { encoding: "utf8" }).split("\n").filter(Boolean);
  const version = nextVersion({ tags, appVersion: app.expo.version, bump: args.bump, explicit: args.explicit });
  const tag = `${TAG_PREFIX}${version}`;
  if (!args.explicit && tags.includes(tag)) throw new Error(`Tag ${tag} already exists.`);
  if (args.write) {
    app.expo.version = version;
    writeFileSync(appJson, `${JSON.stringify(app, null, 2)}\n`);
  }
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `version=${version}\ntag=${tag}\n`);
  console.log(version);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (error) {
    console.error(`::error title=App version::${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}
