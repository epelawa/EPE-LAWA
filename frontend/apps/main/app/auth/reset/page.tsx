import Link from "../../../components/site-link";
import AccountShell from "../../../components/account-shell";
import { ResetPasswordForm } from "../auth-forms";
import { authAdmin } from "../../../lib/auth-email/service";
import { linkDigest, validLinkShape } from "../../../lib/auth-email/crypto";

export const metadata = { title: "Choose a new password", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

type SearchParams = Promise<{ [key: string]: string | string[] | undefined }>;

/** Our own password reset (and staff invitation) page. Opening it consumes nothing; saving does. */
export default async function ResetPasswordPage({ searchParams }: { searchParams: SearchParams }) {
  const query = await searchParams;
  const token = typeof query.token === "string" ? query.token.slice(0, 64) : "";
  const invite = query.invite === "1";
  const purpose = invite ? "invite" : "reset";
  let status = "invalid";
  let email = "";
  if (validLinkShape(token)) {
    try {
      const { data, error } = await authAdmin().rpc("auth_email_link_peek", { p_purpose: purpose, p_link_hash: linkDigest(purpose, token) });
      const row = data && typeof data === "object" ? (data as { status?: unknown; email?: unknown }) : {};
      status = error ? "unavailable" : typeof row.status === "string" ? row.status : "invalid";
      email = typeof row.email === "string" ? row.email : "";
    } catch { status = "unavailable"; }
  }
  if (status !== "ok") {
    return (
      <AccountShell
        title={status === "used" ? "This link was already used" : status === "unavailable" ? "We couldn’t check this link" : "This link has expired"}
        description={status === "used" ? (invite ? "Your password is already set. Sign in to the staff workspace." : "If you just changed your password, you’re all set. Sign in with your new password.") : status === "unavailable" ? "Please try again in a minute." : invite ? "Invitation links work once and expire after 48 hours. Ask an administrator to send a new one." : "Reset links work once and expire after 30 minutes. Request a new one below."}
      >
        <nav className="auth-link-issue__actions" aria-label="Account options">
          {invite || status === "used" ? null : <Link className="auth-submit" href="/forgot-password">Request a new link</Link>}
          <Link className={status === "used" ? "auth-submit" : "btn-secondary"} href={invite ? "/admin/login" : "/login"}>{status === "used" ? "Sign in" : "Return to sign in"}</Link>
        </nav>
      </AccountShell>
    );
  }
  return (
    <AccountShell title={invite ? "Set your password" : "Choose a new password"} description={invite ? "Welcome to the EPE LAWA staff workspace." : "Pick a strong password you don’t use anywhere else."}>
      <ResetPasswordForm token={token} invite={invite} email={email} />
    </AccountShell>
  );
}
