import type { Metadata } from "next";
import Link from "../../components/site-link";
import EnquiryForm from "../../components/enquiry-form";
import { pageMetadata } from "../../lib/metadata";
import { CONTACT_EMAIL } from "../../lib/site-identity";
import { PageFrame, PageIntro, Panel, SectionHeading, StatusBadge, Notice } from "../../components/design-system";

export const metadata: Metadata = pageMetadata({
  title: "Contact",
  description: "Contact EPE LAWA: open a support ticket and follow the reply from one private link, or email the team.",
  path: "/contact",
});

export default function ContactPage() {
  if (process.env.ENQUIRY_INTAKE_ENABLED === "true") return <PageFrame className="ui-stack"><PageIntro kicker="Contact" title="Contact EPE LAWA" description="Send the team a message or report a correction." /><Panel className="ui-stack"><h2>General enquiry</h2><EnquiryForm kind="contact" /></Panel><Panel className="ui-stack"><h2>Request a correction</h2><EnquiryForm kind="correction" /></Panel><Panel className="ui-stack"><h2>Email the team</h2><p>Prefer email? <a className="ui-text-link" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a></p></Panel></PageFrame>;
  return (
    <PageFrame className="ui-stack">
      <PageIntro kicker="Contact"
        title="Contact EPE LAWA"
        description="Open a support ticket and follow the whole conversation from one private link, or email the team."
        meta={<StatusBadge tone="success">Support tickets open</StatusBadge>}
      />
      <Panel className="ui-stack">
        <SectionHeading
          title="Open a support ticket"
          description="Questions, corrections, account help or a problem with a listing: the team replies on your ticket, and simple questions are answered straight away."
        />
        <div className="ui-actions"><Link className="btn-primary" href="/support">Open a support ticket</Link></div>
      </Panel>
      <Panel className="ui-stack">
        <SectionHeading
          title="Email the team"
          description="Prefer email? Write to the EPE LAWA team."
        />
        <p><a className="ui-text-link" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a></p>
        <Notice tone="neutral">Email messages are forwarded to the team; do not include passwords or payment details.</Notice>
        <div className="ui-actions">
          <Link className="ui-text-link" href="/privacy">Read the privacy notice</Link>
          <Link className="ui-text-link" href="/guidelines">Read the community guidelines</Link>
        </div>
      </Panel>
    </PageFrame>
  );
}
