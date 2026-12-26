"use client";

import { useEffect, useRef, useState } from "react";
import { checkHandleAvailability } from "./actions";
import { handleFormatHint, passwordStrength, type Hint } from "../../lib/live-validation";

/** One line under a field, coloured by tone, announced politely. */
export function LiveHint({ id, hint, fallback }: { id: string; hint: Hint | null; fallback?: string }) {
  if (!hint) return fallback ? <small id={id}>{fallback}</small> : <small id={id} hidden />;
  return (
    <small id={id} className={`auth-live auth-live--${hint.tone}`} role={hint.tone === "error" ? "alert" : "status"} aria-live="polite">
      <span aria-hidden="true">{hint.tone === "ok" ? "✓ " : hint.tone === "error" ? "✕ " : "ℹ "}</span>
      {hint.message}
    </small>
  );
}

export type HandleState = "idle" | "invalid" | "checking" | "available" | "taken" | "unavailable";

/** Debounced live lookup of a handle against the member database. */
export function useHandleAvailability(raw: string, delay = 450): { state: HandleState; hint: Hint | null } {
  const [state, setState] = useState<HandleState>("idle");
  const latest = useRef("");
  const handle = raw.trim().toLowerCase();
  const formatHint = handleFormatHint(handle);
  useEffect(() => {
    latest.current = handle;
    if (!handle) { setState("idle"); return; }
    if (formatHint) { setState("invalid"); return; }
    setState("checking");
    const timer = window.setTimeout(async () => {
      try {
        const result = await checkHandleAvailability(handle);
        if (latest.current === handle) setState(result);
      } catch {
        if (latest.current === handle) setState("unavailable");
      }
    }, delay);
    return () => window.clearTimeout(timer);
  }, [handle, formatHint, delay]);
  const hint: Hint | null = formatHint
    ?? (state === "checking" ? { tone: "info", message: `Checking @${handle}…` }
      : state === "available" ? { tone: "ok", message: `@${handle} is available.` }
      : state === "taken" ? { tone: "error", message: `@${handle} is already taken. Try another.` }
      : state === "unavailable" ? { tone: "error", message: "That handle can’t be used. Try another." }
      : null);
  return { state, hint };
}

/** Strength bar + checklist + plain-language verdict. */
export function PasswordStrengthMeter({ id, password, context }: { id: string; password: string; context?: { email?: string; handle?: string; name?: string } }) {
  const strength = passwordStrength(password, context);
  return (
    <div id={id} className="auth-strength" data-score={strength.score} aria-live="polite">
      {password ? (
        <>
          <div className="auth-strength__bar" aria-hidden="true"><span style={{ width: `${Math.max(1, strength.score) * 25}%` }} /></div>
          <p className="auth-strength__label">{strength.label}{strength.problem ? ` · ${strength.problem}` : ""}</p>
        </>
      ) : null}
      <ul className="auth-strength__checks">
        {strength.checks.filter((check) => check.id !== "case").map((check) => (
          <li key={check.id} data-ok={check.ok || undefined}><span aria-hidden="true">{check.ok ? "✓" : "○"}</span> {check.label}<span className="auth-visually-hidden">{check.ok ? " (done)" : " (missing)"}</span></li>
        ))}
      </ul>
      <p className="auth-strength__label">Strength hints are not a breach check. On submit, the breach-list service receives only a short hash prefix, not your password.</p>
    </div>
  );
}
