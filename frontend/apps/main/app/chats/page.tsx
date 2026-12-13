import type { Metadata } from "next";
import InformationPage from "../../components/information-page";
import GetTheApp from "../../components/app-only-page";

export const metadata: Metadata = {
  title: "Chats",
  description: "Your chats and groups are in the EPE LAWA app.",
  robots: { index: false, follow: true },
};

/** Chat links (shared or from a notification) opened in a browser. */
export default function ChatsPage() {
  return (
    <InformationPage title="Chats are in the app" description="Your chats and groups are in the EPE LAWA app.">
      <p>Chats are encrypted on your phone, and EPE LAWA holds a history key so your messages restore on a new phone. Chat with people in the EPE LAWA app.</p>
      <GetTheApp />
    </InformationPage>
  );
}
