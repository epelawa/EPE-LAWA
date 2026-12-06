import Link from "../../components/site-link";
import AccountShell from "../../components/account-shell";
import { SignUpForm } from "./auth-forms";

export const metadata = { title: "Create your member account" };

export default async function RegisterPage({ searchParams }: { searchParams: Promise<{ google_error?: string }> }) {
  const { google_error: googleError } = await searchParams;
  return (
    <AccountShell
      title="Create an account"
      description="Join the EPE LAWA community."
    >
      {googleError === "1" ? <p className="auth-feedback auth-error" role="alert">Google sign-in couldn’t start. Please try again or use the email sign-up form.</p> : null}
      <SignUpForm />
      <p className="auth-legal">
        By creating an account, you agree to our <Link href="/privacy">Privacy notice</Link> and <Link href="/terms">Terms of use</Link>.
      </p>
      <nav className="auth-switch" aria-label="Account options">
        <span>Already have an account?</span>
        <Link href="/login">Sign in</Link>
      </nav>
    </AccountShell>
  );
}
