// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({ play: vi.fn(), close: vi.fn() }));
vi.mock("../apps/main/lib/whep", () => ({ whepPlay: mock.play, WhepNotStarted: class extends Error {} }));
import WhepPlayer from "../apps/main/components/whep-player";
let root: Root, box: HTMLDivElement, shown = true;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  box = document.createElement("div"); document.body.appendChild(box); root = createRoot(box); shown = true;
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => shown ? "visible" : "hidden" });
  mock.close.mockReset(); mock.play.mockReset().mockResolvedValue({ close: mock.close, pc: { connectionState: "connected", addEventListener: vi.fn() } });
});
afterEach(async () => { await act(async () => root.unmount()); box.remove(); vi.restoreAllMocks(); });
const render = () => act(async () => { root.render(<WhepPlayer title="Synthetic live" url="https://customer-synthetic.cloudflarestream.com/synthetic/webRTC/play" />); });
it("closes the delivery session on native pause, then requires an explicit resume", async () => {
  await render(); expect(mock.play).toHaveBeenCalledTimes(1);
  await act(async () => box.querySelector("video")!.dispatchEvent(new Event("pause")));
  expect(mock.close).toHaveBeenCalledTimes(1); expect(box.textContent).toContain("No live video is being received");
  await act(async () => Array.from(box.querySelectorAll("button")).find((b) => b.textContent === "Resume live video")!.click());
  expect(mock.play).toHaveBeenCalledTimes(2);
});
it("releases immediately on tab hide and does not auto-resume on return", async () => {
  await render();
  await act(async () => { shown = false; document.dispatchEvent(new Event("visibilitychange")); });
  expect(mock.close).toHaveBeenCalledTimes(1);
  await act(async () => { shown = true; document.dispatchEvent(new Event("visibilitychange")); });
  expect(mock.play).toHaveBeenCalledTimes(1);
});
it("does not open a session on initial hidden mount", async () => { shown = false; await render(); expect(mock.play).not.toHaveBeenCalled(); });
it("closes a late connection that resolves after unmount", async () => {
  let resolve!: (value: unknown) => void;
  mock.play.mockImplementation(() => new Promise((done) => { resolve = done; }));
  await render(); await act(async () => { root.render(null); });
  await act(async () => { resolve({ close: mock.close }); }); expect(mock.close).toHaveBeenCalledTimes(1);
});
