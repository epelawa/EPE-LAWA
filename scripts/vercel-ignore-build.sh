#!/usr/bin/env bash
# Vercel "Ignored Build Step" for the website project (Root Directory: frontend/apps/main).
# Exit 0 = skip this deployment. Exit 1 = build it.
#
# Every deployment Vercel keeps uses storage, so:
#   - Only the live site (production, from main) is built automatically.
#     Add "[preview]" to a commit message on any other branch to build a preview of it.
#   - A production build is skipped when nothing the website uses has changed
#     (for example: only the phone app, the database folder, or the docs changed).
set -u

ref="${VERCEL_GIT_COMMIT_REF:-}"
message="${VERCEL_GIT_COMMIT_MESSAGE:-}"
target="${VERCEL_ENV:-}"

if [ "$target" != "production" ]; then
  case "$message" in
    *"[preview]"*) echo "Preview requested in the commit message for $ref; building." ;;
    *) echo "Skipping the preview for $ref. Add [preview] to the commit message to build one."; exit 0 ;;
  esac
fi

previous="${VERCEL_GIT_PREVIOUS_SHA:-}"
if [ -z "$previous" ]; then
  echo "No earlier deployment to compare with; building."
  exit 1
fi

root="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "Not a git checkout; building."; exit 1; }
cd "$root" || exit 1

if ! git cat-file -e "${previous}^{commit}" 2>/dev/null; then
  echo "The earlier deployed commit is not in this checkout; building."
  exit 1
fi

if git diff --quiet "$previous" HEAD -- \
  frontend/apps/main \
  frontend/apps/admin \
  frontend/packages \
  frontend/deployment-id.ts \
  patches \
  package.json \
  pnpm-lock.yaml \
  pnpm-workspace.yaml \
  turbo.json \
  scripts/vercel-ignore-build.sh; then
  echo "Nothing the website uses changed since the last deployment; skipping."
  exit 0
fi

echo "Website files changed; building."
exit 1
