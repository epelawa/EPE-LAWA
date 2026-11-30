"use client";

import { startTransition, useActionState, useEffect, useRef, useState, type ClipboardEvent, type FormEvent, type KeyboardEvent } from "react";
import { useFormStatus } from "react-dom";
import { validateField, type FieldRules } from "@epelawa/ui";
import Link from "next/link";
import { LiveHint, PasswordStrengthMeter, useHandleAvailability } from "./live-fields";
import { emailHint, nameHint, nameProblem } from "../../lib/live-validation";
import { completePasswordReset, confirmEmailLink, requestPasswordReset, signIn, signInWithGoogle, signUp, updatePassword, verifyEmailOtp, verifyHandleBeforeContinue, type AuthState } from "./actions";
import { passwordProblem } from "../../lib/password-policy";
import HumanCheck from "../../components/human-check";

const initial: AuthState = { status: "idle", message: "" };

type StepFlow = {
  formRef: React.RefObject<HTMLFormElement | null>;
  step: number;
  enhanced: boolean;
  stepError: string;
  next: () => void;
  back: () => void;
  goTo: (target: number) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
};

const AUTH_RULES: Record<string, FieldRules> = {
  displayName: { required: true, maxLength: 60, message: "Enter your name (up to 60 characters)." },
  handle: { required: true, pattern: /^[a-zA-Z0-9_]{3,24}$/, message: "Use 3-24 letters, numbers or underscores." },
  email: { required: true, email: true, maxLength: 254 },
  password: { required: true, minLength: 10, maxLength: 128, message: "Use at least 10 characters." },
};

function useAuthSteps(totalSteps: number, validateHandle?: () => Promise<boolean>, finalSubmit?: (data: FormData) => void): StepFlow {
  const formRef = useRef<HTMLFormElement>(null);
  const [step, setStep] = useState(1);
  const [stepError, setStepError] = useState("");
  const [enhanced, setEnhanced] = useState(false);

  useEffect(() => setEnhanced(true), []);

  const focusStep = (target: number) => {
    window.requestAnimationFrame(() => {
      formRef.current
        ?.querySelector<HTMLInputElement>(`fieldset[data-step="${target}"] input:not(:disabled)`)
        ?.focus({ preventScroll: true });
    });
  };

  const next = async () => {
    if (!enhanced) return;
    const currentFieldset = formRef.current?.querySelector<HTMLFieldSetElement>(`fieldset[data-step="${step}"]`);
    const fields = Array.from(currentFieldset?.querySelectorAll<HTMLInputElement>("input") ?? []);
    for (const field of fields) {
      // validateField returns "" when valid, so chain with || (not ??).
      const error = validateField(field.value, AUTH_RULES[field.name])
        || (field.name === "displayName" ? nameProblem(field.value) : null)
        || (field.name === "password" && field.autocomplete === "new-password" ? passwordProblem(field.value) : null);
      if (error) {
        field.setAttribute("aria-invalid", "true");
        setStepError(error);
        return;
      }
    }
    if (step === 2 && validateHandle && !(await validateHandle())) return;
    setStepError("");
    const target = Math.min(step + 1, totalSteps);
    setStep(target);
    focusStep(target);
  };

  const back = () => {
    const target = Math.max(step - 1, 1);
    setStep(target);
    focusStep(target);
  };

  const goTo = (target: number) => {
    const bounded = Math.min(Math.max(target, 1), totalSteps);
    setStep(bounded);
    focusStep(bounded);
  };

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    if (!enhanced) return;
    event.preventDefault();
    if (step < totalSteps) { next(); return; }
    // Dispatch ourselves instead of letting React's form action run: React
    // resets an action form after every submit, which used to blank the name
    // and handle typed in earlier steps, so a corrected retry failed with
    // "Enter your name to create an account." even though the name was given.
    if (finalSubmit && formRef.current) {
      const data = new FormData(formRef.current);
      startTransition(() => finalSubmit(data));
    }
  };

  return { formRef, step, enhanced, stepError, next, back, goTo, onSubmit };
}

function StepProgress({ step, total, label }: { step: number; total: number; label: string }) {
  return (
    <div className="auth-progress" aria-live="polite" aria-atomic="true">
      <p className="auth-progress__label">Step {step} of {total} <span aria-hidden="true">·</span> {label}</p>
      <div
        className="auth-progress__track"
        role="progressbar"
        aria-label="Form progress"
        aria-valuemin={1}
        aria-valuemax={total}
        aria-valuenow={step}
        aria-valuetext={`Step ${step} of ${total}`}
      >
        <span style={{ width: `${(step / total) * 100}%` }} />
      </div>
    </div>
  );
}

function Feedback({ state }: { state: AuthState }) {
  if (state.status === "idle") return null;
  return (
    <p className={`auth-feedback ${state.status === "error" ? "auth-error" : "auth-notice"}`} role={state.status === "error" ? "alert" : "status"}>
      {state.message}
    </p>
  );
}

function ConfirmationPanel({ title, message, progress }: { title: string; message: string; progress?: string }) {
  return (
    <section className="auth-confirmation" aria-labelledby="auth-confirmation-title">
      {progress ? <p className="auth-confirmation__progress">{progress}</p> : null}
      <h2 id="auth-confirmation-title">{title}</h2>
      <p role="status" aria-live="polite">{message}</p>
    </section>
  );
}

function StepActions({
  enhanced,
  step,
  total,
  pending,
  submitLabel,
  pendingLabel,
  onNext,
  onBack,
}: {
  enhanced: boolean;
  step: number;
  total: number;
  pending: boolean;
  submitLabel: string;
  pendingLabel: string;
  onNext: () => void;
  onBack: () => void;
}) {
  return (
    <div className="auth-step-actions" data-step={step} data-total={total} data-enhanced={enhanced}>
      <button className="auth-step-back" type="button" onClick={onBack} disabled={!enhanced || pending}>Back</button>
      <button className="auth-step-continue" type="button" onClick={onNext} disabled={!enhanced || pending}>Continue</button>
      <button className="auth-submit" type="submit" disabled={pending || (enhanced && step < total)}>{pending ? pendingLabel : submitLabel}</button>
    </div>
  );
}

type PasswordFieldProps = {
  id: string;
  name: string;
  autoComplete: string;
  placeholder: string;
  minLength?: number;
  maxLength: number;
  required: boolean;
  describedBy?: string;
  invalid?: boolean;
  value?: string;
  onChange?: (event: React.ChangeEvent<HTMLInputElement>) => void;
};

function PasswordField({ id, name, autoComplete, placeholder, minLength, maxLength, required, describedBy, invalid, value, onChange }: PasswordFieldProps) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="auth-password-control">
      <input id={id} name={name} type={visible ? "text" : "password"} autoComplete={autoComplete} placeholder={placeholder} minLength={minLength} maxLength={maxLength} required={required} aria-describedby={describedBy} aria-invalid={invalid || undefined} {...(onChange ? { value: value ?? "", onChange } : {})} />
      <button className="auth-password-toggle" type="button" aria-label={visible ? "Hide password" : "Show password"} aria-pressed={visible} aria-controls={id} onClick={() => setVisible((current) => !current)}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M2.2 12s3.4-6.6 9.8-6.6 9.8 6.6 9.8 6.6-3.4 6.6-9.8 6.6S2.2 12 2.2 12Z" />
          {visible ? <path d="m4 4 16 16M10.6 10.6a2 2 0 0 0 2.8 2.8" /> : <circle cx="12" cy="12" r="2.7" />}
        </svg>
      </button>
    </div>
  );
}

function GoogleSignInButton() {
  const { pending } = useFormStatus();
  return (
    <div className="auth-provider">
      <button className="auth-provider__button" type="submit" formAction={signInWithGoogle} formNoValidate disabled={pending}>
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
          <path fill="#4285F4" d="M21.6 12.23c0-.72-.06-1.42-.18-2.09H12v3.96h5.37a4.6 4.6 0 0 1-1.99 3.02v2.47h3.22c1.89-1.74 3-4.3 3-7.36Z" />
          <path fill="#34A853" d="M12 22c2.7 0 4.97-.9 6.63-2.42l-3.22-2.47c-.9.6-2.05.96-3.41.96-2.62 0-4.84-1.77-5.64-4.15H3.03v2.55A10 10 0 0 0 12 22Z" />
          <path fill="#FBBC05" d="M6.36 13.92a6.02 6.02 0 0 1 0-3.84V7.53H3.03a10 10 0 0 0 0 8.94l3.33-2.55Z" />
          <path fill="#EA4335" d="M12 5.93c1.47 0 2.79.5 3.83 1.5l2.87-2.87C16.96 2.92 14.7 2 12 2a10 10 0 0 0-8.97 5.53l3.33 2.55C7.16 7.7 9.38 5.93 12 5.93Z" />
        </svg>
        <span>{pending ? "Connecting to Google…" : "Continue with Google"}</span>
      </button>
      <p className="auth-divider" aria-hidden="true"><span>or</span></p>
    </div>
  );
}

const OTP_DIGITS = 6;

function clock(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, "0")}`;
}

type OtpCardProps = {
  email?: string;
  message: string;
  resendIn?: number;
  expiresIn?: number;
  onChangeEmail?: () => void;
};

/**
 * Six single-digit boxes: type, paste or let the phone autofill the code; it
 * moves on by itself, Backspace steps back, arrows move between boxes, and the
 * code submits itself when the sixth digit lands. Countdowns show when the
 * code expires and when a new one may be requested.
 */
export function OtpCard({ email = "", message, resendIn = 60, expiresIn = 300, onChangeEmail }: OtpCardProps) {
  const [state, action, pending] = useActionState(verifyEmailOtp, initial);
  const formRef = useRef<HTMLFormElement>(null);
  const lastSubmitted = useRef("");
  const boxes = useRef<Array<HTMLInputElement | null>>([]);
  const [digits, setDigits] = useState<string[]>(() => Array(OTP_DIGITS).fill(""));
  const [shake, setShake] = useState(false);
  const [resendLeft, setResendLeft] = useState(resendIn);
  const [expiresLeft, setExpiresLeft] = useState(expiresIn);
  const [typedEmail, setTypedEmail] = useState(email);

  useEffect(() => {
    const timer = setInterval(() => {
      setResendLeft((value) => (value > 0 ? value - 1 : 0));
      setExpiresLeft((value) => (value > 0 ? value - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (state.status === "idle") return;
    if (typeof state.resendIn === "number") setResendLeft(state.resendIn);
    if (typeof state.expiresIn === "number") setExpiresLeft(state.expiresIn);
    if (state.status === "error" || typeof state.expiresIn === "number") {
      // Wrong or replaced code: clear the boxes and start again from the first.
      lastSubmitted.current = "";
      setDigits(Array(OTP_DIGITS).fill(""));
      queueMicrotask(() => boxes.current[0]?.focus());
    }
    if (state.status !== "error") return;
    setShake(true);
    const timer = setTimeout(() => setShake(false), 600);
    return () => clearTimeout(timer);
  }, [state]);

  const code = digits.join("");
  const submitWhenComplete = (next: string[]) => {
    const value = next.join("");
    if (pending || value.length !== OTP_DIGITS || !/^\d+$/.test(value) || lastSubmitted.current === value) return;
    lastSubmitted.current = value;
    queueMicrotask(() => formRef.current?.requestSubmit());
  };

  const fillFrom = (index: number, raw: string) => {
    const clean = raw.replace(/\D/g, "");
    if (!clean) return;
    setDigits((current) => {
      const next = [...current];
      // One digit, or a whole code from paste / SMS-style autofill.
      clean.slice(0, OTP_DIGITS - index).split("").forEach((digit, offset) => { next[index + offset] = digit; });
      const firstEmpty = next.findIndex((digit) => !digit);
      queueMicrotask(() => boxes.current[firstEmpty === -1 ? OTP_DIGITS - 1 : firstEmpty]?.focus());
      submitWhenComplete(next);
      return next;
    });
  };

  const onKeyDown = (index: number) => (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowLeft" && index > 0) { event.preventDefault(); boxes.current[index - 1]?.focus(); return; }
    if (event.key === "ArrowRight" && index < OTP_DIGITS - 1) { event.preventDefault(); boxes.current[index + 1]?.focus(); return; }
    if (event.key === "Home") { event.preventDefault(); boxes.current[0]?.focus(); return; }
    if (event.key === "End") { event.preventDefault(); boxes.current[OTP_DIGITS - 1]?.focus(); return; }
    if (event.key !== "Backspace" && event.key !== "Delete") return;
    event.preventDefault();
    setDigits((current) => {
      const next = [...current];
      if (next[index]) next[index] = "";
      else if (event.key === "Backspace" && index > 0) { next[index - 1] = ""; queueMicrotask(() => boxes.current[index - 1]?.focus()); }
      return next;
    });
  };

  const onPaste = (index: number) => (event: ClipboardEvent<HTMLInputElement>) => {
    event.preventDefault();
    fillFrom(index, event.clipboardData.getData("text"));
  };

  const feedback = state.status === "idle" ? message : state.message;
  const expired = expiresLeft <= 0;
  const shownEmail = email || typedEmail;

  return (
    <section className={shake ? "auth-otp auth-otp--shake" : "auth-otp"} aria-labelledby="auth-otp-title">
      <h2 id="auth-otp-title">Enter your code</h2>
      {email ? (
        <p className="auth-otp__sent">
          Sent to <strong>{email}</strong>
          {onChangeEmail ? <> · <button type="button" className="auth-otp__change" onClick={onChangeEmail}>Change email</button></> : null}
        </p>
      ) : null}
      <p className={state.status === "error" ? "auth-otp__intro auth-error" : "auth-otp__intro"} role={state.status === "error" ? "alert" : "status"} aria-live="polite">{feedback}</p>
      <form ref={formRef} action={action} className="auth-form auth-otp__form" aria-busy={pending}>
        {email ? <input type="hidden" name="email" value={email} /> : (
          <div className="auth-field">
            <label htmlFor="verify-email">Email address</label>
            <input id="verify-email" name="email" type="email" autoComplete="email" maxLength={254} required value={typedEmail} onChange={(event) => setTypedEmail(event.target.value)} />
          </div>
        )}
        <input type="hidden" name="token" value={code} />
        <fieldset className="auth-otp__fieldset">
          <legend className="auth-otp__legend">6-digit code</legend>
          <div className="auth-otp__boxes" role="group" aria-describedby="otp-help">
            {Array.from({ length: OTP_DIGITS }, (_, index) => (
              <input
                key={index}
                id={`otp-${index}`}
                ref={(node) => { boxes.current[index] = node; }}
                className={digits[index] ? "auth-otp__box auth-otp__box--filled" : "auth-otp__box"}
                type="text"
                inputMode="numeric"
                autoComplete={index === 0 ? "one-time-code" : "off"}
                enterKeyHint={index === OTP_DIGITS - 1 ? "done" : "next"}
                maxLength={index === 0 ? OTP_DIGITS : 1}
                pattern="[0-9]*"
                value={digits[index]}
                autoFocus={index === 0 && Boolean(email)}
                disabled={pending}
                aria-label={`Digit ${index + 1} of ${OTP_DIGITS}`}
                aria-invalid={state.status === "error" || undefined}
                onChange={(event) => fillFrom(index, event.currentTarget.value)}
                onKeyDown={onKeyDown(index)}
                onPaste={onPaste(index)}
                onFocus={(event) => event.currentTarget.select()}
              />
            ))}
          </div>
          <p id="otp-help" className="auth-otp__timer" aria-live="off">
            {expired ? "This code has expired. Ask for a new one below." : <>Code expires in <span className="auth-otp__clock">{clock(expiresLeft)}</span></>}
          </p>
        </fieldset>
        <div className="auth-otp__actions">
          <button className="auth-submit" type="submit" name="intent" value="verify" disabled={pending || code.length !== OTP_DIGITS || !shownEmail}>{pending ? "Checking…" : "Verify"}</button>
          <button className="auth-otp__resend" type="submit" name="intent" value="resend" formNoValidate disabled={pending || resendLeft > 0 || !shownEmail}>
            {resendLeft > 0 ? <>Resend code in <span className="auth-otp__clock">{clock(resendLeft)}</span></> : "Resend code"}
          </button>
        </div>
      </form>
      <p className="auth-footnote">Can’t find it? Check spam or promotions. The email also has a one-tap “Confirm my email” link.</p>
    </section>
  );
}

const SIGNUP_STEPS: Record<"displayName" | "handle" | "email" | "password", number> = { displayName: 1, handle: 2, email: 3, password: 4 };

export function SignUpForm() {
  const [state, action, pending] = useActionState(signUp, initial);
  const [values, setValues] = useState({ displayName: "", handle: "", email: "", password: "" });
  const [otpOpen, setOtpOpen] = useState(false);
  const [handleMessage, setHandleMessage] = useState("");
  const [checkingHandle, setCheckingHandle] = useState(false);
  const liveHandle = useHandleAvailability(values.handle);
  const flow = useAuthSteps(4, async () => {
    if (liveHandle.state === "available") { setHandleMessage(""); return true; }
    setCheckingHandle(true);
    setHandleMessage("");
    try {
      const result = await verifyHandleBeforeContinue(values.handle);
      if (result === "available") { setHandleMessage("This handle is available."); return true; }
      setHandleMessage(result === "taken" ? "That handle is already in use. Choose another." : "We couldn’t check handle availability. Please try again later.");
      return false;
    } catch {
      setHandleMessage("We couldn’t check handle availability. Please try again later.");
      return false;
    } finally { setCheckingHandle(false); }
  }, action);

  useEffect(() => {
    if (state.status === "notice") { setOtpOpen(true); return; }
    if (state.status !== "error") return;
    // Send the person straight to the field the server refused.
    const fieldName = Object.keys(state.fieldErrors ?? {})[0] as keyof typeof SIGNUP_STEPS | undefined;
    if (fieldName && SIGNUP_STEPS[fieldName] !== flow.step) flow.goTo(SIGNUP_STEPS[fieldName]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  if (otpOpen && state.status === "notice") {
    return <OtpCard email={state.values?.email ?? values.email} message={state.message} resendIn={state.resendIn} expiresIn={state.expiresIn} onChangeEmail={() => { setOtpOpen(false); flow.goTo(3); }} />;
  }

  const set = (key: keyof typeof values) => (event: React.ChangeEvent<HTMLInputElement>) => {
    const value = event.target.value;
    setValues((current) => ({ ...current, [key]: value }));
    if (key === "handle") setHandleMessage("");
  };
  const fieldError = (key: keyof typeof SIGNUP_STEPS) => (state.status === "error" ? state.fieldErrors?.[key] : undefined);

  return (
    <form ref={flow.formRef} action={action} noValidate onSubmit={flow.onSubmit} className="auth-form auth-form--stepped" data-enhanced={flow.enhanced} data-step={flow.step} aria-busy={pending}>
      {!flow.enhanced || flow.step === 1 ? <GoogleSignInButton /> : null}
      {flow.enhanced ? <StepProgress step={flow.step} total={4} label={["Your name", "Choose a handle", "Email address", "Password"][flow.step - 1] ?? "Your name"} /> : null}
      <fieldset className="auth-step" data-step="1" hidden={flow.enhanced && flow.step !== 1}>
        <legend className="auth-visually-hidden">Step 1 of 4: your name</legend>
        <div className="auth-field">
          <label htmlFor="displayName">Your name</label>
          <input id="displayName" name="displayName" autoComplete="name" placeholder="Your name" maxLength={60} required={!flow.enhanced || flow.step === 1} aria-describedby="name-help" aria-invalid={Boolean(fieldError("displayName")) || undefined} value={values.displayName} onChange={set("displayName")} />
          <LiveHint id="name-help" hint={nameHint(values.displayName)} fallback="Your real name, shown on your member profile." />
        </div>
      </fieldset>
      <fieldset className="auth-step" data-step="2" hidden={flow.enhanced && flow.step !== 2}>
        <legend className="auth-visually-hidden">Step 2 of 4: choose a handle</legend>
        <div className="auth-field">
          <label htmlFor="handle">Choose a handle</label>
          <input id="handle" name="handle" autoComplete="username" placeholder="your_handle" minLength={3} maxLength={24} pattern="[a-zA-Z0-9_]{3,24}" required={!flow.enhanced || flow.step === 2} aria-describedby="handle-help" aria-invalid={Boolean(fieldError("handle")) || undefined} value={values.handle} onChange={set("handle")} />
          <LiveHint id="handle-help" hint={liveHandle.hint ?? (handleMessage ? { tone: handleMessage.includes("available") ? "ok" : "error", message: handleMessage } : null)} fallback="3–24 letters, numbers or underscores." />
        </div>
      </fieldset>
      <fieldset className="auth-step" data-step="3" hidden={flow.enhanced && flow.step !== 3}>
        <legend className="auth-visually-hidden">Step 3 of 4: email address</legend>
        <div className="auth-field">
          <label htmlFor="signup-email">Email address</label>
          <input id="signup-email" name="email" type="email" autoComplete="email" inputMode="email" placeholder="name@example.com" maxLength={254} required={!flow.enhanced || flow.step === 3} aria-describedby="signup-email-help" aria-invalid={Boolean(fieldError("email")) || undefined} value={values.email} onChange={set("email")} />
          <LiveHint id="signup-email-help" hint={values.email.includes("@") ? emailHint(values.email) : null} />
        </div>
      </fieldset>
      <fieldset className="auth-step" data-step="4" hidden={flow.enhanced && flow.step !== 4}>
        <legend className="auth-visually-hidden">Step 4 of 4: password</legend>
        <div className="auth-field">
          <label htmlFor="signup-password">Password</label>
          <PasswordField id="signup-password" name="password" autoComplete="new-password" placeholder="At least 10 characters" minLength={10} maxLength={128} required={!flow.enhanced || flow.step === 4} describedBy="password-help" invalid={Boolean(fieldError("password"))} value={values.password} onChange={set("password")} />
          <PasswordStrengthMeter id="password-help" password={values.password} context={{ email: values.email, handle: values.handle }} />
        </div>
      </fieldset>
      <Feedback state={state} />
      {flow.enhanced && flow.stepError ? <p className="auth-error" role="alert" aria-live="polite">{flow.stepError}</p> : null}
      <StepActions enhanced={flow.enhanced} step={flow.step} total={4} pending={pending || checkingHandle} submitLabel="Create account" pendingLabel="Creating account…" onNext={flow.next} onBack={flow.back} />
    </form>
  );
}

export function SignInForm({ nextPath = "/dashboard" }: { nextPath?: string }) {
  const [state, action, pending] = useActionState(signIn, initial);
  const [otpOpen, setOtpOpen] = useState(false);
  useEffect(() => { if (state.status === "notice") setOtpOpen(true); }, [state]);
  if (otpOpen && state.status === "notice") {
    return <OtpCard email={state.values?.email ?? ""} message={state.message} resendIn={state.resendIn} expiresIn={state.expiresIn} onChangeEmail={() => setOtpOpen(false)} />;
  }
  return (
    <form action={action} noValidate className="auth-form" aria-busy={pending} draggable={false} onDragStart={(event) => event.preventDefault()}>
      <input type="hidden" name="next" value={nextPath} />
      <GoogleSignInButton />
      <div className="auth-field">
        <label htmlFor="login-email">Email address</label>
        <input id="login-email" name="email" type="email" autoComplete="email" placeholder="name@example.com" maxLength={254} required aria-invalid={Boolean(state.fieldErrors?.email)} aria-describedby="login-email-help login-email-error" />
        <small id="login-email-help">Use the email on your member account.</small>
        <small id="login-email-error" className="auth-error" hidden={!state.fieldErrors?.email}>{state.fieldErrors?.email}</small>
      </div>
      <div className="auth-field">
        <label htmlFor="login-password">Password</label>
        <PasswordField id="login-password" name="password" autoComplete="current-password" placeholder="Enter your password" maxLength={128} required invalid={Boolean(state.fieldErrors?.password)} describedBy="login-password-error" />
        <small id="login-password-error" className="auth-error" hidden={!state.fieldErrors?.password}>{state.fieldErrors?.password}</small>
      </div>
      <HumanCheck compact purpose="signin" action="member_signin" resetOn={state} />
      <Feedback state={state} />
      <button className="auth-submit" type="submit" disabled={pending}>{pending ? "Signing in…" : "Sign in"}</button>
    </form>
  );
}

export function ResetForm() {
  const [state, action, pending] = useActionState(requestPasswordReset, initial);
  if (state.status === "notice") {
    return <ConfirmationPanel title="Check your inbox" message={state.message} progress="Step 2 of 2 · Recovery request" />;
  }

  return (
    <form action={action} className="auth-form" aria-busy={pending}>
      <p className="auth-progress__label">We’ll email you a secure link to choose a new password.</p>
      <div className="auth-field">
        <label htmlFor="reset-email">Email address</label>
        <input id="reset-email" name="email" type="email" autoComplete="email" placeholder="name@example.com" maxLength={254} required aria-describedby="reset-email-help" />
        <small id="reset-email-help">We won’t reveal whether an address has an account.</small>
      </div>
      <Feedback state={state} />
      <button className="auth-submit" type="submit" disabled={pending}>{pending ? "Sending…" : "Email me a reset link"}</button>
    </form>
  );
}

function NewPasswordFields({ email = "" }: { email?: string }) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const problem = password ? passwordProblem(password, { email }) : null;
  return (
    <>
      <div className="auth-field">
        <label htmlFor="new-password">New password</label>
        <PasswordField id="new-password" name="password" autoComplete="new-password" placeholder="At least 10 characters" minLength={10} maxLength={128} required describedBy="new-password-help" invalid={Boolean(problem)} value={password} onChange={(event) => setPassword(event.target.value)} />
        <PasswordStrengthMeter id="new-password-help" password={password} context={{ email }} />
      </div>
      <div className="auth-field">
        <label htmlFor="confirm-password">Repeat new password</label>
        <PasswordField id="confirm-password" name="confirm" autoComplete="new-password" placeholder="Type it again" minLength={10} maxLength={128} required describedBy="confirm-password-help" invalid={Boolean(confirm) && confirm !== password} value={confirm} onChange={(event) => setConfirm(event.target.value)} />
        <small id="confirm-password-help">{confirm && confirm !== password ? "The two passwords don’t match yet." : "\u00a0"}</small>
      </div>
    </>
  );
}

function SuccessPanel({ title, message, next, cta }: { title: string; message: string; next?: string; cta: string }) {
  return (
    <section className="auth-confirmation auth-success" aria-labelledby="auth-success-title">
      <span className="auth-success__mark" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
      </span>
      <h2 id="auth-success-title">{title}</h2>
      <p role="status" aria-live="polite">{message}</p>
      <Link className="auth-submit auth-success__cta" href={next ?? "/login"}>{cta}</Link>
    </section>
  );
}

export function NewPasswordForm() {
  const [state, action, pending] = useActionState(updatePassword, initial);
  return (
    <form action={action} className="auth-form" aria-busy={pending}>
      <NewPasswordFields />
      <Feedback state={state} />
      <button className="auth-submit" type="submit" disabled={pending}>{pending ? "Updating…" : "Update password"}</button>
    </form>
  );
}

/** The page behind our own reset (and staff invitation) email link. */
export function ResetPasswordForm({ token, invite = false, email = "" }: { token: string; invite?: boolean; email?: string }) {
  const [state, action, pending] = useActionState(completePasswordReset, initial);
  if (state.status === "notice") {
    return <SuccessPanel title={invite ? "Password set" : "Password changed"} message={state.message} next={state.next} cta={state.next === "/dashboard" ? "Continue to your dashboard" : "Sign in"} />;
  }
  return (
    <form action={action} className="auth-form" aria-busy={pending}>
      <input type="hidden" name="token" value={token} />
      {invite ? <input type="hidden" name="invite" value="1" /> : null}
      {email ? <p className="auth-otp__sent">For <strong>{email}</strong></p> : null}
      <NewPasswordFields email={email} />
      <Feedback state={state} />
      <button className="auth-submit" type="submit" disabled={pending}>{pending ? "Saving…" : invite ? "Set my password" : "Change password"}</button>
    </form>
  );
}

/** The one-tap confirmation link lands here; a button press (not the page load) confirms. */
export function ConfirmEmailForm({ token, email = "" }: { token: string; email?: string }) {
  const [state, action, pending] = useActionState(confirmEmailLink, initial);
  if (state.status === "notice") {
    return <SuccessPanel title="Email confirmed" message={state.message} next={state.next} cta={state.next === "/dashboard" ? "Continue to your dashboard" : "Sign in"} />;
  }
  return (
    <form action={action} className="auth-form" aria-busy={pending}>
      <input type="hidden" name="token" value={token} />
      {email ? <p className="auth-otp__sent">Confirming <strong>{email}</strong></p> : null}
      <Feedback state={state} />
      <button className="auth-submit" type="submit" disabled={pending}>{pending ? "Confirming…" : "Confirm my email"}</button>
      {state.status === "error" ? <p className="auth-footnote"><Link href="/auth/verify">Enter a code instead</Link> · <Link href="/login">Sign in</Link></p> : null}
    </form>
  );
}

export function VerificationForm() {
  return <OtpCard message="Enter your email and the 6-digit code we sent you." resendIn={0} />;
}
