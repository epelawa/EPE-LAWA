import type { Metadata } from "next";
import InformationPage from "../../../components/information-page";
import GetTheApp from "../../../components/app-only-page";

export const metadata: Metadata = {
  title: "Add a friend",
  description: "Someone shared their EPE LAWA QR code with you.",
  robots: { index: false, follow: false },
};

/** Personal QR codes (scanned with a phone's camera). The code itself is checked in the app. */
export default function FriendPage() {
  return (
    <InformationPage title="Add a friend on EPE LAWA" description="Open this link on your phone to add them as a friend in the EPE LAWA app.">
      <p>Friends and chats are in the app. Install it, sign in, then scan the QR code again (or open this link).</p>
      <GetTheApp />
    </InformationPage>
  );
}
