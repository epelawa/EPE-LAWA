"use client";

import { useActionState } from "react";
import { buttonClassName } from "@epelawa/ui";
import { signInAdmin, type LoginState } from "../../lib/login-actions";
import { startAdminGoogleSignIn } from "../../lib/google-login-actions";
import HumanCheck from "../../../main/components/human-check";

const initialState: LoginState = {};

export default function LoginForm({ nextPath }: { nextPath: string }) {
  const [state, action, pending] = useActionState(signInAdmin, initialState);

  return <form action={action} className="admin-login__form">
    <input type="hidden" name="next" value={nextPath} />
    {/* Submits only the hidden "next" field to the Google action; formNoValidate skips the email/password rules. */}
    <button className={`${buttonClassName("secondary")} admin-login__google`} type="submit" formAction={startAdminGoogleSignIn} formNoValidate disabled={pending}>
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
        <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5a5.6 5.6 0 0 1-2.4 3.7v3h3.9c2.3-2.1 3.5-5.2 3.5-8.8Z" />
        <path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24Z" />
        <path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6h-4a12 12 0 0 0 0 10.8l4-3.1Z" />
        <path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.9 3.6-4.9 6.7-4.9Z" />
      </svg>
      <span>Continue with Google</span>
    </button>
    <p className="admin-login__divider" aria-hidden="true"><span>or use your email</span></p>
    <div className="ui-field">
      <label className="field__label" htmlFor="email">Email</label>
      <input className="field__control" type="email" id="email" name="email" autoComplete="username" required maxLength={254} />
    </div>
    <div className="ui-field">
      <label className="field__label" htmlFor="password">Password</label>
      <input className="field__control" type="password" id="password" name="password" autoComplete="current-password" required maxLength={1024} />
    </div>
    <HumanCheck compact purpose="signin" action="staff_signin" resetOn={state} />
    {state.error ? <div className="ui-notice ui-notice--danger" role="alert">{state.error}</div> : null}
    <div className="ui-actions" style={{ marginTop: 0 }}>
      <button className={buttonClassName("primary")} type="submit" disabled={pending} aria-busy={pending}>{pending && <span className="ep-btn__spinner" aria-hidden="true" />}{pending ? "Signing in…" : "Sign in"}</button>
    </div>
  </form>;
}
