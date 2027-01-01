// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import MapPlaceTools from "../apps/main/app/map/map-place-tools";
import { SAVED_MAP_PLACES_KEY } from "../apps/main/lib/map-workspace";
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement, root: Root;
const onSelect = vi.fn(), onRoute = vi.fn(), onClearRoute = vi.fn();
const place = { name: "Chosen point", lat: 6.58, lng: 3.98 };
function render(selected: typeof place | null = place) { act(() => root.render(<MapPlaceTools selected={selected} onSelect={onSelect} onRoute={onRoute} onClearRoute={onClearRoute} />)); }
function click(text: string) { const b = [...host.querySelectorAll("button")].find((b) => b.textContent?.startsWith(text)); expect(b).toBeTruthy(); act(() => b!.click()); }
beforeEach(() => { localStorage.clear(); vi.clearAllMocks(); host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); vi.restoreAllMocks(); });
it("starts with no suggested questions or automatic network/location request", () => {
  render(null); expect(host.querySelector("form")).toBeNull(); expect(host.textContent).not.toMatch(/Try asking|cool things/); expect(onRoute).not.toHaveBeenCalled(); expect(onSelect).not.toHaveBeenCalled();
});
it("uses Route here explicitly and never routes on selection/render", () => { render(); expect(onRoute).not.toHaveBeenCalled(); click("Route here"); expect(onRoute).toHaveBeenCalledExactlyOnceWith(place); });
it("saves and recalls a chosen point locally", () => {
  render(); click("Save place"); expect(JSON.parse(localStorage.getItem(SAVED_MAP_PLACES_KEY)!)).toEqual([place]);
  click("Chosen point"); expect(onSelect).toHaveBeenCalledExactlyOnceWith(place);
  click("Remove"); expect(localStorage.getItem(SAVED_MAP_PLACES_KEY)).toBe("[]");
});
it("reports persistence failure instead of claiming a save succeeded", () => {
  render(); vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("quota"); }); click("Save place");
  expect(host.querySelector('[role="status"]')?.textContent).toContain("could not save"); expect(host.textContent).toContain("No saved places yet");
});
it("exposes labelled coordinate fields and explicit route clearing", () => {
  render(null); click("Places & coordinates"); const form = host.querySelector("form")!;
  expect(form.getAttribute("aria-label")).toBe("Select map coordinates");
  expect([...form.querySelectorAll("label")].map((l) => l.textContent)).toEqual(["Place name", "Latitude", "Longitude"]);
  act(() => form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(onSelect).not.toHaveBeenCalled(); expect(host.textContent).toContain("Enter valid latitude");
  click("Clear destination"); expect(onClearRoute).toHaveBeenCalledOnce();
});
