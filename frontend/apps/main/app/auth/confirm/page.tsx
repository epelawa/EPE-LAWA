import Link from "../../../components/site-link";
import AccountShell from "../../../components/account-shell";
import { ConfirmEmailForm } from "../auth-forms";
import { authAdmin } from "../../../lib/auth-email/service";
import { linkDigest, validLinkShape } from "../../../lib/auth-email/crypto";

export const metadata = { title: "Confirm your email", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

type SearchParams = Promise<{ [key: string]: string | string[] | undefined }>;

/** Landing page for the one-tap link in EPE LAWA's verification email. Opening it consumes nothing. */
export default async function ConfirmEmailPage({ searchParams }: { searchParams: SearchParams }) {
  const query = await searchParams;
  const token = typeof query.token === "string" ? query.token.slice(0, 64) : "";
  let state = "invalid";
  let email = "";
  if (validLinkShape(token)) {
    try {
      const { data, error } = await authAdmin().rpc("auth_email_link_peek", { p_purpose: "signup", p_link_hash: linkDigest("signup", token) });
      const row = data && typeof data === "object" ? (data as { status?: unknown; email?: unknown }) : {};
      state = error ? "unavailable" : typeof row.status === "string" ? row.status : "invalid";
      email = typeof row.email === "string" ? row.email : "";
    } catch { state = "unavailable"; }
  }
  if (state !== "ok") {
    const title = state === "used" ? "This link was already used" : state === "unavailable" ? "We couldn’t check this link" : "This link has expired";
    const body = state === "used"
      ? "Your email may already be confirmed. Try signing in."
      : state === "unavailable"
        ? "Please try again in a minute."
        : "Confirmation links work once and expire after an hour. Enter your email on the next page to get a fresh code.";
    return (
      <AccountShell title={title} description={body}>
        <nav className="auth-link-issue__actions" aria-label="Account options">
          <Link className="auth-submit" href={state === "used" ? "/login" : "/auth/verify"}>{state === "used" ? "Sign in" : "Get a new code"}</Link>
          <Link className="btn-secondary" href="/login">Return to sign in</Link>
        </nav>
      </AccountShell>
    );
  }
  return (
    <AccountShell title="Confirm your email" description="One tap and your EPE LAWA account is ready.">
      <ConfirmEmailForm token={token} email={email} />
    </AccountShell>
  );
}
