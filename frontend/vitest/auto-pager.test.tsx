// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { AutoPager, pageWindow } from "../packages/ui/src/pager";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("pageWindow", () => {
  it("clamps pages and computes the visible slice", () => {
    expect(pageWindow(23, 7, 0)).toEqual({ page: 0, pages: 4, start: 0, end: 7 });
    expect(pageWindow(23, 7, 3)).toEqual({ page: 3, pages: 4, start: 21, end: 23 });
    expect(pageWindow(23, 7, 99).page).toBe(3);
    expect(pageWindow(0, 7, 2)).toEqual({ page: 0, pages: 1, start: 0, end: 0 });
  });
});

describe("AutoPager", () => {
  it("shows the first 7 items of a long list, pages through, and leaves short lists alone", async () => {
    document.body.innerHTML = `<div id="app"></div>
      <ul class="ui-list" id="long">${Array.from({ length: 16 }, (_, i) => `<li>Item ${i + 1}</li>`).join("")}</ul>
      <ul class="ui-list" id="short"><li>A</li><li>B</li></ul>
      <div data-no-paginate><ul class="ui-list" id="optout">${"<li>x</li>".repeat(12)}</ul></div>`;
    Element.prototype.scrollIntoView = () => undefined;
    const root = createRoot(document.getElementById("app")!);
    await act(async () => { root.render(<AutoPager pageSize={7} />); });
    const visible = (id: string) => Array.from(document.querySelectorAll<HTMLElement>(`#${id} > li`)).filter((li) => li.style.display !== "none").length;
    expect(visible("long")).toBe(7);
    expect(visible("short")).toBe(2);
    expect(visible("optout")).toBe(12);
    const nav = document.querySelector<HTMLElement>("#long + nav[data-ui-pager]")!;
    expect(nav.textContent).toContain("1–7 of 16");
    const [prev, , next, toggle] = Array.from(nav.children) as HTMLButtonElement[];
    expect(prev.disabled).toBe(true);
    await act(async () => { next.click(); });
    expect(nav.textContent).toContain("8–14 of 16");
    await act(async () => { next.click(); });
    expect(visible("long")).toBe(2);
    expect(next.disabled).toBe(true);
    await act(async () => { toggle.click(); });
    expect(visible("long")).toBe(16);
    await act(async () => { root.unmount(); });
    expect(document.querySelector("nav[data-ui-pager]")).toBeNull();
    expect(visible("long")).toBe(16);
  });
});
