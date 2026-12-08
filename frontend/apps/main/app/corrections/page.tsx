import type { Metadata } from "next";
import InformationPage from "../../components/information-page";
import Link from "../../components/site-link";
import { pageMetadata } from "../../lib/metadata";

export const metadata: Metadata = pageMetadata({
  title: "Corrections",
  description: "How to report a mistake in an EPE LAWA story or history entry, and how corrections are reviewed and shown.",
  path: "/corrections",
});

export default function CorrectionsPage() {
  return (
    <InformationPage kicker="Trust" title="Corrections" description="We correct mistakes openly. Here is how to tell us and what happens next.">
      <p className="legal-date"><strong>Last updated:</strong> 26 November 2026</p>

      <h2>Report a mistake in a story</h2>
      <p>Every news story ends with a <strong>Report a correction</strong> form. Tell us what is wrong in a sentence or two, and how you know if you can. Members can report while signed in; anyone else adds a name and an email address so an editor can follow up. Neither is published.</p>
      <p><Link href="/news">Find the story in the news</Link> and scroll to the end to use the form.</p>

      <h2>Correct a community history entry</h2>
      <p>For Ìtàn Ilú Mi entries, use the <Link href="/itan-ilu-mi/correction">history correction form</Link>. You can also ask for something to be removed, for example a family detail that should not have been shared.</p>

      <h2>Wrong business or place details</h2>
      <p>Open a <Link href="/support">support ticket</Link> and choose &ldquo;Business directory listing&rdquo;, or use the correction option on the map. A reviewer checks every report.</p>

      <h2>What happens next</h2>
      <ol>
        <li>An editor reads every report. Reports are private and are not shown on the site.</li>
        <li>The claim is checked against the sources for the story or entry.</li>
        <li>If the story was wrong, it is corrected and a dated correction note is shown with it, saying what changed.</li>
        <li>Small fixes that do not change the meaning, such as a spelling, may be made without a note.</li>
      </ol>

      <h2>Our standards</h2>
      <p>Corrections follow our <Link href="/editorial-policy">editorial policy</Link>. We do not remove an opinion only because someone disagrees with it, and we do not quietly rewrite a story to hide a mistake.</p>
    </InformationPage>
  );
}
