// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { VIDEO_DISPLAY_HTML, VIDEO_DISPLAY_SCRIPT } from "../apps/mobile/src/features/live/video-display";
import { studioHtml } from "../apps/mobile/src/features/admin/live/studio-page";
import { whepHtml } from "../apps/mobile/src/features/live/whep-page";
let active: Element | null;
const lock = vi.fn(), unlock = vi.fn();
beforeEach(() => {
  active = null; lock.mockReset().mockResolvedValue(undefined); unlock.mockReset();
  document.body.innerHTML = `<video id="v"></video>${VIDEO_DISPLAY_HTML}`;
  Object.defineProperty(document, "fullscreenElement", { configurable: true, get: () => active });
  Object.defineProperty(screen, "orientation", { configurable: true, value: { lock, unlock } });
  Object.defineProperty(document.documentElement, "requestFullscreen", { configurable: true, value: vi.fn(async () => { active = document.documentElement; document.dispatchEvent(new Event("fullscreenchange")); }) });
  Object.defineProperty(document, "exitFullscreen", { configurable: true, value: vi.fn(async () => { active = null; document.dispatchEvent(new Event("fullscreenchange")); }) });
});
afterEach(() => { window.dispatchEvent(new Event("pagehide")); vi.restoreAllMocks(); });
const flush = async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); };
it("both inline pages ship the same portrait/landscape and rotation controls", () => {
  for (const html of [studioHtml(), whepHtml("https://customer-synthetic.cloudflarestream.com/" + "a".repeat(32) + "/webRTC/play", true)]) {
    expect(html).toContain(VIDEO_DISPLAY_HTML); expect(html).toContain(VIDEO_DISPLAY_SCRIPT);
    const parsed = new DOMParser().parseFromString(html, "text/html");
    for (const script of parsed.querySelectorAll("script")) expect(() => new Function(script.textContent ?? "")).not.toThrow();
  }
});
it("rotates the same native video and releases its orientation lock", async () => {
  new Function(VIDEO_DISPLAY_SCRIPT)(); const video = document.getElementById("v")!;
  document.getElementById("display-portrait")!.click(); await flush(); expect(lock).toHaveBeenCalledWith("portrait");
  document.getElementById("display-rotate")!.click(); expect(video.style.transform).toContain("rotate(90deg)");
  expect(document.getElementById("v")).toBe(video);
  document.getElementById("display-exit")!.click(); await flush(); expect(unlock).toHaveBeenCalled();
});
it("does not pretend unsupported native orientation lock succeeded", async () => {
  lock.mockRejectedValue(new Error("unsupported")); new Function(VIDEO_DISPLAY_SCRIPT)();
  document.getElementById("display-landscape")!.click(); await flush();
  expect(document.getElementById("display-note")!.textContent).toContain("Rotate your device manually");
});
