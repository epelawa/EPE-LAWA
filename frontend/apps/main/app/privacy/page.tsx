import InformationPage from "../../components/information-page";
import EditableLegal from "../../components/editable-legal";
import type { Metadata } from "next";
import Link from "../../components/site-link";
import { pageMetadata } from "../../lib/metadata";
import { CONTACT_EMAIL } from "../../lib/site-identity";

const description = "How EPE LAWA collects, uses, shares, protects and deletes personal data on the EPE LAWA app and epelawa.com.";

export const metadata: Metadata = pageMetadata({ title: "Privacy", description, path: "/privacy" });

export default function PrivacyPage() {
  const intake = process.env.ENQUIRY_INTAKE_ENABLED === "true";
  return (
    <InformationPage kicker="Legal" title="Privacy policy" description={description}>
      <EditableLegal page="privacy">
      <p className="legal-date"><strong>Last updated:</strong> 16 December 2026</p>

      <aside className="legal-glance">
        <h2>Key points</h2>
        <ul>
          <li><strong>We collect only what the service needs</strong> to run your account, chats, listings, stores and alerts.</li>
          <li><strong>We do not sell personal data</strong>, show third-party advertising, or use advertising identifiers. We do count visits to the website, using a random key kept in your browser rather than an IP address or your account, so we can tell how many people visited and never who they were.</li>
          <li><strong>All data is encrypted in transit.</strong> Personal chats, groups and Saved Messages are encrypted, and we hold a history key so they can be restored on a new phone. The General chat and public channels are encrypted in transit and at rest.</li>
          <li><strong>Sensitive permissions are optional</strong> and are requested only when you use the feature that needs them.</li>
          <li><strong>You can delete your account and data at any time</strong>, in the app or at epelawa.com/delete-account.</li>
        </ul>
      </aside>

      <h2>1. About this policy</h2>
      <p>This privacy policy explains how EPE LAWA ("EPE LAWA", "we", "us", "our") collects, uses, shares, protects and deletes personal data when you use the EPE LAWA mobile app for Android and iOS (package name com.epelawa.mobile), the website epelawa.com, and the services offered through them (together, the "Service").</p>
      <p>EPE LAWA is a news and community service for Epe Division, Lagos State, Nigeria. EPE LAWA is the data controller responsible for your personal data. We process personal data in line with the Nigeria Data Protection Act 2023 (NDPA) and, where they apply to you, other data protection laws.</p>
      <p>By using the Service you acknowledge this policy. If you do not agree with it, please do not use the Service. This policy should be read together with our <Link href="/terms">Terms of use</Link>.</p>

      <h2>2. Data we collect</h2>
      <p>The table of categories below matches the "Data safety" section of our app listing. Some data is required to use a feature; everything else is optional and is clearly marked.</p>

      <h3>2.1 Personal information</h3>
      <ul>
        <li><strong>Name, email address and user IDs:</strong> your display name, email address, handle and account ID, collected when you create an account. Required for an account; reading news, listening to radio and browsing places need no account.</li>
        <li><strong>Phone number (optional):</strong> if you choose to add one so people can find you, your phone converts it into a one-way scrambled code (a cryptographic hash) and only that code is sent to and stored by us. You can remove it at any time in Me → Privacy → Chat privacy.</li>
        <li><strong>Profile details (optional):</strong> a profile photo and a short bio.</li>
        <li><strong>Sign in with Google or Apple (optional):</strong> Google or Apple shares your name, email address and, for Google, your profile photo. We never receive your Google or Apple password, and Google sign-in does not give us your phone number. With Apple you may choose to hide your email address.</li>
        <li><strong>Business details (optional):</strong> if you list a business or open a store, the business name, address, contact details, opening hours, photos, products and prices you provide. These are published after review.</li>
      </ul>

      <h3>2.2 Financial information</h3>
      <ul>
        <li><strong>Purchase history:</strong> if you buy a listing plan or a store subscription from us, we keep the order number, plan, price, discount, payment method, payment reference, dates and status.</li>
        <li><strong>Payment information:</strong> online card and bank payments are processed by our licensed payment provider, which receives your payment details directly. We never receive or store your full card number, CVV, PIN or banking password. If you pay by bank transfer, we keep the proof of payment you send us.</li>
      </ul>

      <h3>2.3 Location</h3>
      <ul>
        <li><strong>Location while using the app (Android and iOS):</strong> used to show distances, answer Map AI questions, show "near me" results, share a location in a chat when you choose to, and give turn-by-turn directions. Before a Map AI question is sent, your position is rounded on your phone to about 10 metres in the app (about 110 metres on the website). We do not store your location history or link your location to your account.</li>
        <li><strong>Keeping a journey going with the screen locked (Android):</strong> when you start a journey, Android runs a visible foreground service with a "Journey in progress" notification, which keeps giving directions while your screen is locked or you are in another app. The app does not request Android's background location permission. The service runs only while a journey is active, and it stops when you arrive or tap Stop. This location is used on your phone for directions and is not stored with your account or shared.</li>
        <li><strong>Keeping a journey going with the app closed (iOS):</strong> on iOS only, if you choose "Allow all the time", the app keeps giving directions when it is closed or not in use. This happens only while a journey is running, and it stops when you arrive or tap Stop. This location is used on your phone for directions and is not stored with your account or shared. You will see an explanation and be asked to agree before the system permission request appears.</li>
      </ul>

      <h3>2.4 Messages</h3>
      <ul>
        <li><strong>Chats:</strong> messages, reactions and attachments you send in the Village Square. Personal chats, groups and Saved Messages are encrypted, and we hold a history key for them (see section 4). The General chat and public channels are not encrypted that way: they are stored readable and our moderators can read them.</li>
        <li><strong>Support tickets and enquiries:</strong> your name, email address, topic and messages when you open a support ticket. {intake ? "When you use the contact, advertising or correction forms we also keep your name, email address, any phone number you choose to share and your message." : "When you suggest a correction to a story we keep your report and, if you are not signed in, the name and email address you give."}</li>
      </ul>

      <h3>2.5 Photos, videos, audio and files</h3>
      <ul>
        <li><strong>Photos and videos:</strong> only the images and videos you choose to upload, for example a profile photo, a post, a listing, a product or a chat attachment. Photos may be resized and compressed before upload.</li>
        <li><strong>Voice notes:</strong> recordings you choose to send in a chat, encrypted in personal and group chats.</li>
        <li><strong>Spoken questions:</strong> when you speak a Map AI question, your phone converts the speech to text. We receive the text only, never the recording.</li>
        <li><strong>Files and documents:</strong> files you choose to send in a chat.</li>
      </ul>

      <h3>2.6 Contacts</h3>
      <ul>
        <li><strong>Phone numbers in your contacts (optional):</strong> only if you use "Find people from my contacts" and grant contacts permission. Each number is converted into a scrambled code on your phone and only those codes are sent to us to check for matches with members who chose to be findable. Contact names and numbers never leave your phone, and we do not store your contact list. Lookups are limited to 3,000 numbers a day, and the record of how many you looked up is deleted after 3 days. You will see an explanation and be asked to agree before the system permission request appears.</li>
      </ul>

      <h3>2.7 App activity</h3>
      <ul>
        <li><strong>Content you create:</strong> comments, posts, likes, history and tourism contributions, events, listings and products, with your display name and handle.</li>
        <li><strong>Stored only on your phone:</strong> saved stories, reading history, reading streak, recent searches, recent emoji and stickers, and your settings. This information is not sent to us.</li>
      </ul>

      <h3>2.8 App information and performance</h3>
      <ul>
        <li><strong>Crash logs and diagnostics:</strong> when the app or website hits an error, it sends a short technical report (what went wrong, on which screen and the app version). Reports are not linked to your name, email address or account, anything that looks like personal data is removed before saving, and reports are deleted after 60 days.</li>
        <li><strong>Technical logs:</strong> our hosting and account-service providers process technical data such as IP address, device type, operating system and request details to deliver the Service, secure accounts, prevent abuse and investigate failures.</li>
      </ul>

      <h3>2.9 Device identifiers</h3>
      <ul>
        <li><strong>Push notification token (optional):</strong> if you allow notifications, the app registers a token with Google's or Apple's push notification service so we can send the alerts you choose. Turning alerts off deletes the token.</li>
        <li><strong>Chat device keys:</strong> each phone you use for chats creates its own encryption keys and a device identifier, so messages can be delivered to it. The private keys never leave your phone.</li>
        <li><strong>No advertising ID:</strong> the app does not access the Android advertising ID or the iOS identifier for advertisers, and does not track you across other apps or websites.</li>
      </ul>

      <h3>2.10 Cookies and similar technologies</h3>
      <p>The website uses essential session cookies to keep you signed in securely, and small storage entries for choices such as your alerts and cookie preferences. We have no third-party analytics or advertising trackers and no advertising cookies, on the website or in the app.</p>
      <p>We do measure how many people visit, so we know the site is being used. When you load a page your browser creates a random key that is saved in your browser's local storage and sends it to us at most once a day. We store only that key and the date, with a rule that counts it once per browser per day. The key is not your IP address, your account, your name or anything derived from them, and it is not linked to your account. Only staff with content, business-review or moderation permissions can read the result, and what they see is a count per day, never a list of keys.</p>
      <p>Article view counts use the same random key, so we can tell that an article was read without recording who read it.</p>

      <h2>3. How we use your data</h2>
      <p>We use personal data only for the following purposes:</p>
      <ul>
        <li><strong>To provide the Service:</strong> creating and managing your account, delivering chats, publishing your content, listings and stores, processing orders and payments, and sending the alerts you asked for.</li>
        <li><strong>To communicate with you:</strong> account emails, security notices, replies to support tickets and enquiries, and important changes to the Service or this policy.</li>
        <li><strong>To keep the Service safe:</strong> preventing fraud, spam and abuse, moderating content, enforcing our Terms and protecting members.</li>
        <li><strong>To maintain and improve the Service:</strong> fixing errors and keeping the Service reliable, using the crash reports described above.</li>
        <li><strong>To meet legal obligations:</strong> keeping financial records and responding to lawful requests.</li>
      </ul>
      <p>We do not use personal data for third-party advertising, we do not sell or rent it, and we do not use it to build advertising profiles.</p>

      <h2>4. Chats and encryption</h2>
      <p>Messages, photos, videos, voice notes, files, stickers, locations and link previews in personal chats, groups and Saved Messages are encrypted on your phone before they are sent. So that your messages also appear on a new or replacement phone straight away, even if your other phone is lost or switched off, we also keep an encrypted copy of each message under a history key that EPE LAWA holds and gives only to the people in that chat. That means EPE LAWA <strong>can</strong> access and restore these chats: we can read the encrypted copy with the key we hold. Our staff do not open these copies in the ordinary course of business, only when a member reports a message to us or where the law requires it. People who join a group later cannot see its earlier messages.</p>
      <p>To deliver messages we process metadata: who is in each chat, who sent each message and when, delivery and read times, reactions, and the size and type of attachments.</p>
      <p>On your phone, recent messages, unsent messages and drafts are stored encrypted with a key held in your phone's secure keystore. When you sign out, the phone stays linked to your account so your chats are there when you sign back in; if a different account signs in on that phone, everything saved for you on it is wiped. Sealed copies addressed to a single phone are deleted from our servers after 30 days. A chat backup is sealed with a password you choose before it leaves your phone; we cannot open it or recover the password.</p>
      <p>"Delete for everyone" removes a message and its encrypted copy from our servers, and disappearing messages are erased when their timer ends. People may have saved, forwarded or screenshotted a message before it was deleted. If you report a message in an encrypted chat, its text is sent to our moderators with your report. "Export chat" creates an unencrypted file on your phone.</p>
      <p>In Chat privacy you control who sees your last seen, online status, profile photo and bio, whether you send read receipts and typing indicators, and who can add you to groups. Members of a group can see its member list.</p>

      <h2 id="android-app">5. App permissions</h2>
      <p>The app asks for each permission only when you first use the feature that needs it. Every permission is optional: if you refuse, the rest of the app keeps working. You can change your choice at any time in your phone's settings.</p>
      <ul>
        <li><strong>Location (while using the app):</strong> distances, Map AI, "near me" results, sharing a location in a chat, journeys and the Emergency help screen.</li>
        <li><strong>Journey notification (Android):</strong> a foreground service with a visible "Journey in progress" notification, which keeps the directions running with the screen locked or another app open. Android background location permission is not requested.</li>
        <li><strong>Location (all the time, iOS only):</strong> only to keep giving directions during an active journey when the app is closed or not in use, as described in section 2.3.</li>
        <li><strong>Camera:</strong> taking photos for your profile, posts, listings, products and chats, and scanning chat invite QR codes. Staff also use it to broadcast live news.</li>
        <li><strong>Photos and media:</strong> choosing photos and videos to upload. Only the items you pick are accessed.</li>
        <li><strong>Microphone and speech recognition:</strong> recording voice notes and asking Map AI a spoken question.</li>
        <li><strong>Contacts:</strong> only for "Find people from my contacts", as described in section 2.6.</li>
        <li><strong>Notifications:</strong> news, radio, chat and account alerts that you can manage in Settings.</li>
        <li><strong>Face ID, fingerprint or device lock:</strong> app lock and locked chats. Your phone checks your biometrics; we never receive them.</li>
      </ul>

      <h2>6. Google user data</h2>
      <p>If you sign in with Google, we receive only your name, email address and profile photo, and use them only to create and secure your EPE LAWA account and show your profile. EPE LAWA's use and transfer of information received from Google APIs adheres to the <a href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</a>, including the Limited Use requirements. We do not use Google user data for advertising, do not sell it, and do not allow people to read it except where you ask us to, for security purposes, or where the law requires it.</p>

      <h2>7. Our AI assistant</h2>
      <p>We use an AI assistant, run on models from third-party AI providers, to draft news rewritten from public reports, answer enquiries and support tickets, check comments for spam and abuse, check submitted businesses against public information, and answer Map AI questions. AI-written stories and replies are always labelled. When the assistant handles your enquiry, ticket, comment, submission or Map AI question, the relevant text (and your first name, so it can greet you) is sent to the AI provider. We never send passwords, payment details, your contacts, your encrypted chats or your full account record. Popular Map AI questions and answers are cached without any account or device details. Legal, privacy, payment, safety and correction matters are always handled by a person, and you can ask for a person at any time.</p>

      <h2>8. Legal bases</h2>
      <p>We rely on the following legal bases under the NDPA:</p>
      <ul>
        <li><strong>Contract:</strong> to provide the Service you signed up for, including your account, chats, listings, stores and orders.</li>
        <li><strong>Consent:</strong> for optional features such as location, contacts lookup, phone number, notifications and newsletters. You can withdraw consent at any time without affecting earlier processing.</li>
        <li><strong>Legitimate interests:</strong> security, fraud and abuse prevention, moderation and fixing errors, balanced against your rights.</li>
        <li><strong>Legal obligation:</strong> keeping financial records and responding to lawful requests.</li>
      </ul>

      <h2>9. How we share data</h2>
      <p>We do not sell personal data. We share it only as follows:</p>
      <ul>
        <li><strong>Service providers</strong> who process data on our behalf, under contract and only to run the Service: our hosting and account-service providers, database and media storage, email delivery, live video streaming, Google's and Apple's push notification services, our payment provider and the AI providers described in section 7.</li>
        <li><strong>Other members and the public,</strong> for the content you choose to publish, such as your profile, posts, comments, listings and store.</li>
        <li><strong>Businesses you contact,</strong> when you choose to message, call or order from a business or store, for example on WhatsApp. WhatsApp's own terms and privacy policy apply to those conversations.</li>
        <li><strong>Authorities,</strong> when we are required to by law, court order or a valid government request, or where it is necessary to protect someone's life or safety.</li>
        <li><strong>A successor,</strong> if EPE LAWA is reorganised or transferred, in which case this policy will continue to apply to your data.</li>
      </ul>

      <p>Public enquiry and support email forms use Cloudflare Turnstile to check for automated spam. Cloudflare processes browser and network signals for this security check. We verify the resulting token on the server; we do not send your message or email address to Turnstile. Our email-abuse limits use keyed, scrambled identifiers for recipient addresses rather than storing those addresses in rate-limit records.</p>

      <h2>10. International transfers</h2>
      <p>Some of our service providers store or process data outside Nigeria, including in the European Union and the United States. Where this happens we rely on appropriate safeguards recognised under the NDPA, such as standard contractual clauses, and transfer only the data needed to run the Service.</p>

      <h2>11. How we protect your data</h2>
      <ul>
        <li>All data is encrypted in transit using HTTPS (TLS).</li>
        <li>Data is stored with providers that encrypt it at rest.</li>
        <li>Personal and group chats are encrypted, and data saved on your phone is encrypted with a key held in its secure keystore.</li>
        <li>Passwords are stored only as one-way hashes, and phone numbers only as scrambled codes.</li>
        <li>Access to personal data is limited to authorised staff, staff actions are logged, and database access rules keep private data private.</li>
      </ul>
      <p>No method of transmission or storage is completely secure. If a personal data breach is likely to put you at risk, we will notify you and the Nigeria Data Protection Commission as the law requires.</p>

      <h2>12. How long we keep data</h2>
      <ul>
        <li><strong>Account data:</strong> for as long as your account is open, then deleted as described in section 13.</li>
        <li><strong>Chats:</strong> until they are deleted, disappear or the account is deleted. Single-phone sealed copies are deleted after 30 days.</li>
        <li><strong>Contacts lookup count:</strong> 3 days. Contact lists are never stored.</li>
        <li><strong>News stories:</strong> deleted, with their comments, likes and images, at the end of the month they are published in.</li>
        <li><strong>Orders and payment records:</strong> for as long as Nigerian tax and accounting law requires.</li>
        <li><strong>Support tickets:</strong> resolved tickets may be deleted after 24 months.</li>
        <li><strong>Crash reports:</strong> 60 days.</li>
        <li><strong>Push tokens:</strong> until you turn alerts off, delete your account, or the push service reports them expired.</li>
        <li><strong>Moderation and security records:</strong> only as long as needed to review decisions and prevent abuse.</li>
      </ul>

      <h2>13. Deleting your account and data</h2>
      <p><strong>In the app:</strong> go to Account → Security → Delete account and confirm. Your account is deleted immediately and you are signed out on every phone.</p>
      <p><strong>Without the app:</strong> follow the steps on our <Link href="/delete-account">account deletion page</Link>, or email {CONTACT_EMAIL} from the address on your account with the subject "Delete my EPE LAWA account". We confirm the request came from you and delete the account within 30 days.</p>
      <p><strong>What is deleted:</strong> your sign-in details, email address, password, display name, handle, profile photo, bio, phone number code, chat encryption keys, chat backup, chat privacy settings, push tokens, and saved stories and reading history kept on your account.</p>
      <p><strong>What is kept:</strong> messages and public posts you shared with others remain visible to them so conversations still make sense, but your name, handle and photo are removed from them (you can ask us to remove specific posts). Purchase records are kept only as anonymised financial evidence for as long as the law requires; names, contact and delivery details are removed, and limited security and moderation records may be kept to prevent abuse. Data stored only on your phone is removed when you uninstall the app or clear its storage.</p>
      <p>You can also delete individual content at any time, such as a message, post, comment, listing or product, without deleting your account.</p>

      <h2>14. Your rights and choices</h2>
      <p>Subject to the NDPA, you have the right to:</p>
      <ul>
        <li>be informed about how your data is used;</li>
        <li>access your data and receive a copy (in the app, use "Download my data");</li>
        <li>correct data that is inaccurate or incomplete (most details can be edited in your profile);</li>
        <li>delete your data or your account;</li>
        <li>restrict or object to certain processing, including asking for a person rather than the AI assistant to handle your request;</li>
        <li>data portability;</li>
        <li>withdraw consent at any time, for example by turning off a permission or alerts; and</li>
        <li>complain to the Nigeria Data Protection Commission (ndpc.gov.ng).</li>
      </ul>
      <p>To exercise a right, open a <Link href="/support">support ticket</Link> and choose "Privacy or my data", or email {CONTACT_EMAIL}. A person handles every request, and we respond within 30 days. We may ask you to confirm your identity first.</p>

      <h2>15. Children</h2>
      <p>The Service is not directed at children under 13, and we do not knowingly collect personal data from children under 13. Members aged 13 to 17 should use the Service with the permission of a parent or guardian. If you believe a child under 13 has given us personal data, contact us and we will delete it.</p>

      <h2>16. Public content and third-party links</h2>
      <p>Your display name, handle and anything you post in public areas, including comments, open chats, listings and stores, can be seen by others and may be indexed by search engines. Please do not post sensitive personal data publicly. The Service links to third-party websites and services, such as maps, WhatsApp and payment pages, which have their own privacy policies; we are not responsible for their practices.</p>

      <h2>17. Changes to this policy</h2>
      <p>We may update this policy as the Service changes or the law requires. The current version is always published on this page with its "Last updated" date. If we make material changes, we will tell you in the app or by email before they take effect.</p>

      <h2>18. Contact us</h2>
      <p>For any question or request about this policy or your personal data, contact:</p>
      <ul>
        <li><strong>Data controller:</strong> EPE LAWA, Epe, Lagos State, Nigeria</li>
        <li><strong>Email:</strong> {CONTACT_EMAIL}</li>
        <li><strong>Support:</strong> open a <Link href="/support">support ticket</Link> and choose "Privacy or my data"</li>
        <li><strong>Other ways to reach us:</strong> see the <Link href="/contact">Contact page</Link></li>
      </ul>
      </EditableLegal>
    </InformationPage>
  );
}
