import type { Metadata } from "next";
import Link from "../../components/site-link";
import EnquiryForm from "../../components/enquiry-form";
import { pageMetadata } from "../../lib/metadata";
import { CONTACT_EMAIL } from "../../lib/site-identity";
import { PageFrame, PageIntro, Panel, SectionHeading, StatusBadge, Notice } from "../../components/design-system";

export const metadata: Metadata = pageMetadata({
  title: "Contact",
  description: "Contact EPE LAWA by email; on-site message forms may be unavailable.",
  path: "/contact",
});

export default function ContactPage() {
  if (process.env.ENQUIRY_INTAKE_ENABLED === "true") return <PageFrame className="ui-stack"><PageIntro title="Contact EPE LAWA" description="Send the team a message or report a correction." /><Panel className="ui-stack"><h2>General enquiry</h2><EnquiryForm kind="contact" /></Panel><Panel className="ui-stack"><h2>Request a correction</h2><EnquiryForm kind="correction" /></Panel><Panel className="ui-stack"><h2>Email the team</h2><p>Prefer email? <a className="ui-text-link" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a></p></Panel></PageFrame>;
  return (
    <PageFrame className="ui-stack">
      <PageIntro
        title="Contact EPE LAWA"
        description="The on-site message forms are temporarily unavailable. You can still reach the team by email."
        meta={<StatusBadge tone="warning">Forms unavailable</StatusBadge>}
      />
      <Panel className="ui-stack">
        <SectionHeading
          title="Email the team"
          description="For general enquiries, write to the EPE LAWA team."
        />
        <p><a className="ui-text-link" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a></p>
        <Notice tone="warning">The on-site contact and correction forms are not active. Email messages are forwarded to the team; do not include passwords or payment details.</Notice>
        <div className="ui-actions">
          <Link className="ui-text-link" href="/privacy">Read the privacy notice</Link>
          <Link className="ui-text-link" href="/guidelines">Read the community guidelines</Link>
        </div>
      </Panel>
    </PageFrame>
  );
}
