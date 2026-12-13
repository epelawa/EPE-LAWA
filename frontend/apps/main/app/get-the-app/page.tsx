import type { Metadata } from "next";
import InformationPage from "../../components/information-page";
import { PLAY_STORE_URL } from "../../lib/app-store";
import { pageMetadata } from "../../lib/metadata";

export const metadata: Metadata = pageMetadata({
  title: "Get the EPE LAWA app",
  description: "The EPE LAWA app for Android: chats and community groups, live radio, breaking-news alerts, the map, businesses and events for Epe Division.",
  path: "/get-the-app",
});

const FEATURES: ReadonlyArray<readonly [string, string]> = [
  ["The Village Square", "The General Group for everyone in Epe, private chats and community groups. Private chats and groups are encrypted, with a history key we hold so they restore on a new phone."],
  ["Live radio", "Radio Lagos, Guts FM and Eagle FM, playing in the background while you use your phone."],
  ["Alerts you choose", "Breaking news and the topics you follow, and nothing else."],
  ["Find your way", "The map, places to visit, businesses and events, with directions."],
];

/** Download page linked from the header, the homepage and the old forum. */
export default function GetTheAppPage() {
  return (
    <InformationPage kicker="The EPE LAWA app" title="Epe Division in your pocket" description="Chats, live radio, news alerts, the map and the business directory in one app.">
      <p><a className="btn-primary" href={PLAY_STORE_URL} rel="noopener">Get EPE LAWA on Google Play</a></p>
      <p>Free on Android. The iPhone app is on its way. Already have it? Links to chats and group invites open straight in the app.</p>
      <h2>What&apos;s in the app</h2>
      <dl className="app-features">
        {FEATURES.map(([title, text]) => <div key={title}><dt>{title}</dt><dd>{text}</dd></div>)}
      </dl>
      <h2>Your account works everywhere</h2>
      <p>Sign in with the same account on the website and in the app. Saved stories, your business listings and your history contributions follow you.</p>
      <h2>Phones and data</h2>
      <p>The app keeps recent news, the map and directory details for when your connection drops, and radio streams use as little data as they can.</p>
    </InformationPage>
  );
}
