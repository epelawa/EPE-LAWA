import type { Metadata } from "next";
import Link from "../../../components/site-link";
import { absoluteUrl } from "../../../lib/site";
import UnsubscribeForm from "./unsubscribe-form";
import styles from "../../newsletter/unsubscribe/unsubscribe.module.css";

export const metadata: Metadata = {
  title: "Unsubscribe from EPE LAWA emails",
  description: "Manage your private EPE LAWA birthday and check-in email preferences.",
  alternates: { canonical: absoluteUrl("/communication/unsubscribe") },
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function CommunicationUnsubscribePage({ searchParams }: { searchParams: Promise<{ token?: string | string[]; kind?: string | string[] }> }) {
  const params = await searchParams;
  const token = typeof params.token === "string" && /^[a-f0-9]{64}$/.test(params.token) ? params.token : "";
  const kind = params.kind === "birthday" || params.kind === "checkin" ? params.kind : null;
  return <main className={styles.page}><div className={styles.card}>
    <h1>Manage your email preferences</h1>
    <p className={styles.copy}>This private link stops the birthday or check-in emails you opted into. It does not change your account, notifications or other EPE LAWA emails.</p>
    {token && kind ? <UnsubscribeForm token={token} kind={kind} /> : <p className={styles.error}>This unsubscribe link is invalid or incomplete. Open the latest email from EPE LAWA and try again.</p>}
    <Link className={styles.back} href="/">Back to EPE LAWA</Link>
  </div></main>;
}
