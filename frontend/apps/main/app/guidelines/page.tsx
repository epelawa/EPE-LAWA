import InformationPage from "../../components/information-page";
import EditableLegal from "../../components/editable-legal";
import type { Metadata } from "next";
import Link from "../../components/site-link";
import { pageMetadata } from "../../lib/metadata";

const description =
  "EPE LAWA editorial standards, how we use AI, business and store rules, community history consent, and the Village Square rules.";

export const metadata: Metadata = pageMetadata({
  title: "Guidelines",
  description,
  path: "/guidelines",
});

export default function GuidelinesPage() {
  return (
    <InformationPage kicker="Community" title="Community and editorial guidelines" description="How we report, share community history, list businesses and stores, and treat one another.">
      <EditableLegal page="guidelines">
      <p className="legal-date"><strong>Last updated:</strong> 16 December 2026</p>

      <aside className="legal-glance">
        <h2>The short version</h2>
        <ul>
          <li><strong>Be kind and be honest.</strong> Disagree with ideas, never attack people.</li>
          <li><strong>Respect privacy.</strong> Never share someone&apos;s messages, photos, number or address without their consent.</li>
          <li><strong>Sell fairly.</strong> Real products, real prices, honest descriptions.</li>
          <li><strong>Report problems.</strong> Long-press a message, use the report button, or open a support ticket.</li>
          <li><strong>In danger?</strong> Call 112 or the local emergency services first.</li>
        </ul>
      </aside>

      <h2>1. Editorial standards</h2>
      <ul>
        <li>Published reporting identifies its sources; an unnamed source is explained to readers.</li>
        <li>A claim that has not been checked is attributed as a claim, not presented as fact.</li>
        <li>Corrections are dated and shown with the story they correct.</li>
        <li>Comment and opinion are labelled as such.</li>
        <li>Paid placements and sponsored listings are clearly labelled and never presented as reporting.</li>
        <li>News stays on the site for the month it is published in, so what you read is always current.</li>
      </ul>

      <h2 id="ai">2. How we use AI</h2>
      <ul>
        <li>Stories written by our AI assistant are marked as written by the EPE LAWA AI desk and are rewritten in our own words from several public reports, never copied.</li>
        <li>An AI story may only state figures and quotes that appear in its source reports. Anything it cannot support is saved as a draft for an editor instead of being published.</li>
        <li>AI stories never carry another outlet&apos;s logo or branding. Their cover is a picture from a report, a freely licensed photo, or a clearly AI-generated illustration; when none is suitable we show our own fallback image.</li>
        <li>The assistant answers simple enquiries and support tickets, labelled as AI replies. Corrections, complaints, legal, privacy, payment and safety matters always go to a person.</li>
        <li>The assistant may hide spam or abusive comments with a stated reason. Staff review its actions and can restore anything it got wrong.</li>
        <li>Map AI answers are estimates. Check important routes and times yourself.</li>
      </ul>

      <h2>3. The Village Square: everyone</h2>
      <p>Disagreement is welcome. The following is not allowed anywhere on EPE LAWA:</p>
      <ul>
        <li>Threats, harassment or targeting someone&apos;s family.</li>
        <li>Hate speech about ethnicity, religion, gender, disability or origin.</li>
        <li>Impersonating another person, business or member of staff.</li>
        <li>Publishing someone&apos;s private information, including an address or phone number.</li>
        <li>Claims presented as fact that the poster knows are false.</li>
        <li>Spam, scams, fake accounts, or the sale of illegal goods and services.</li>
        <li>Sexual content involving minors, in any form.</li>
      </ul>

      <h2>4. Chat rules</h2>
      <p>These rules apply in every Village Square chat: the General chat, channels, groups and personal chats, including encrypted ones. Stickers, photos, voice notes and other media follow the same rules as text.</p>
      <ul>
        <li><strong>Consent first.</strong> Do not share other people&apos;s messages, photos, voice notes, phone number or address without their consent, and do not screenshot or export a chat to embarrass anyone.</li>
        <li><strong>Groups by agreement.</strong> Add people to a group only if they agree to it. If someone says no or leaves, do not keep inviting them.</li>
        <li><strong>Use @all sparingly.</strong> It alerts every member, even those who muted the chat, so keep it for messages that matter to everyone.</li>
        <li><strong>Welcome newcomers.</strong> New members are greeted automatically; help them settle in.</li>
        <li><strong>Admins, be fair.</strong> Group admins should moderate even-handedly and keep bans for real problems.</li>
        <li><strong>Contacts and invites.</strong> Invite only people who would welcome it; repeated unwanted invites are spam.</li>
      </ul>

      <h2 id="verification">5. Business listings and verification</h2>
      <p>A verification mark on a business listing means an EPE LAWA reviewer recorded what business information was checked, who checked it and when. It is not an endorsement, a guarantee of service quality, or a promise that details will never change.</p>
      <p>Listings must describe a real business, in its own name, with honest details, photos and opening hours. To report wrong business details or question a verification mark, open a <Link href="/support">support ticket</Link> and choose &ldquo;Business directory listing&rdquo;. A reviewer checks every report; do not post private information publicly.</p>

      <h2>6. Stores and products</h2>
      <ul>
        <li>Sell only real products you have the right to sell, with real prices, honest descriptions and your own photos (or photos you are allowed to use).</li>
        <li>Keep stock and availability up to date, and honour the orders you accept.</li>
        <li>Not allowed: weapons, drugs, counterfeit or stolen goods, alcohol or tobacco sold to minors, adult content, and anything illegal in Nigeria.</li>
        <li>Never ask a buyer for their card PIN, password or one-time code.</li>
        <li>Products are reviewed and may be hidden if they break these rules. A store that repeatedly misleads buyers may be paused or removed.</li>
      </ul>

      <h2>7. Community history contributions</h2>
      <p>Community history submissions stay private while they are reviewed. Contributors should say where information and media come from and confirm they have permission to share them. Sensitive family details are not published by default. To correct a published record or ask for something to be removed, use the <Link href="/itan-ilu-mi/correction">history correction form</Link>; reviewers record what changed and why.</p>

      <h2>8. Moderation</h2>
      <p>Moderators may hide messages and posts, restrict posting, or remove members, groups, channels, listings or products under these rules. Every action needs a recorded reason and is audited. A hidden post may leave a marker so the surrounding discussion still makes sense. Serious or repeated breaches can lead to a posting restriction or account suspension.</p>
      <p>Moderation is not a way to remove an opinion just because someone disagrees with it.</p>

      <h2>9. Reports and corrections</h2>
      <ul>
        <li><strong>Chats:</strong> long-press a message and choose Report. In an encrypted chat, reporting shares that message&apos;s text with our moderators.</li>
        <li><strong>Comments:</strong> report them privately to the moderators from the comment itself.</li>
        <li><strong>Stories:</strong> every story has a correction form underneath it, on the website and in the app. An editor reviews each report, and dated corrections appear with the story.</li>
        <li><strong>Anything else:</strong> open a <Link href="/support">support ticket</Link>. Please do not include private information in public posts.</li>
        <li><strong>Child safety:</strong> any content that sexualises or exploits a child is prohibited outright. Report it using the paths above, or see our <Link href="/child-safety">child safety standards</Link> for how we handle it and how to reach us directly.</li>
      </ul>

      <h2>10. Safety</h2>
      <p>If you or someone else is in danger, contact the emergency services first by calling 112, then tell us. The Emergency help screen in the app is a convenience, not an emergency service.</p>
      </EditableLegal>
    </InformationPage>
  );
}
