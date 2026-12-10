# EPE LAWA — Android app (Expo + React Native + TypeScript)

The official EPE LAWA Android application. Expo Router navigation, Supabase backend shared with the website (no second database), guest-first experience, brand tokens (forest `#123B2B`, sand `#E8E3D7`, ivory `#FAF9F5`, charcoal `#262B28`).

## Workspace

This app lives inside the EPE-LAWA pnpm monorepo. Install from the repository root with `pnpm install --frozen-lockfile`.

```bash
pnpm --filter @epelawa/mobile typecheck   # TypeScript
pnpm --filter @epelawa/mobile start       # Expo dev server
```

## Environment

Copy `.env.example` to `.env` (git-ignored) and fill in:

| Variable | Public? | Purpose |
| --- | --- | --- |
| `EXPO_PUBLIC_SUPABASE_URL` | Yes | Public Supabase project URL (anon, RLS-enforced) |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY` | Yes | Public anon key — access is governed entirely by Row Level Security |

These are the same values the public website ships to every browser. No service-role key, admin credential, AI provider key, or signing material ever belongs in this app or this repository.

## Build profiles (EAS)

| Profile | Output | Use |
| --- | --- | --- |
| `development` | APK (dev client) | Connects to the Expo dev server for daily development |
| `preview` | APK | Milestone installs on a physical Android device |
| `production` | AAB | Play Store release; signed via EAS Secure Credentials |

Android package identifier: `com.epelawa.mobile`. Version numbers live in `app.json` (`appVersionSource: local`): `expo.version` (shown to people, e.g. 1.0.0) and `expo.android.versionCode` (the build number Google Play checks). Before every new release, raise `versionCode` by one (and `version` when it is a new version); Play rejects a build number it has already seen.

## CI/CD (GitHub Actions)

- **`quality-checks.yml`** — runs automatically on PRs and pushes touching `frontend/apps/mobile/**`: lockfile install, TypeScript, Expo config, Expo SDK dependency compatibility, build-config validation, secret scan. No secrets available to PR code.
- **`android-preview.yml`** — manual (`workflow_dispatch`) only. Builds a preview APK through EAS; requires the `EXPO_TOKEN` repository secret.
- **`android-release.yml`** — manual dispatch or `mobile-v*` tag. Builds a production AAB; gate it further by adding required reviewers to the `epe-lawa-android-release` GitHub environment.

## First build setup (one time)

1. Create a free Expo account at <https://expo.dev>.
2. `cd frontend/apps/mobile && npx eas-cli login`
3. Already linked: Expo project `epelawamobile` (`fb4d4a49-d87f-433a-96bf-bd7c4620c66b`, owner `epelawacom`). Run `npx eas-cli init --id fb4d4a49-d87f-433a-96bf-bd7c4620c66b` only to re-link a fresh checkout.
4. Create an access token (Expo dashboard → Access Tokens) and add it as the `EXPO_TOKEN` repository secret.
5. Trigger **Android preview build** from the Actions tab, or run `npx eas-cli build --profile preview --platform android`.

Builds use EAS Free initially. Build usage is reported before any upgrade decision.

## Device testing

Every milestone APK must be installed and validated on a physical Android phone (GPS permissions, Map AI, background radio, notifications, deep links, back navigation, auth/guest flows, slow networks, session restore). CI passes and emulators are not a substitute.
