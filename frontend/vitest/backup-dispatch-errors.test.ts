import { afterEach, describe, expect, it, vi } from "vitest";
import { dispatchBackupWorkflow, normaliseDispatchToken } from "../apps/admin/lib/backup-dispatch";
import { rejectionMessage } from "../apps/admin/lib/backup-messages";

function configure(token = "github_pat_example") {
  vi.stubEnv("BACKUP_DISPATCH_TOKEN", token);
  vi.stubEnv("BACKUP_WORKFLOW_REPO", "epelawa/EPE-LAWA");
  vi.stubEnv("BACKUP_WORKFLOW_REF", "main");
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("backup dispatch rejections are specific", () => {
  it.each([
    [401, "Bad credentials"],
    [403, "Resource not accessible by personal access token"],
    [404, "Not Found"],
    [422, "No ref found for: mian"],
  ])("keeps GitHub's status and message for HTTP %i", async (status, message) => {
    configure();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ message, documentation_url: "https://docs.github.com" }), { status })));
    expect(await dispatchBackupWorkflow("db-backup.yml", {})).toEqual({ ok: false, reason: "rejected", status, detail: message });
  });

  it("still reports other failures as unavailable", async () => {
    configure();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("oops", { status: 502 })));
    expect(await dispatchBackupWorkflow("db-backup.yml", {})).toEqual({ ok: false, reason: "unavailable" });
  });

  it("explains each status with the change to make, never a generic sentence", () => {
    expect(rejectionMessage(401, "Bad credentials")).toMatch(/mistyped, expired or revoked[\s\S]*GitHub said: "Bad credentials" \(HTTP 401\)/);
    expect(rejectionMessage(403, "Resource not accessible by personal access token")).toMatch(/Actions "Read and write"[\s\S]*workflow scopes/);
    expect(rejectionMessage(404, "Not Found")).toMatch(/cannot see the epelawa\/EPE-LAWA repository/);
    expect(rejectionMessage(422, "No ref found for: mian")).toMatch(/BACKUP_WORKFLOW_REF/);
    for (const status of [401, 403, 404, 422, 418]) {
      expect(rejectionMessage(status, "")).not.toMatch(/automation provider/);
      expect(rejectionMessage(status, "")).toMatch(/Nothing was dispatched\.$/);
    }
  });
});

describe("dispatch token normalisation", () => {
  it.each([
    ["github_pat_abc", "github_pat_abc"],
    ["  github_pat_abc\n", "github_pat_abc"],
    ['"github_pat_abc"', "github_pat_abc"],
    ["'ghp_abc'", "ghp_abc"],
    ["Bearer github_pat_abc", "github_pat_abc"],
    ["token ghp_abc", "ghp_abc"],
    ['"Bearer github_pat_abc"', "github_pat_abc"],
  ])("normalises %j", (raw, expected) => {
    expect(normaliseDispatchToken(raw)).toBe(expected);
  });

  it("treats blank values as missing", () => {
    expect(normaliseDispatchToken(undefined)).toBeUndefined();
    expect(normaliseDispatchToken('  ""  ')).toBeUndefined();
  });

  it("sends the cleaned token to GitHub", async () => {
    configure('"Bearer github_pat_abc"\n');
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await dispatchBackupWorkflow("db-backup.yml", {})).toEqual({ ok: true });
    expect((fetchMock.mock.calls[0][1] as RequestInit).headers).toMatchObject({ Authorization: "Bearer github_pat_abc" });
  });
});
