import { PLAY_STORE_URL } from "../lib/app-store";

/**
 * The "get the app" block for pages that live only in the EPE LAWA app
 * (Village Square chats, group invites). On an Android phone with the app,
 * App Links open the app directly; everyone else gets the store link.
 */
export default function GetTheApp() {
  return <section className="app-only" aria-labelledby="app-only-title">
    <h2 id="app-only-title">Get the app</h2>
    <p className="app-only__lede">Free on Android. Sign in with the same account you use on this website.</p>
    <p className="app-only__actions">
      <a className="btn-primary app-only__store" href={PLAY_STORE_URL} rel="noopener">
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M4.2 2.6c-.3.3-.4.7-.4 1.2v16.4c0 .5.1.9.4 1.2l9.3-9.4-9.3-9.4Zm10.6 8 2.6-2.6L6.2 1.7c-.5-.3-1-.3-1.4-.1l10 9Zm0 2.8-10 9c.4.2.9.2 1.4-.1l11.2-6.3-2.6-2.6Zm4.3-4.1-3 1.7 2.8 2.8 3-1.7c.9-.5.9-2.3 0-2.8l-2.8 0Z" /></svg>
        Get EPE LAWA on Google Play
      </a>
    </p>
    <p>Already have it? Open this link on your phone and it opens in the app. The iPhone app is on its way.</p>
  </section>;
}
