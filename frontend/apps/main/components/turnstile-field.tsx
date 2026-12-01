"use client";

import { useEffect, useRef, useState } from "react";
import type { TurnstileAction } from "../lib/turnstile-actions";

declare global {
  interface Window {
    turnstile?: {
      render: (container: HTMLElement, options: Record<string, unknown>) => string | undefined;
      reset: (widgetId?: string) => void;
      remove: (widgetId?: string) => void;
    };
  }
}

const TURNSTILE_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

/**
 * Loads Cloudflare's script once, only on pages that actually show a widget
 * (it used to load on every page, costing every visitor a third-party
 * download). The CSP's 'strict-dynamic' trusts scripts added by the app's own
 * nonced scripts; the page nonce is copied across as well.
 */
export function loadTurnstileScript(doc: Document = document): void {
  if (doc.querySelector(`script[src="${TURNSTILE_SRC}"]`)) return;
  const script = doc.createElement("script");
  script.src = TURNSTILE_SRC;
  script.async = true;
  script.defer = true;
  const nonce = (doc.querySelector("script[nonce]") as HTMLScriptElement | null)?.nonce;
  if (nonce) script.nonce = nonce;
  doc.head.appendChild(script);
}

/**
 * Renders the Turnstile widget (explicit rendering) inside a form and mirrors
 * the token into a hidden `cf-turnstile-response` input for the server action.
 *
 * - `action` must equal what the server handler expects (lib/turnstile-actions.ts).
 * - Tokens are single-use: pass the form's result as `resetOn` and the widget
 *   resets after every submission, so a retry gets a fresh token.
 * - With no configured site key it renders nothing.
 */
export default function TurnstileField({ compact, action, resetOn }: { compact?: boolean; action: TurnstileAction; resetOn?: unknown }) {
  const container = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | undefined>(undefined);
  const [token, setToken] = useState("");
  const [state, setState] = useState<"pending" | "ready" | "expired" | "error">("pending");
  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim();

  useEffect(() => {
    const target = container.current;
    if (!target || !siteKey) return;
    let dismissed = false;
    loadTurnstileScript();
    const started = Date.now();
    const poll = window.setInterval(() => {
      if (dismissed) return;
      if (!window.turnstile) {
        if (Date.now() - started > 20_000) { window.clearInterval(poll); setState("error"); }
        return;
      }
      window.clearInterval(poll);
      widgetId.current = window.turnstile.render(target, {
        sitekey: siteKey,
        action,
        theme: "light",
        size: compact ? "compact" : "flexible",
        "response-field": false,
        callback: (value: string) => { setToken(value); setState("ready"); },
        "expired-callback": () => { setToken(""); setState("expired"); },
        "timeout-callback": () => { setToken(""); setState("expired"); },
        "error-callback": () => { setToken(""); setState("error"); },
      }) ?? undefined;
    }, 300);
    return () => {
      dismissed = true;
      window.clearInterval(poll);
      if (widgetId.current && window.turnstile) {
        try { window.turnstile.remove(widgetId.current); } catch { /* already gone */ }
      }
      widgetId.current = undefined;
    };
  }, [compact, action, siteKey]);

  // A new form result means the token was sent (and spent at siteverify).
  const firstResult = useRef(true);
  useEffect(() => {
    if (firstResult.current) { firstResult.current = false; return; }
    if (!widgetId.current || !window.turnstile) return;
    setToken("");
    setState("pending");
    try { window.turnstile.reset(widgetId.current); } catch { /* widget re-renders on next mount */ }
  }, [resetOn]);

  if (!siteKey) return null;
  return (
    <div className="ui-stack-sm turnstile-field">
      <div ref={container} />
      <input type="hidden" name="cf-turnstile-response" value={token} />
      {state === "expired" ? <p role="status">The verification expired — it is refreshing; send again once it shows a tick.</p> : null}
      {state === "error" ? <p role="status">Verification could not load. Refresh the page to try again.</p> : null}
    </div>
  );
}
