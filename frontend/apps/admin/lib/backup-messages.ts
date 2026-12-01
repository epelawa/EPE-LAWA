/**
 * GitHub refused the dispatch. Each status has one usual cause, so say what to change.
 * `detail` is GitHub's own short message (never the token), quoted for the record.
 */
export function rejectionMessage(status: number, detail: string): string {
  const said = detail ? ` GitHub said: "${detail}" (HTTP ${status}).` : status ? ` (HTTP ${status}).` : "";
  const fix = "Then redeploy the site so the new value is used.";
  switch (status) {
    case 401:
      return `GitHub did not accept BACKUP_DISPATCH_TOKEN: it is mistyped, expired or revoked. Create a new token, paste it into the Vercel variable without quotes or a "Bearer" prefix, and save. ${fix}${said} Nothing was dispatched.`;
    case 403:
      return `BACKUP_DISPATCH_TOKEN is valid but not allowed to start workflows in epelawa/EPE-LAWA. Fine-grained token: Repository access must include EPE-LAWA, and Permissions must give Actions "Read and write" (restore also needs Environments "Read-only"). Classic token: tick the repo and workflow scopes. Update the token or create a new one. ${fix}${said} Nothing was dispatched.`;
    case 404:
      return `With this BACKUP_DISPATCH_TOKEN, GitHub cannot see the epelawa/EPE-LAWA repository or its backup workflow. A fine-grained token must list EPE-LAWA under Repository access and be owned by an account that can access it. ${fix}${said} Nothing was dispatched.`;
    case 422:
      return `GitHub refused the run request. Usually BACKUP_WORKFLOW_REF does not name an existing branch (it should be main), or the workflow file on that branch is out of date.${said} Nothing was dispatched.`;
    default:
      return `GitHub rejected this request.${said} Nothing was dispatched.`;
  }
}
