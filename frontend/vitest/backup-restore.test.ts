import { afterEach, describe, expect, it, vi } from "vitest";
import { dispatchBackupWorkflow } from "../apps/admin/lib/backup-dispatch";
import { isBackupKey, isRestorableBackupKey, parseBackupListPayload } from "../apps/admin/lib/backup-r2";

const currentKey = "db-backups/20261201T085900Z-run42/epelawa-20261201T085900Z-run42.dump";

function configureDispatch() {
  vi.stubEnv("BACKUP_DISPATCH_TOKEN", "test-token");
  vi.stubEnv("BACKUP_WORKFLOW_REPO", "epelawa/EPE-LAWA");
  vi.stubEnv("BACKUP_WORKFLOW_REF", "main");
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("backup and restore contract", () => {
  it("accepts only the generated custom-format archive key for restore", () => {
    expect(isBackupKey(currentKey)).toBe(true);
    expect(isRestorableBackupKey(currentKey)).toBe(true);
  });

  it("marks current archives as restorable in inventory and excludes their checksum sidecars", () => {
    const result = parseBackupListPayload({
      success: true,
      result: [
        { key: currentKey, size: 2048, last_modified: "2026-12-01T08:59:00.000Z" },
        { key: `${currentKey}.sha256`, size: 64, last_modified: "2026-12-01T08:59:01.000Z" },
      ],
    });

    expect(result).toMatchObject({
      state: "ready",
      backups: [{ key: currentKey, size: 2048, restorable: true }],
    });
  });

  it("keeps legacy SQL archives visible but marks them non-restorable", () => {
    const legacyKey = "db-backups/2026-11-21T120000Z/live.sql.gz";

    expect(isBackupKey(legacyKey)).toBe(true);
    expect(isRestorableBackupKey(legacyKey)).toBe(false);
  });

  it.each([
    "db-backups/20261201T085900Z-run42/epelawa-20261201T085900Z-run42.dump.sha256",
    "db-backups/20261201T085900Z-run42/../epelawa-20261201T085900Z-run42.dump",
    "db-backups/2026-12-01T085900Z-run42/epelawa-20261201T085900Z-run42.dump",
    "db-backups/20261201T085900Z-run42/sub/epelawa-20261201T085900Z-run42.dump",
    "db-backups/20261201T085900Z-run42/epelawa-20261201T085900Z-run42.sql.gz",
  ])("rejects non-current restore key %s", (key) => {
    expect(isRestorableBackupKey(key)).toBe(false);
  });

  it("does not treat a malformed workflow repository as configured", async () => {
    configureDispatch();
    vi.stubEnv("BACKUP_WORKFLOW_REPO", "attacker/repository");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const result = await dispatchBackupWorkflow("db-backup.yml", {});

    expect(result).toEqual({ ok: false, reason: "unconfigured", missing: ["BACKUP_WORKFLOW_REPO"] });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("blocks restore dispatch when the production environment has no required reviewer", async () => {
    configureDispatch();
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ protection_rules: [] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await dispatchBackupWorkflow("db-restore.yml", { key: currentKey });

    expect(result).toEqual({ ok: false, reason: "approval-required" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain("/environments/production-restore");
  });

  it("does not dispatch when the production-restore environment is missing", async () => {
    configureDispatch();
    const fetchMock = vi.fn(async () => new Response(null, { status: 404 }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await dispatchBackupWorkflow("db-restore.yml", { key: currentKey });

    expect(result).toEqual({ ok: false, reason: "approval-required" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("fails closed when the required-reviewer gate cannot be read", async () => {
    configureDispatch();
    const fetchMock = vi.fn(async () => new Response(null, { status: 403 }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await dispatchBackupWorkflow("db-restore.yml", { key: currentKey });

    expect(result).toEqual({ ok: false, reason: "approval-unavailable" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("dispatches restore only after a required-reviewer rule is confirmed", async () => {
    configureDispatch();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        protection_rules: [{ type: "required_reviewers", reviewers: [{ type: "User", reviewer: { login: "reviewer" } }] }],
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await dispatchBackupWorkflow("db-restore.yml", { key: currentKey });

    expect(result).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[1][0])).toContain("/actions/workflows/db-restore.yml/dispatches");
    expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body))).toEqual({ ref: "main", inputs: { key: currentKey } });
  });

  it("does not require a restore gate for an ordinary backup dispatch", async () => {
    configureDispatch();
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await dispatchBackupWorkflow("db-backup.yml", {});

    expect(result).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain("/actions/workflows/db-backup.yml/dispatches");
  });
});
