# Credential exposure: containment and recovery

## Current status — open, not resolved

- A Firebase Android client configuration was tracked in `frontend/apps/mobile/google-services.json`. It was introduced in historical commit `7d464208`.
- Commit `7d67138d` removes that file **on the current feature branch**, adds an ignore rule and retains the existing `GOOGLE_SERVICES_JSON` build injection path. Main, previous commits, release artifacts and installed applications are not changed by that commit.
- The prior readiness report and commit message overstated remediation. **No history rewrite has occurred. No key has been rotated/revoked by this agent.** The readiness report now records the open incident instead of a pass.
- Repository visibility change was attempted through `gh repo edit ... --visibility private` and rejected with HTTP 403 (`Resource not accessible by integration`). Repository privacy is not established. Reconnect GitHub in Arena with repository-administration access, or have the owner change visibility in GitHub Settings → General → Danger Zone.
- PRs #443–#461 were closed, not merged. Additional major dependency PRs #462–#465 were also closed. No dependency upgrade was validated by merely closing a PR. Dependabot may create further PRs until the consolidated configuration reaches main.

## Why the file existed

Firebase's generated Android configuration normally includes a client API key and public project/OAuth identifiers. This is not equivalent to a Google service-account private key; client keys are ordinarily extractable from a distributed app. Nevertheless, unrestricted or incorrectly scoped keys can expose billable or unintended APIs. Repository/public-client exposure is not evidence that restrictions were configured correctly. Google Cloud restrictions and usage have **not** been verified here.

Public OAuth client IDs and Supabase public/anonymous identifiers are not server credentials. Removing them indiscriminately would break login without protecting privileged access. Server secrets, service-role credentials and private signing material must never be shipped to browsers or apps.

## Immediate owner/provider actions (no credentials in chat)

1. Make the repository private directly or fix Arena's GitHub administration access. Check collaborators and GitHub App installations still have the minimum necessary access. Privacy reduces future exposure; it does not retract existing clones/forks.
2. In the Google Cloud/Firebase project, locate the flagged key using the GitHub alert. Review enabled APIs, billing, quotas, key usage and audit logs for unexpected use. Preserve relevant incident evidence privately.
3. Verify Android application restrictions (package and signing SHA-1 fingerprints) and API restrictions appropriate for the Firebase services actually used. Do not confuse signing SHA-1 application restrictions with SHA-256 Android App Links fingerprints.
4. Prepare a restricted replacement key/configuration if rotation is appropriate. Supply the file using EAS's `GOOGLE_SERVICES_JSON` file environment variable for the profiles that need it, not as a committed file or a plaintext chat message. Verify project/package/OAuth alignment in a controlled release check.
5. Plan rotation/revocation against already-installed clients: revocation may break services in old app builds. Restrict the exposed key immediately where safe; coordinate replacement deployment and eventual revocation. No store build is authorized by this incident document.
6. Verify provider-side revocation before closing GitHub secret-scanning alert #1 as revoked. Do not mark it revoked or false-positive simply because the file was deleted.

No Google Cloud, Firebase administration, EAS secret-management or external Redis/CDN administration connector is available in this session. Supabase and Vercel access do not grant those permissions. Do not rotate unrelated Supabase credentials as a substitute.

## Historical cleanup — separate coordinated operation required

Work is restricted to the current Arena branch; rewriting/pushing main, tags or other branches is outside that boundary. An owner-led maintenance window must coordinate backups, collaborator re-clones, branch protection, open PRs and build references before rewriting all affected refs. GitHub Support may need to purge cached views and hidden PR refs after a sensitive-data removal. Also inspect Actions artifacts/logs, releases, packages, deployment source maps and other exported artifacts; none were purged in this change.

Even a successful history rewrite cannot erase independent clones, forks, downloaded assets or existing installed apps. **Revocation/restriction is the actual credential containment control.** No claim to "clear all traces" can honestly be made.

## Repeatable local checks

```sh
python3 -m unittest discover -s scripts/security -p 'test_*.py' -v
python3 scripts/security/scan_secrets.py
python3 scripts/security/scan_secrets.py --history
```

The guard prints locations and rule identifiers only, never matched values. It checks selected known credential patterns, actual PEM material, database URLs, privileged Supabase JWTs and tracked credential filenames. It includes exact reviewed documentation fixtures rather than ignoring all test files. The history reader uses exact Git object byte lengths, so findings beyond a blob's first line are covered. CI checks tracked working files before dependency installation. A nonzero scan exit code indicates findings; 2 means incomplete execution and fails closed.

Limits: this is a targeted guard, not a comprehensive commercial secret scanner, entropy analysis or a cloud security audit. `--history` covers reachable local Git refs, not unseen remote branches/PR refs, Git LFS objects, release assets or logs. A full-history scan is expected to fail until the historical Firebase file is purged; do not disable or baseline-away that finding to claim success. GitHub secret scanning should remain enabled where supported by the repository's plan after a visibility change.
