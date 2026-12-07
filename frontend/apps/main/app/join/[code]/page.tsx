import type { Metadata } from "next";
import InformationPage from "../../../components/information-page";
import GetTheApp from "../../../components/app-only-page";

export const metadata: Metadata = {
  title: "Group invite",
  description: "You're invited to a group in the EPE LAWA app.",
  robots: { index: false, follow: false },
};

/** Group invite links (QR and shared links). The code itself is checked in the app. */
export default function JoinPage() {
  return (
    <InformationPage title="You're invited to a group" description="Open this link on your phone to see the group and join it in the EPE LAWA app.">
      <p>Group chats are in the app. Install it, sign in, then open this invite link again.</p>
      <GetTheApp />
    </InformationPage>
  );
}
