import type { Metadata } from "next";
import Link from "../../components/site-link";
import InformationPage from "../../components/information-page";
import { pageMetadata } from "../../lib/metadata";

const description =
  "EPE LAWA's child safety standards: child sexual abuse and exploitation is prohibited, how to report it, and how we act on reports.";

export const metadata: Metadata = pageMetadata({
  title: "Child safety",
  description,
  path: "/child-safety",
});

/**
 * Public child-safety standards page. Google Play requires a published,
 * publicly reachable standard against child sexual abuse and exploitation
 * (CSAE) for apps with user-generated content or social features
 * (Play Console → App content → Child safety standards).
 *
 * Every mechanism described here must exist in the product. The reporting paths
 * named below are the ones that are actually implemented:
 *   - mobile: long-press a message → Report (app/chats/[id].tsx)
 *   - mobile: a comment → Report (src/features/news/comment-section.tsx)
 *   - mobile: a person → open the chat → "Report <name>" (app/chat-info/[id].tsx)
 *   - mobile/web: support requests, and the inbox below
 * Reports land in the staff moderation queue (frontend/apps/admin). Do not add a
 * reporting route here that the app does not actually have.
 */
export default function ChildSafetyPage() {
  return (
    <InformationPage
      kicker="Safety"
      title="Child safety standards"
      description="EPE LAWA's standards against child sexual abuse and exploitation, and how to report it."
    >
      <p className="legal-date"><strong>Last updated:</strong> 13 December 2026</p>

      <aside className="legal-glance">
        <h2>The short version</h2>
        <ul>
          <li><strong>Child sexual abuse and exploitation is prohibited</strong> on EPE LAWA, in every part of the service.</li>
          <li><strong>Report it in the app or by email</strong> to <a href="mailto:hello@epelawa.com?subject=Child%20safety%20report">hello@epelawa.com</a>.</li>
          <li><strong>We remove violating material</strong> and restrict the accounts responsible.</li>
          <li><strong>We report relevant cases to the authorities</strong> where the law requires it.</li>
        </ul>
      </aside>

      <h2>Who we are</h2>
      <p>EPE LAWA is a news and community service for Epe Division, Lagos State, Nigeria, available at epelawa.com and in the EPE LAWA app for Android and iOS (package name <code>com.epelawa.mobile</code>). These standards apply to everyone who uses the service, and to all content on it.</p>

      <h2>What is prohibited</h2>
      <p>EPE LAWA prohibits child sexual abuse and exploitation (CSAE) in every form. This includes, but is not limited to:</p>
      <ul>
        <li>Creating, uploading, sharing, requesting, linking to or promoting child sexual abuse material (CSAM).</li>
        <li>Sexualising a child in any content: images, video, audio, text, drawings, stickers, emoji or links.</li>
        <li>Grooming, or attempting to build a sexual or exploitative relationship with a child.</li>
        <li>Sextortion, coercion or blackmail of a child, and any sexual solicitation of a child.</li>
        <li>Trafficking of children, or advertising or facilitating any form of child exploitation.</li>
        <li>Sharing a child's personal information in a way that endangers them.</li>
      </ul>
      <p>This applies in public posts, comments, the General Group, channels, private chats and groups, business listings, community history contributions, and anything sent through the service.</p>

      <h2>Children using EPE LAWA</h2>
      <p>The service is not directed at children under 13, and we do not knowingly allow children under 13 to hold an account. Members aged 13 to 17 should use the service with the permission of a parent or guardian. If we learn that a child under 13 has an account, we close it. Our <Link href="/privacy">privacy notice</Link> explains how to ask us to delete a child's information.</p>

      <h2>How to report</h2>
      <p>You do not need an account to contact us. You can report in any of these ways:</p>
      <ul>
        <li><strong>In the app, report the message:</strong> press and hold the message and choose <strong>Report</strong>.</li>
        <li><strong>In the app, report a comment:</strong> use the <strong>Report</strong> action on the comment.</li>
        <li><strong>In the app, report a person:</strong> open the chat with them, open the chat's info screen and choose <strong>Report</strong>. This reports the account.</li>
        <li><strong>By email:</strong> write to <a href="mailto:hello@epelawa.com?subject=Child%20safety%20report">hello@epelawa.com</a> with the subject &quot;Child safety report&quot;. Include what you saw, where you saw it, and any usernames or links. Do not send us the material itself, and do not download or forward it.</li>
        <li><strong>Through our <Link href="/support">support page</Link></strong>, choosing the safety topic.</li>
      </ul>
      <p>If a child is in immediate danger, contact the Nigerian Police Force or your local emergency services first. We cannot provide an emergency response.</p>

      <h2>How we handle reports</h2>
      <p>Reports go to our moderation team, who review them against these standards and our <Link href="/guidelines">community guidelines</Link>. Where a report involves a child, we treat it as the highest priority.</p>
      <ul>
        <li>We review the reported content and the account responsible.</li>
        <li>We remove content that breaks these standards, and we remove accounts that post it.</li>
        <li>We restrict or suspend accounts that repeatedly break our rules.</li>
        <li>We keep a record of the report and the action taken, so repeat behaviour is visible to us.</li>
        <li>We tell the reporter the outcome where we can, without sharing another person's private information.</li>
      </ul>

      <h2>Reporting to the authorities</h2>
      <p>Where the law requires it, we report child sexual abuse and exploitation to the appropriate authorities, including the Nigerian Police Force and relevant Nigerian agencies, and we cooperate with their investigations. Where the material or the people involved are outside Nigeria, we report to the relevant authority or to the appropriate national reporting body for that country. We do not notify the person who was reported before we do this.</p>

      <h2>What we ask of you</h2>
      <ul>
        <li>Do not create, upload, request or share child sexual abuse material. Doing so is a criminal offence and we will report it.</li>
        <li>Do not send abusive material to us to report it. Send us the location and a description instead.</li>
        <li>Report anything you see. Reporting is confidential, and we do not tell the person you reported that you reported them.</li>
      </ul>

      <h2>Contact</h2>
      <p>For any child-safety question or report: <a href="mailto:hello@epelawa.com?subject=Child%20safety%20report">hello@epelawa.com</a>.</p>

      <p>See also our <Link href="/guidelines">community guidelines</Link>, <Link href="/terms">terms of use</Link> and <Link href="/privacy">privacy notice</Link>.</p>
    </InformationPage>
  );
}
