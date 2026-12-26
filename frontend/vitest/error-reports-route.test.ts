import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("../apps/main/lib/form-server", () => ({
  formRateAllowance: async () => true,
  formAdminClient: () => ({ rpc: m.rpc }),
}));

import { POST } from "../apps/main/app/api/errors/route";

function chunked(text: string): Request {
  const bytes = new TextEncoder().encode(text);
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (let i = 0; i < bytes.length; i += 4096) controller.enqueue(bytes.slice(i, i + 4096));
      controller.close();
    },
  });
  // No Content-Length: the size is only known by reading.
  return new Request("https://epelawa.com/api/errors", { method: "POST", body, duplex: "half" } as RequestInit);
}

describe("POST /api/errors", () => {
  it("passes stable delivery metadata to v2 and never falls back to legacy writes", async () => {
    const eventId = "ab000000-0000-4000-8000-000000000001";
    m.rpc.mockResolvedValue({ error: { message: "function not found" } });
    const response = await POST(chunked(JSON.stringify({ reports: [{ platform: "android", message: "fixture", at: 1795696200000, eventId }] })));
    expect(response.status).toBe(503);
    expect(m.rpc).toHaveBeenCalledOnce();
    expect(m.rpc).toHaveBeenCalledWith("app_error_record_v2", expect.objectContaining({
      p_occurred_at: new Date(1795696200000).toISOString(), p_event_id: eventId,
    }));
  });
  beforeEach(() => m.rpc.mockReset());

  it("refuses an oversized body sent without a size header, before parsing it", async () => {
    const big = JSON.stringify({ reports: [{ platform: "web", message: "x".repeat(40_000) }] });
    const response = await POST(chunked(big));
    expect(response.status).toBe(413);
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("stores a normal report and says nothing needs sending again", async () => {
    m.rpc.mockResolvedValue({ error: null });
    const response = await POST(chunked(JSON.stringify({ reports: [{ platform: "android", message: "TypeError: x" }] })));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, stored: 1, retry: [] });
  });

  it("names the reports that could not be saved, and fails when none were", async () => {
    m.rpc.mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({ error: { message: "down" } });
    const partial = await POST(chunked(JSON.stringify({ reports: [{ platform: "web", message: "a" }, { platform: "web", message: "b" }] })));
    expect(await partial.json()).toEqual({ ok: true, stored: 1, retry: [1] });
    m.rpc.mockResolvedValue({ error: { message: "down" } });
    const none = await POST(chunked(JSON.stringify({ reports: [{ platform: "web", message: "a" }] })));
    expect(none.status).toBe(503);
  });
});
