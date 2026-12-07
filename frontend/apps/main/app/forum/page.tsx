import type { Metadata } from "next";
import InformationPage from "../../components/information-page";
import GetTheApp from "../../components/app-only-page";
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
      <p>Talk with people across Epe Division in the <strong>General Group</strong>, chat privately, and create or join community groups. Private chats and groups are end-to-end encrypted.</p>
      <p>The old forum discussions are no longer published.</p>
      <GetTheApp />
    </InformationPage>
  );
}
