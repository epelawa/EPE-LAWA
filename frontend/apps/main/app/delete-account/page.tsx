import type { Metadata } from "next";
import Link from "../../components/site-link";
import InformationPage from "../../components/information-page";
import { pageMetadata } from "../../lib/metadata";

const description =
  "How to delete your EPE LAWA account and the data linked to it, from the Android app or without the app.";

export const metadata: Metadata = pageMetadata({
  title: "Delete your account",
  description,
  path: "/delete-account",
});

/**
 * Public account-deletion page. Google Play requires a web link where people can
 * ask for their account and data to be deleted without reinstalling the app
 * (Play Console → App content → Data safety → "Delete account URL").
 * The steps here match the in-app flow (app/security/delete-account.tsx) and
 * the server action (api/auth/mobile, intent "delete_account").
 */
export default function DeleteAccountPage() {
  return (
    <InformationPage title="Delete your EPE LAWA account" description="For the EPE LAWA app on Google Play and the epelawa.com website, published by EPE LAWA.">
      <h2>Option 1: in the app (immediate)</h2>
      <ol>
        <li>Open the EPE LAWA app and sign in.</li>
        <li>Go to <strong>Account &rarr; Security &rarr; Delete account</strong>.</li>
        <li>Enter your password, type <strong>DELETE</strong> and confirm. If you signed in with Google there is no password: sign in with Google again, then type <strong>DELETE</strong> within 15 minutes.</li>
      </ol>
      <p>Your account is deleted straight away and you are signed out on every phone.</p>

      <h2>Option 2: without the app</h2>
      <p>If you no longer have the app or cannot sign in, ask us to delete it:</p>
      <ul>
        <li>Email <a href="mailto:hello@epelawa.com?subject=Delete%20my%20EPE%20LAWA%20account">hello@epelawa.com</a> <strong>from the email address on your account</strong>, with the subject &quot;Delete my EPE LAWA account&quot;, or</li>
        <li>Open a request on our <Link href="/support">support page</Link> using that email address and choose the privacy topic.</li>
      </ul>
      <p>We confirm by email that the request came from you, then delete the account within 30 days, usually much sooner, and reply when it is done.</p>

      <h2>What is deleted</h2>
      <ul>
        <li>Your sign-in, email address, password, display name, handle and profile photo.</li>
        <li>Push alert registrations tied to your account on every phone.</li>
        <li>Saved stories and reading history kept on your account.</li>
      </ul>

      <h2>What is kept, and why</h2>
      <ul>
        <li><strong>Village Square posts and replies</strong> stay so conversations still make sense, but they are anonymised: your name, handle and photo are removed from them. Ask us if you want specific posts removed.</li>
        <li><strong>Purchase records</strong>, if you ever bought something, are kept only as anonymised financial evidence for as long as the law requires. Your name, contact and delivery details are removed; required totals, dates and status remain.</li>
        <li><strong>Security and moderation records</strong> (for example a record that a post was removed) may be kept for a limited time to prevent abuse.</li>
        <li><strong>Data on your phone</strong> such as offline copies, settings and your reading streak is not on our servers. Uninstall the app or clear its storage to remove it.</li>
      </ul>

      <p>Staff accounts are closed by an EPE LAWA administrator. For more about how we handle personal information, read our <Link href="/privacy">privacy notice</Link>.</p>
    </InformationPage>
  );
}
