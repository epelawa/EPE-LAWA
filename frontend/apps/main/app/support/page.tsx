import type { Metadata } from "next";
import Link from "../../components/site-link";
import SupportTicketForm, { FindTicketForm } from "../../components/support-ticket-form";
import { PageFrame, PageIntro, Panel } from "../../components/design-system";
import { pageMetadata } from "../../lib/metadata";
import "./support.css";

export const metadata: Metadata = pageMetadata({ title: "Support", description: "Open a support ticket with EPE LAWA and follow the conversation by email.", path: "/support" });

const TOPICS: Array<{ key: string; label: string; hint: string }> = [
  { key: "account", label: "My account or sign-in", hint: "Signing in, Google, your profile" },
  { key: "business", label: "A business listing", hint: "Add, fix or report a listing" },
  { key: "news", label: "A news story", hint: "A mistake, a tip or a question" },
  { key: "technical", label: "Something is broken", hint: "A page, the app or a button" },
  { key: "privacy", label: "Privacy or my data", hint: "What we hold and how to remove it" },
  { key: "advertising", label: "Advertising", hint: "Reach people in Epe Division" },
];
const QUICK_ANSWERS: Array<{ href: string; label: string }> = [
  { href: "/forgot-password", label: "Reset a forgotten password" },
  { href: "/delete-account", label: "Delete my account" },
  { href: "/corrections", label: "How we correct stories" },
  { href: "/guidelines", label: "Community guidelines" },
  { href: "/privacy", label: "Privacy notice" },
];

function firstParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim();
}

export default async function SupportPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const topic = firstParam(params.topic);
  const subject = firstParam(params.subject).slice(0, 120);
  const open = process.env.ENQUIRY_INTAKE_ENABLED === "true" && process.env.SUPPORT_TICKETS_ENABLED !== "false";
  const activeTopic = TOPICS.find((item) => item.key === topic)?.key ?? "";
  return <PageFrame className="ui-stack">
    <PageIntro kicker="Help" title="How can we help?" description="Open a ticket and follow the whole conversation from one private link." />
    <ol className="support-steps" aria-label="How support works">
      <li><strong>Open a ticket</strong><span>You get a reference like EPE-7K3QX9 and a private link by email.</span></li>
      <li><strong>Quick first answer</strong><span>Our AI assistant answers simple questions; anything else goes straight to our team.</span></li>
      <li><strong>Reply any time</strong><span>Add details from your ticket page until it's resolved.</span></li>
    </ol>
    <nav className="support-topics" aria-labelledby="support-topics-title">
      <h2 id="support-topics-title" className="support-subhead">What is it about?</h2>
      <ul>
        {TOPICS.map((item) => <li key={item.key}><Link href={`/support?topic=${item.key}#support-form`} aria-current={activeTopic === item.key ? "true" : undefined}><strong>{item.label}</strong><span>{item.hint}</span></Link></li>)}
      </ul>
    </nav>
    <div className="support-layout support-anchor" id="support-form">
    <Panel className="ui-stack support-form-panel">
      {subject ? <p className="support-about" role="note"><span>About:</span> {subject}</p> : null}
      {open ? <SupportTicketForm category={topic || undefined} subject={subject} /> : <div className="support-closed" role="status"><p><strong>Support tickets are temporarily unavailable.</strong> Please check back later; nothing can be submitted now.</p><p>Meanwhile, the quick answers on this page may help, or see <Link className="ui-text-link" href="/contact">other ways to reach us</Link>.</p></div>}
    </Panel>
    <aside className="support-quick" aria-labelledby="support-quick-title">
      <h2 id="support-quick-title" className="support-subhead">Quick answers</h2>
      <ul>{QUICK_ANSWERS.map((item) => <li key={item.href}><Link href={item.href}>{item.label}<span aria-hidden="true">→</span></Link></li>)}</ul>
      <p>Replies come to the email address you give, with a private link to the whole conversation.</p>
    </aside>
    </div>
    <Panel className="ui-stack">
      <h2 className="support-subhead">Already have a ticket?</h2>
      <p>Lost the email? Enter your reference and email and we'll send the private link again.</p>
      <FindTicketForm />
      <p>For corrections, advertising or other enquiries, visit <Link className="ui-text-link" href="/contact">Contact</Link>.</p>
    </Panel>
  </PageFrame>;
}
