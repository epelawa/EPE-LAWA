import { PLAY_STORE_URL } from "../lib/app-store";

/**
 * The "get the app" block for pages that live only in the EPE LAWA app
 * (Village Square chats, group invites). On an Android phone with the app,
 * App Links open the app directly; everyone else gets the store link.
 */
export default function GetTheApp() {
  return <>
    <h2>Get the app</h2>
    <p><a className="btn-primary" href={PLAY_STORE_URL} rel="noopener">Get EPE LAWA on Google Play</a></p>
    <p>Already have it? Open this link on your phone and it opens in the app. The iPhone app is on its way.</p>
  </>;
}
