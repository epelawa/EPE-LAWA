import { afterEach, beforeEach, expect, it, vi } from "vitest";

const io = vi.hoisted(() => ({ fetch: vi.fn(), release: vi.fn() }));
vi.mock("../apps/mobile/src/lib/http", () => ({ siteFetch: (...args: unknown[]) => io.fetch(...args), siteRequest: vi.fn(), releaseSiteResponse: (...args: unknown[]) => io.release(...args) }));
vi.mock("../apps/mobile/src/lib/config", () => ({ siteUrl: () => "https://map-stream.example.invalid" }));
import { askMapAssistant } from "../apps/mobile/src/features/map-ai/client";

beforeEach(() => { vi.useFakeTimers(); vi.clearAllMocks(); });
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

it("releases the HTTP cancellation link and reader on a completed answer", async () => {
  const reader = { read: vi.fn().mockResolvedValueOnce({ done: false, value: new TextEncoder().encode('{"type":"reply","text":"Synthetic answer"}\n') }).mockResolvedValueOnce({ done: true }), releaseLock: vi.fn() };
  const response = { ok: true, body: { getReader: () => reader } };
  io.fetch.mockResolvedValue(response);
  const onEvent = vi.fn();
  await askMapAssistant({ turns: [], location: null, onEvent });
  expect(onEvent).toHaveBeenCalledWith({ type: "reply", text: "Synthetic answer" });
  expect(reader.releaseLock).toHaveBeenCalledOnce();
  expect(io.release).toHaveBeenCalledExactlyOnceWith(response);
  expect(vi.getTimerCount()).toBe(0);
});

it("releases a response rejected before a stream reader exists", async () => {
  const response = { ok: false, status: 403, body: null };
  io.fetch.mockResolvedValue(response);
  const onEvent = vi.fn();
  await askMapAssistant({ turns: [], location: null, onEvent });
  expect(onEvent).toHaveBeenCalledWith(expect.objectContaining({ type: "error" }));
  expect(io.release).toHaveBeenCalledExactlyOnceWith(response);
  expect(vi.getTimerCount()).toBe(0);
});

it("releases the reader and response after a stream failure without replaying the question", async () => {
  const reader = { read: vi.fn().mockRejectedValue(new Error("synthetic broken stream")), releaseLock: vi.fn() };
  const response = { ok: true, body: { getReader: () => reader } };
  io.fetch.mockResolvedValue(response);
  const onEvent = vi.fn();
  await askMapAssistant({ turns: [], location: null, onEvent });
  expect(onEvent).toHaveBeenCalledWith(expect.objectContaining({ type: "error" }));
  expect(io.fetch).toHaveBeenCalledOnce();
  expect(reader.releaseLock).toHaveBeenCalledOnce();
  expect(io.release).toHaveBeenCalledExactlyOnceWith(response);
  expect(vi.getTimerCount()).toBe(0);
});
