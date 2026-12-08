import type { Metadata } from "next";
import InformationPage from "../../components/information-page";
import Link from "../../components/site-link";
import { pageMetadata } from "../../lib/metadata";

export const metadata: Metadata = pageMetadata({
  title: "Editorial policy",
  description: "How EPE LAWA reports, checks, labels and corrects the news and community history it publishes for Epe Division.",
  path: "/editorial-policy",
});

/** Trust page linked from the homepage, the footer of every story and the information sidebar. */
export default function EditorialPolicyPage() {
  return (
    <InformationPage kicker="Trust" title="Editorial policy" description="How we report, check, label and correct what we publish about Epe Division.">
      <p className="legal-date"><strong>Last updated:</strong> 26 November 2026</p>
      <p>EPE LAWA is a local news and community platform for Epe Division, Lagos State. These are the standards every story, history entry and listing is held to. The full rules for members are in our <Link href="/guidelines">community and editorial guidelines</Link>.</p>

      <h2>Accuracy and sources</h2>
      <ul>
        <li>Published reporting identifies its sources. When a source cannot be named, the story explains why.</li>
        <li>A claim that has not been checked is attributed as a claim, not presented as fact.</li>
        <li>Figures, dates and quotes are checked against the original document or recording wherever one exists.</li>
        <li>We do not invent local facts. If something cannot be confirmed, we say so or we wait.</li>
      </ul>

      <h2>Labels you will see</h2>
      <ul>
        <li><strong>Breaking</strong> marks a developing story; it is removed once the story has settled.</li>
        <li><strong>Opinion</strong> and <strong>Comment</strong> mark views rather than reporting.</li>
        <li><strong>Sponsored</strong> or <strong>Advertise here</strong> marks a paid or promotional placement. Paid placements are never presented as reporting.</li>
        <li>Stories prepared by our AI assistant are marked as written by the EPE LAWA AI desk. <Link href="/guidelines#ai">How we use AI</Link> explains the limits it works within.</li>
      </ul>

      <h2>Independence</h2>
      <p>Advertisers and sponsors do not choose, review or approve our reporting. A business that advertises with us is listed and reported on by the same rules as every other business.</p>

      <h2>Community history</h2>
      <p>Ìtàn Ilú Mi entries come from people across Epe Division. Every contribution is reviewed before it is published and credited to the person who shared it. Sensitive family details are not published by default, and contributors confirm they have permission to share the words and photos they send.</p>

      <h2>Business listings and verification</h2>
      <p>A verification mark on a business means a reviewer recorded what was checked, who checked it and when. It is not an endorsement or a guarantee of service quality. <Link href="/guidelines#verification">Read how verification works</Link>.</p>

      <h2>Photos and credits</h2>
      <p>Photos carry the name of the person who took them and their licence where one applies. Every photo used around the site is listed on the <Link href="/photo-credits">photo credits</Link> page.</p>

      <h2>Corrections</h2>
      <p>When we get something wrong we fix it openly. Corrections are dated and shown with the story they correct. <Link href="/corrections">See how corrections work</Link> or use the &ldquo;Report a correction&rdquo; form at the end of any story.</p>

      <h2>Contact the newsroom</h2>
      <p>Tips, complaints and questions about our coverage are welcome. See <Link href="/contact">contact availability</Link> for the current ways to reach us.</p>
    </InformationPage>
  );
}
