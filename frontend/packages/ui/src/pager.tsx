"use client";

import { useEffect } from "react";

/**
 * Client-side pagination for long server-rendered lists: every matching list
 * (default: `ul.ui-list`, `ol.ui-list`, table bodies) with more than
 * `pageSize` direct items shows the first `pageSize` and a pager below it.
 *
 * Progressive enhancement: without JavaScript every item stays visible, and
 * nothing is re-fetched (the server's own limits still apply). Opt a list out
 * with `data-no-paginate` on it or an ancestor. Lists that re-render (live
 * refresh) keep their page; a #hash pointing into a later page opens that page.
 */
export type AutoPagerProps = { pageSize?: number; selector?: string; root?: string };

type PagerState = { page: number; all: boolean; nav: HTMLElement; anchor: Element };

const PAGER_ATTR = "data-ui-pager";

function itemsOf(list: HTMLElement): HTMLElement[] {
  return Array.from(list.children).filter((child): child is HTMLElement => child instanceof HTMLElement && !child.hasAttribute(PAGER_ATTR) && child.tagName !== "TEMPLATE");
}

function setVisible(item: HTMLElement, visible: boolean) {
  if (visible) {
    if (item.dataset.uiPaged) { item.style.removeProperty("display"); delete item.dataset.uiPaged; }
  } else if (!item.dataset.uiPaged) {
    item.dataset.uiPaged = "1";
    item.style.setProperty("display", "none");
  }
}

export function pageWindow(total: number, pageSize: number, page: number): { page: number; pages: number; start: number; end: number } {
  const size = Math.max(1, Math.floor(pageSize));
  const pages = Math.max(1, Math.ceil(total / size));
  const current = Math.min(Math.max(0, Math.floor(page)), pages - 1);
  const start = current * size;
  return { page: current, pages, start, end: Math.min(total, start + size) };
}

export function AutoPager({ pageSize = 7, selector = "ul.ui-list, ol.ui-list, table tbody", root = "body" }: AutoPagerProps) {
  useEffect(() => {
    const states = new WeakMap<HTMLElement, PagerState>();
    const tracked = new Set<HTMLElement>();
    let frame = 0;
    let hashHandled = false;

    const render = (list: HTMLElement, state: PagerState) => {
      const items = itemsOf(list);
      const view = pageWindow(items.length, pageSize, state.page);
      state.page = view.page;
      items.forEach((item, index) => setVisible(item, state.all || (index >= view.start && index < view.end)));
      const [prev, status, next, toggle] = Array.from(state.nav.children) as HTMLButtonElement[];
      prev.disabled = state.all || view.page === 0;
      next.disabled = state.all || view.page >= view.pages - 1;
      prev.hidden = next.hidden = state.all;
      status.textContent = state.all ? `All ${items.length}` : `${view.start + 1}–${view.end} of ${items.length}`;
      toggle.textContent = state.all ? `Show ${pageSize} at a time` : "Show all";
    };

    const makeNav = (list: HTMLElement): HTMLElement => {
      const nav = document.createElement("nav");
      nav.setAttribute(PAGER_ATTR, "");
      nav.className = "ui-pager";
      nav.setAttribute("aria-label", "Pages");
      const button = (text: string, label: string) => {
        const el = document.createElement("button");
        el.type = "button"; el.className = "ui-pager__button"; el.textContent = text; el.setAttribute("aria-label", label);
        return el;
      };
      const prev = button("‹ Previous", "Previous page");
      const status = document.createElement("span");
      status.className = "ui-pager__status"; status.setAttribute("aria-live", "polite");
      const next = button("Next ›", "Next page");
      const toggle = button("Show all", "Show every item");
      toggle.classList.add("ui-pager__toggle");
      nav.append(prev, status, next, toggle);
      const move = (change: (state: PagerState) => void) => {
        const state = states.get(list);
        if (!state) return;
        change(state);
        render(list, state);
        state.anchor.scrollIntoView({ block: "nearest" });
      };
      prev.addEventListener("click", () => move((s) => { s.page -= 1; }));
      next.addEventListener("click", () => move((s) => { s.page += 1; }));
      toggle.addEventListener("click", () => move((s) => { s.all = !s.all; }));
      return nav;
    };

    const scan = () => {
      const scope = document.querySelector(root) ?? document.body;
      for (const list of Array.from(tracked)) {
        if (!list.isConnected) { states.get(list)?.nav.remove(); tracked.delete(list); }
      }
      scope.querySelectorAll<HTMLElement>(selector).forEach((list) => {
        if (list.closest("[data-no-paginate]")) return;
        const items = itemsOf(list);
        let state = states.get(list);
        if (items.length <= pageSize) {
          if (state) { state.nav.remove(); items.forEach((item) => setVisible(item, true)); states.delete(list); tracked.delete(list); }
          return;
        }
        if (!state) {
          const anchor = list.tagName === "TBODY" ? (list.closest(".ui-table-wrap, .table-wrap") ?? list.closest("table") ?? list) : list;
          state = { page: 0, all: false, nav: makeNav(list), anchor };
          states.set(list, state);
          tracked.add(list);
        }
        if (state.anchor.nextElementSibling !== state.nav) state.anchor.after(state.nav);
        if (!hashHandled && location.hash.length > 1) {
          const target = document.getElementById(decodeURIComponent(location.hash.slice(1)));
          const index = target ? items.findIndex((item) => item === target || item.contains(target)) : -1;
          if (index >= 0) { state.page = Math.floor(index / pageSize); hashHandled = true; }
        }
        render(list, state);
      });
    };

    const observer = new MutationObserver((records) => {
      // Ignore our own pager/visibility changes.
      if (records.every((r) => (r.target instanceof HTMLElement && (r.target.hasAttribute(PAGER_ATTR) || r.target.closest(`[${PAGER_ATTR}]`))) || (r.type === "childList" && Array.from(r.addedNodes).concat(Array.from(r.removedNodes)).every((n) => n instanceof HTMLElement && n.hasAttribute(PAGER_ATTR))))) return;
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; scan(); });
    });
    scan();
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
      for (const list of tracked) { states.get(list)?.nav.remove(); itemsOf(list).forEach((item) => setVisible(item, true)); }
    };
  }, [pageSize, selector, root]);
  return null;
}
