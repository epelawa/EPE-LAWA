import Link from "../../../components/site-link";
import AccountShell from "../../../components/account-shell";

export const metadata = { title: "All set", robots: { index: false, follow: false } };

type SearchParams = Promise<{ [key: string]: string | string[] | undefined }>;

const outcomes = {
  "password-signed-in": { title: "Password changed", message: "Your password has been changed and you’re signed in. Other devices were signed out.", href: "/dashboard", cta: "Continue to your dashboard" },
  password: { title: "Password changed", message: "Your password has been changed and other devices were signed out. Sign in with your new password.", href: "/login", cta: "Sign in" },
  invite: { title: "Password set", message: "Your password is set. Sign in to the staff workspace with it.", href: "/admin/login", cta: "Go to staff sign in" },
  "confirmed-signed-in": { title: "Email confirmed", message: "Your email is confirmed and you’re signed in.", href: "/dashboard", cta: "Continue to your dashboard" },
  confirmed: { title: "Email confirmed", message: "Your email is confirmed. Sign in to continue.", href: "/login?verified=1", cta: "Sign in" },
} as const;

/** Success screen after a reset/invite/confirmation link is used (its own URL, so a refresh never shows "expired"). */
export default async function AuthDonePage({ searchParams }: { searchParams: SearchParams }) {
  const query = await searchParams;
  const kind = typeof query.kind === "string" && query.kind in outcomes ? (query.kind as keyof typeof outcomes) : "password";
  const outcome = outcomes[kind];
  return (
    <AccountShell title={outcome.title} description={outcome.message}>
      <section className="auth-confirmation auth-success" aria-label={outcome.title}>
        <span className="auth-success__mark" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
        </span>
        <p role="status" aria-live="polite">{outcome.message}</p>
        <Link className="auth-submit auth-success__cta" href={outcome.href}>{outcome.cta}</Link>
      </section>
    </AccountShell>
  );
}
