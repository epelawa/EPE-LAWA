"use client";

import { useActionState, useState } from "react";
import { completeVerifiedMemberHandle, type AuthState } from "../auth/actions";
import { LiveHint, useHandleAvailability } from "../auth/live-fields";
import { nameHint } from "../../lib/live-validation";

const initial: AuthState = { status: "idle", message: "" };

/**
 * The last step of profile setup now lives inside `/dashboard` itself. There
 * is no separate "you're signed in" route to park a member on. Name and handle
 * are checked live (the handle against the member database) and the server
 * repeats every check before saving.
 */
export default function HandleCompletionForm({ initialHandle = "", initialDisplayName = "", nextPath = "/dashboard", note }: { initialHandle?: string; initialDisplayName?: string; nextPath?: string; note?: string }) {
  const [state, action, pending] = useActionState(completeVerifiedMemberHandle, initial);
  const [displayName, setDisplayName] = useState(state.values?.displayName ?? initialDisplayName);
  const [handle, setHandle] = useState(state.values?.handle ?? initialHandle);
  const live = useHandleAvailability(handle);
  const name = nameHint(displayName);
  const blocked = !displayName.trim() || name?.tone === "error" || live.state === "taken" || live.state === "invalid" || live.state === "unavailable" || live.state === "checking";
  const serverField = state.status === "error" ? state.fieldErrors : undefined;
  return (
    <form action={action} className="auth-form" aria-busy={pending}>
      <input type="hidden" name="next" value={nextPath} />
      <div className="auth-field">
        <label htmlFor="dashboard-display-name">Your name</label>
        <input
          id="dashboard-display-name"
          name="displayName"
          autoComplete="name"
          placeholder="Your name"
          maxLength={60}
          value={displayName}
          onChange={(event) => setDisplayName(event.target.value)}
          required
          aria-invalid={name?.tone === "error" || Boolean(serverField?.displayName) || undefined}
          aria-describedby="dashboard-display-name-help"
        />
        <LiveHint id="dashboard-display-name-help" hint={serverField?.displayName ? { tone: "error", message: serverField.displayName } : name} fallback="Shown beside your posts and on your member profile." />
      </div>
      <div className="auth-field">
        <label htmlFor="dashboard-handle">Choose a public handle</label>
        <input
          id="dashboard-handle"
          name="handle"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="your_handle"
          minLength={3}
          maxLength={24}
          pattern="[a-zA-Z0-9_]{3,24}"
          value={handle}
          onChange={(event) => setHandle(event.target.value.replace(/\s+/g, "_"))}
          required
          aria-invalid={live.state === "taken" || live.state === "invalid" || Boolean(serverField?.handle) || undefined}
          aria-describedby="dashboard-handle-help"
        />
        <LiveHint id="dashboard-handle-help" hint={serverField?.handle && live.state !== "available" ? { tone: "error", message: serverField.handle } : live.hint} fallback="3–24 letters, numbers or underscores." />
      </div>
      {note && live.state !== "available" ? <p className="auth-feedback">{note}</p> : null}
      {state.status === "error" && !serverField ? <p className="auth-feedback auth-error" role="alert">{state.message}</p> : null}
      <button className="auth-submit" type="submit" disabled={pending || blocked}>
        {pending ? "Saving profile…" : live.state === "checking" ? "Checking handle…" : "Finish member profile"}
      </button>
    </form>
  );
}
