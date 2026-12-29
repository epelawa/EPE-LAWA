// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import LiveVideoFrame from "../apps/main/components/live-video-frame";
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement, root: Root;
let current: Element | null;
const lock = vi.fn(), unlock = vi.fn();
beforeEach(() => {
  host = document.createElement("div"); document.body.append(host); root = createRoot(host); current = null;
  lock.mockReset().mockResolvedValue(undefined); unlock.mockReset();
  Object.defineProperty(document, "fullscreenElement", { configurable: true, get: () => current });
  Object.defineProperty(screen, "orientation", { configurable: true, value: { lock, unlock } });
  Object.defineProperty(HTMLElement.prototype, "requestFullscreen", { configurable: true, value: vi.fn(async function(this: HTMLElement) { current = this; document.dispatchEvent(new Event("fullscreenchange")); }) });
  Object.defineProperty(document, "exitFullscreen", { configurable: true, value: vi.fn(async () => { current = null; document.dispatchEvent(new Event("fullscreenchange")); }) });
  act(() => root.render(<LiveVideoFrame><video data-testid="live-track" /></LiveVideoFrame>));
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.restoreAllMocks(); });
const button = (label: string) => [...host.querySelectorAll("button")].find((b) => b.textContent === label)!;
async function click(label: string) { await act(async () => { button(label).click(); }); }

it("enters portrait and landscape fullscreen without remounting the media", async () => {
  const media = host.querySelector("video");
  await click("Portrait fullscreen");
  expect(lock).toHaveBeenLastCalledWith("portrait");
  expect(button("Portrait fullscreen").getAttribute("aria-pressed")).toBe("true");
  await click("Landscape fullscreen");
  expect(lock).toHaveBeenLastCalledWith("landscape");
  expect(host.querySelector("video")).toBe(media);
});
it("rotates through four positions without replacing the video or requesting device permissions", async () => {
  const media = host.querySelector("video");
  for (const angle of [90, 180, 270, 0]) { await click("Rotate"); expect(host.querySelector("[data-rotation]")?.getAttribute("data-rotation")).toBe(String(angle)); }
  expect(host.querySelector("video")).toBe(media); expect(lock).not.toHaveBeenCalled();
});
it("releases an orientation lock on Escape/system exit", async () => {
  await click("Landscape fullscreen"); await click("Exit fullscreen");
  expect(unlock).toHaveBeenCalledOnce(); expect(button("Landscape fullscreen").getAttribute("aria-pressed")).toBe("false");
});
it("cleans up the orientation lock on navigation/unmount", async () => {
  await click("Portrait fullscreen");
  act(() => root.render(<p>Different page</p>));
  expect(unlock).toHaveBeenCalledOnce();
});
it("honestly reports denied orientation lock and retains functional video rotation", async () => {
  lock.mockRejectedValue(new Error("not supported")); await click("Portrait fullscreen");
  expect(host.querySelector('[role="status"]')?.textContent).toContain("Rotate your device manually");
  await click("Rotate"); expect(host.querySelector("[data-rotation]")?.getAttribute("data-rotation")).toBe("90");
});
it("handles a refused fullscreen request without claiming success", async () => {
  vi.mocked(HTMLElement.prototype.requestFullscreen).mockRejectedValue(new Error("denied")); await click("Landscape fullscreen");
  expect(host.querySelector('[role="status"]')?.textContent).toContain("Fullscreen could not open"); expect(lock).not.toHaveBeenCalled();
});
it("falls back to iPhone native video fullscreen", async () => {
  Object.defineProperty(HTMLElement.prototype, "requestFullscreen", { configurable: true, value: undefined });
  const native = vi.fn(); (host.querySelector("video") as HTMLVideoElement & { webkitEnterFullscreen: () => void }).webkitEnterFullscreen = native;
  await click("Portrait fullscreen"); expect(native).toHaveBeenCalledOnce();
});
it("does not offer controls on an idle poster", () => {
  act(() => root.render(<LiveVideoFrame enabled={false}><span>Off air</span></LiveVideoFrame>)); expect(host.querySelector("button")).toBeNull();
});
