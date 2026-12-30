// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import FormChallenge from "../apps/main/components/form-challenge";
let root: Root, host: HTMLDivElement;
let options: { callback: (token: string) => void; "expired-callback": () => void; "error-callback": () => void; action: string };
const remove = vi.fn(), render = vi.fn();
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "synthetic");
  render.mockReset().mockImplementation((_node, config) => { options = config; return "widget-id"; }); remove.mockReset();
  window.turnstile = { render, remove };
});
afterEach(async () => { await act(async () => root.unmount()); delete window.turnstile; host.remove(); vi.unstubAllEnvs(); });
const input = () => host.querySelector<HTMLInputElement>('input[name="cf-turnstile-response"]')!;
it("stores the solved token but clears expired/error tokens and removes the widget", async () => {
  await act(async () => root.render(<FormChallenge action="enquiry" attempt={{}} />));
  expect(options.action).toBe("enquiry"); expect(input().value).toBe("");
  await act(async () => options.callback("token")); expect(input().value).toBe("token");
  await act(async () => options["expired-callback"]()); expect(input().value).toBe(""); expect(host.textContent).toContain("expired");
  await act(async () => options.callback("replacement")); await act(async () => options["error-callback"]()); expect(input().value).toBe("");
  await act(async () => root.render(null)); expect(remove).toHaveBeenCalledWith("widget-id");
});
it("recreates verification after every server response and on manual retry", async () => {
  await act(async () => root.render(<FormChallenge action="support_find" attempt={{ status: "idle" }} />));
  await act(async () => options.callback("used-token"));
  await act(async () => root.render(<FormChallenge action="support_find" attempt={{ status: "error" }} />));
  expect(input().value).toBe(""); expect(remove).toHaveBeenCalledTimes(1); expect(render).toHaveBeenCalledTimes(2);
  await act(async () => host.querySelector("button")!.click()); expect(render).toHaveBeenCalledTimes(3);
});
it("explains missing deployment configuration rather than pretending verification succeeded", async () => {
  vi.stubEnv("NODE_ENV", "production"); vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "");
  await act(async () => root.render(<FormChallenge action="support_open" attempt={{}} />));
  expect(render).not.toHaveBeenCalled(); expect(host.textContent).toContain("cannot send");
});
