// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import LiveVideoFrame from "../apps/main/components/live-video-frame";
import { StudioIconButton } from "../apps/admin/app/(protected)/live/studio-controls";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
let current: Element | null;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  current = null;
  Object.defineProperty(document, "fullscreenElement", { configurable: true, get: () => current });
  Object.defineProperty(HTMLElement.prototype, "requestFullscreen", { configurable: true, value: vi.fn(async function (this: HTMLElement) { current = this; document.dispatchEvent(new Event("fullscreenchange")); }) });
  Object.defineProperty(document, "exitFullscreen", { configurable: true, value: vi.fn(async () => { current = null; document.dispatchEvent(new Event("fullscreenchange")); }) });
  Object.defineProperty(screen, "orientation", { configurable: true, value: { lock: vi.fn().mockResolvedValue(undefined), unlock: vi.fn() } });
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

async function click(label: string) {
  const button = [...host.querySelectorAll("button")].find((item) => item.getAttribute("aria-label") === label);
  expect(button).toBeDefined();
  await act(async () => { button!.click(); });
}

it("keeps the fullscreen End action inside the frame and hides it after exit", async () => {
  act(() => root.render(<LiveVideoFrame fullscreenControls={<button type="button">End broadcast</button>}><video /></LiveVideoFrame>));
  expect(host.textContent).not.toContain("End broadcast");
  await click("Enter landscape fullscreen");
  expect(host.textContent).toContain("End broadcast");
  await click("Exit fullscreen");
  expect(host.textContent).not.toContain("End broadcast");
});

it("keeps icon-button accessible names and hidden text for assistive technology", () => {
  act(() => root.render(<StudioIconButton label="End broadcast" icon="stop" />));
  const button = host.querySelector("button")!;
  expect(button.getAttribute("aria-label")).toBe("End broadcast");
  expect(button.textContent).toBe("End broadcast");
  expect(button.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
});
