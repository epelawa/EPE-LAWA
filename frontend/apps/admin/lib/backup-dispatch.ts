import "server-only";

/**
 * Server-only GitHub Actions dispatch for backup/restore workflows.
 *
 * SECURITY: the GitHub token and repository name are read from server env and
 * never returned. Callers receive only a boolean/safe status. The workflows
 * themselves hold the DATABASE_URL and R2 write secrets — the browser and the
 * Next.js server never handle the database connection string.
 */

export type DispatchResult =
  | { ok: true }
  | { ok: false; reason: "unconfigured"; missing: string[] }
  | { ok: false; reason: "approval-required" | "approval-unavailable" }
  | { ok: false; reason: "rejected"; status: number; detail: string }
  | { ok: false; reason: "unavailable" };

const API_ROOT = "https://api.github.com";
const WORKFLOW_REPO = "epelawa/EPE-LAWA";

function isCanonicalRepo(repo: string): boolean {
  return repo.toLowerCase() === WORKFLOW_REPO.toLowerCase();
}

function hasRequiredReviewer(payload: unknown): boolean {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return false;
  const rules = (payload as { protection_rules?: unknown }).protection_rules;
  if (!Array.isArray(rules)) return false;
  return rules.some((rule) => {
    if (!rule || typeof rule !== "object" || Array.isArray(rule)) return false;
    const candidate = rule as { type?: unknown; reviewers?: unknown };
    return candidate.type === "required_reviewers" && Array.isArray(candidate.reviewers) && candidate.reviewers.length > 0;
  });
}

/**
 * The token as GitHub expects it. Tolerates the usual paste mistakes in the Vercel field:
 * surrounding quotes, a "Bearer " or "token " prefix, and stray whitespace or line breaks.
 */
export function normaliseDispatchToken(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  let token = raw.replace(/[\r\n]/g, "").trim();
  if (/^(["'`]).*\1$/.test(token)) token = token.slice(1, -1).trim();
  token = token.replace(/^(bearer|token)\s+/i, "").trim();
  return token || undefined;
}

/**
 * GitHub's own short error text ("Bad credentials", "Resource not accessible by personal
 * access token", "No ref found for: x"). It never contains the token. Kept to one printable
 * line so it is safe to show to staff who can run backups.
 */
async function githubErrorDetail(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { message?: unknown };
    if (typeof body?.message === "string") return body.message.replace(/[^\x20-\x7E]/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);
  } catch { /* not JSON */ }
  return "";
}

export function backupDispatchConfigured(): boolean {
  const token = normaliseDispatchToken(process.env.BACKUP_DISPATCH_TOKEN);
  const repo = process.env.BACKUP_WORKFLOW_REPO?.trim();
  return Boolean(token && repo && isCanonicalRepo(repo));
}

export async function dispatchBackupWorkflow(
  workflowFile: "db-backup.yml" | "db-restore.yml" | "db-restore-drill.yml",
  inputs: Record<string, string>,
): Promise<DispatchResult> {
  const token = normaliseDispatchToken(process.env.BACKUP_DISPATCH_TOKEN);
  const repo = process.env.BACKUP_WORKFLOW_REPO?.trim();
  const ref = process.env.BACKUP_WORKFLOW_REF?.trim() || "main";

  if (!token || !repo || !isCanonicalRepo(repo)) {
    const missing: string[] = [];
    if (!token) missing.push("BACKUP_DISPATCH_TOKEN");
    if (!repo || !isCanonicalRepo(repo)) missing.push("BACKUP_WORKFLOW_REPO");
    return { ok: false, reason: "unconfigured", missing };
  }
  if (workflowFile !== "db-backup.yml" && workflowFile !== "db-restore.yml" && workflowFile !== "db-restore-drill.yml") {
    return { ok: false, reason: "rejected", status: 0, detail: "Unknown workflow." };
  }

  try {
    if (workflowFile === "db-restore.yml") {
      const environment = await fetch(
        `${API_ROOT}/repos/${repo}/environments/production-restore`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
          },
          signal: AbortSignal.timeout(8_000),
          cache: "no-store",
        },
      );
      if (environment.status === 404) return { ok: false, reason: "approval-required" };
      if (!environment.ok) return { ok: false, reason: "approval-unavailable" };
      if (!hasRequiredReviewer(await environment.json())) {
        return { ok: false, reason: "approval-required" };
      }
    }

    const response = await fetch(
      `${API_ROOT}/repos/${repo}/actions/workflows/${workflowFile}/dispatches`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github+json",
          "Content-Type": "application/json",
          "X-GitHub-Api-Version": "2022-11-28",
        },
        body: JSON.stringify({ ref, inputs }),
        signal: AbortSignal.timeout(8_000),
        cache: "no-store",
      },
    );
    // GitHub returns 204 No Content on an accepted dispatch.
    if (response.status === 204) return { ok: true };
    // 404 is what GitHub answers when the token cannot see the repository or workflow at all.
    if ([401, 403, 404, 422].includes(response.status)) {
      return { ok: false, reason: "rejected", status: response.status, detail: await githubErrorDetail(response) };
    }
    return { ok: false, reason: "unavailable" };
  } catch {
    return { ok: false, reason: "unavailable" };
  }
}
