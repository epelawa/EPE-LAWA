import type { Metadata } from "next";
import InformationPage from "../../components/information-page";
import GetTheApp from "../../components/app-only-page";
import Link from "../../components/site-link";
import { pageMetadata } from "../../lib/metadata";

export const metadata: Metadata = pageMetadata({
  title: "Village Square",
  description: "The Village Square is now chats and groups in the EPE LAWA app: the General Group for everyone in Epe, private chats and community groups.",
  path: "/forum",
});

/** The old forum became chats in the app; old forum links land here. */
export default function SquarePage() {
  return (
    <InformationPage title="The Village Square is in the app" description="Chats and community groups for Epe Division, in the EPE LAWA app.">
      <p>Talk with people across Epe Division in the <strong>General Group</strong>, chat privately, and create or join community groups. Private chats and groups are encrypted, with a history key we hold so they restore on a new phone.</p>
      <ul className="square-features" aria-label="What the Village Square offers">
        <li><strong>General Group</strong><span>One conversation for everyone in Epe Division, kept civil by the community guidelines.</span></li>
        <li><strong>Private chats</strong><span>Message people you know, one to one.</span></li>
        <li><strong>Community groups</strong><span>Your street, school, church, mosque or trade, with an invite link you control.</span></li>
        <li><strong>Encrypted chats</strong><span>Private chats and groups are encrypted in the app, with a history key we hold so they restore on a new phone.</span></li>
      </ul>
      <GetTheApp />
      <h2>On the website meanwhile</h2>
      <ul className="square-links">
        <li><Link href="/news">Read the latest Epe news</Link></li>
        <li><Link href="/business-directory">Find a local business</Link></li>
        <li><Link href="/map">Ask Map AI for directions</Link></li>
        <li><Link href="/guidelines">Read the community guidelines</Link></li>
      </ul>
      <p className="square-note">The old forum discussions are no longer published. Links to old threads bring you here.</p>
    </InformationPage>
  );
}
