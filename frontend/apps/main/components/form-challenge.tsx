"use client";

import { useEffect, useRef, useState } from "react";
import type { ChallengeAction } from "../lib/form-challenge";

type Turnstile = {
  render: (node: HTMLElement, options: { sitekey: string; action: string; size: "compact"; callback: (token: string) => void; "expired-callback": () => void; "error-callback": () => void; "response-field": boolean }) => string;
  remove: (id: string) => void;
};
declare global { interface Window { turnstile?: Turnstile } }
let loading: Promise<Turnstile> | null = null;
function load(): Promise<Turnstile> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (loading) return loading;
  loading = new Promise<Turnstile>((resolve, reject) => {
    const script = document.createElement("script");
    const finish = (error?: Error) => {
      clearTimeout(timer); script.onload = null; script.onerror = null;
      if (!error && window.turnstile) resolve(window.turnstile);
      else { script.remove(); reject(error ?? new Error("verification unavailable")); }
    };
    const timer = setTimeout(() => finish(new Error("verification timeout")), 10_000);
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true; script.defer = true;
    script.onload = () => finish(); script.onerror = () => finish(new Error("verification unavailable"));
    document.head.appendChild(script);
  }).catch((error: unknown) => { loading = null; throw error; });
  return loading;
}

/** Mounted per submission attempt: a used or expired token is never silently recycled. */
export default function FormChallenge({ action, attempt }: { action: ChallengeAction; attempt: object }) {
  const box = useRef<HTMLDivElement>(null);
  const [token, setToken] = useState("");
  const [message, setMessage] = useState("");
  const [retry, setRetry] = useState(0);
  const sitekey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  useEffect(() => {
    setToken(""); setMessage("");
    if (!sitekey) return;
    let cancelled = false, widget: string | undefined, api: Turnstile | undefined;
    const timer = setTimeout(() => { if (!cancelled) setMessage("Security verification has not completed. Check your connection or retry."); }, 15_000);
    void load().then((service) => {
      if (cancelled || !box.current) return;
      api = service;
      widget = service.render(box.current, {
        sitekey, action, size: "compact", "response-field": false,
        callback: (value) => { if (!cancelled) { clearTimeout(timer); setToken(value); setMessage(""); } },
        "expired-callback": () => { if (!cancelled) { setToken(""); setMessage("Verification expired. Please retry before submitting."); } },
        "error-callback": () => { if (!cancelled) { setToken(""); setMessage("Security verification could not load. Please retry."); } },
      });
    }).catch(() => { if (!cancelled) setMessage("Security verification could not load. Please retry."); });
    return () => { cancelled = true; clearTimeout(timer); if (widget !== undefined) api?.remove(widget); };
  }, [sitekey, action, attempt, retry]);
  if (!sitekey) return process.env.NODE_ENV === "production" ? <p role="status">Security verification is unavailable. This form cannot send until it is restored.</p> : null;
  return <div className="ui-stack" aria-label="Security verification" style={{ minWidth: 0, maxWidth: "100%" }}>
    <div ref={box} />
    <input type="hidden" name="cf-turnstile-response" value={token} />
    {message ? <p role="status">{message}</p> : null}
    <button type="button" className="btn-secondary" onClick={() => setRetry((n) => n + 1)}>Retry security verification</button>
    <small>Cloudflare checks this request to help prevent automated spam. Do not include passwords in your message.</small>
  </div>;
}
