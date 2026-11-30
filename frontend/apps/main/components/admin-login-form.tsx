"use client";

import { useActionState, useState } from "react";
import { signInAdmin, type LoginState } from "../../admin/lib/login-actions";
import { startAdminGoogleSignIn } from "../../admin/lib/google-login-actions";
import HumanCheck from "./human-check";

const initialState: LoginState = {};

function StaffPasswordField() {
  const [visible, setVisible] = useState(false);
  return (
    <div className="auth-password-control">
      <input
        className="auth-input"
        type={visible ? "text" : "password"}
        id="admin-login-password"
        name="password"
        autoComplete="current-password"
        placeholder="Enter your password"
        required
        maxLength={1024}
      />
      <button
        className="auth-password-toggle"
        type="button"
        aria-label={visible ? "Hide password" : "Show password"}
        aria-pressed={visible}
        aria-controls="admin-login-password"
        onClick={() => setVisible((current) => !current)}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M2.2 12s3.4-6.6 9.8-6.6 9.8 6.6 9.8 6.6-3.4 6.6-9.8 6.6S2.2 12 2.2 12Z" />
          {visible ? <path d="m4 4 16 16M10.6 10.6a2 2 0 0 0 2.8 2.8" /> : <circle cx="12" cy="12" r="2.7" />}
        </svg>
      </button>
    </div>
  );
}

export default function AdminLoginForm({ nextPath }: { nextPath: string }) {
  const [state, action, pending] = useActionState(signInAdmin, initialState);

  return (
    <form action={action} className="auth-form admin-login__form" aria-busy={pending} draggable={false} onDragStart={(event) => event.preventDefault()}>
      <input type="hidden" name="next" value={nextPath} />
      <div className="auth-provider">
        {/* Submits only the hidden "next" field to the Google action; noValidate skips the email/password rules. */}
        <button className="auth-provider__button" type="submit" formAction={startAdminGoogleSignIn} formNoValidate disabled={pending}>
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
            <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5a5.6 5.6 0 0 1-2.4 3.7v3h3.9c2.3-2.1 3.5-5.2 3.5-8.8Z" />
            <path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24Z" />
            <path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6h-4a12 12 0 0 0 0 10.8l4-3.1Z" />
            <path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.9 3.6-4.9 6.7-4.9Z" />
          </svg>
          <span>Continue with Google</span>
        </button>
        <p className="auth-divider" aria-hidden="true"><span>or</span></p>
      </div>
      <div className="auth-field">
        <label htmlFor="admin-login-email">Email address</label>
        <input className="auth-input" type="email" id="admin-login-email" name="email" autoComplete="username" placeholder="name@example.com" required maxLength={254} />
      </div>
      <div className="auth-field">
        <label htmlFor="admin-login-password">Password</label>
        <StaffPasswordField />
      </div>
      <HumanCheck compact purpose="signin" action="staff_signin" resetOn={state} />
      {state.error ? <p className="auth-feedback auth-error" role="alert">{state.error}</p> : null}
      <button className="auth-submit" type="submit" disabled={pending}>{pending ? "Signing in…" : "Sign in"}</button>
    </form>
  );
}
