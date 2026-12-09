import InformationPage from "../../components/information-page";
import EditableLegal from "../../components/editable-legal";
import type { Metadata } from "next";
import Link from "../../components/site-link";
import { pageMetadata } from "../../lib/metadata";

const description = "The agreement between you and EPE LAWA for using the website, the app, chats, listings and stores.";

export const metadata: Metadata = pageMetadata({ title: "Terms", description, path: "/terms" });

export default function TermsPage() {
  return (
    <InformationPage kicker="Legal" title="Terms of use" description={description}>
      <EditableLegal page="terms">
      <p className="legal-date"><strong>Last updated:</strong> 10 December 2026</p>

      <aside className="legal-glance">
        <h2>At a glance</h2>
        <ul>
          <li><strong>Be yourself and be fair.</strong> One account per person, your own details, and no abuse, spam or scams.</li>
          <li><strong>You are responsible for what you post and send</strong>, including in encrypted chats.</li>
          <li><strong>Paid plans and storefronts</strong> are priced when you order, start when they are paid and approved, and run for the time you paid for.</li>
          <li><strong>Businesses sell their own products.</strong> EPE LAWA lists them but is not part of the sale.</li>
          <li><strong>AI answers, maps and estimates can be wrong.</strong> In an emergency, call 112 first.</li>
        </ul>
      </aside>

      <h2>1. Agreement</h2>
      <p>These terms are an agreement between you and EPE LAWA ("we", "us") for using the EPE LAWA website, the EPE LAWA app for Android and iPhone, and the services we provide through them, including chats, listings and storefronts (together, "the service"). By using the service, creating an account or submitting anything, you accept these terms, our <Link href="/privacy">Privacy policy</Link> and our <Link href="/guidelines">Community guidelines</Link>. If you do not accept them, do not use the service.</p>

      <h2>2. Who can use EPE LAWA</h2>
      <p>You must be at least 13 years old to create an account. If you are under 18, use the service only with a parent's or guardian's permission. Businesses that list with us or open a storefront must be run by someone aged 18 or over who is allowed to act for the business.</p>

      <h2>3. Your account</h2>
      <h3>3.1 Keeping it safe</h3>
      <p>Give accurate details, keep one account per person, and keep your password private. You are responsible for everything done with your account. Do not use a name, handle, photo or business you have no right to use, and do not pretend to be another person, business or member of our staff.</p>
      <h3>3.2 Your phone</h3>
      <p>When you sign out of the app, the phone stays linked to your account so your chats are there when you sign back in. Anyone who can open your unlocked phone may be able to read what is saved on it, so keep your screen lock on and use the app lock if you share your phone. If a phone you do not recognise appears in Me → Privacy → Chat devices, remove it and change your password.</p>
      <h3>3.3 Suspension and closing an account</h3>
      <p>We may restrict, suspend or close an account, or remove content, if these terms or the guidelines are broken, if the law requires it, or to protect people or the service. Where it is safe and practical we will tell you why. You can stop using the service or delete your account at any time.</p>

      <h2>4. Acceptable use</h2>
      <p>You agree not to:</p>
      <ul>
        <li>use the service for anything unlawful, fraudulent, threatening, hateful, harassing, defamatory or obscene;</li>
        <li>share content you have no right to share, including other people's private information, messages, photos or voice notes, or copyrighted work without permission;</li>
        <li>present something you know is false as fact;</li>
        <li>send spam, run scams, create fake accounts or advertise without our permission;</li>
        <li>sell or promote illegal, counterfeit, stolen or dangerous goods or services;</li>
        <li>attack, probe or overload the service, get around its security, or scrape it with automated tools without our written permission; or</li>
        <li>republish a whole story or page from EPE LAWA as your own.</li>
      </ul>

      <h2>5. Chats in the Village Square</h2>
      <h3>5.1 Your messages</h3>
      <p>You are responsible for everything you send, including in encrypted chats. Encryption keeps your messages private; it does not make breaking these terms or the guidelines acceptable. If you report a message, its text is shared with our moderators so they can act on it.</p>
      <h3>5.2 Groups and channels</h3>
      <p>The person who creates a group and its admins decide who can join, post and stay, and they must follow these terms when they moderate. Automatic welcome messages and new-member alerts are part of how groups work. We may restrict, disable or remove any group, channel or member that breaks these terms.</p>
      <h3>5.3 Invites, numbers and mentions</h3>
      <p>Add only a phone number that belongs to you, and invite people from your contacts only if they would welcome it; repeated unwanted invites are spam. Use @all only when a message matters to everyone, because it reaches every member, even those who muted the chat.</p>
      <h3>5.4 What deleting can and cannot undo</h3>
      <p>"Delete for everyone", "Clear chat" and disappearing messages remove messages from the service, but they cannot undo copies, screenshots, forwards or exports that other people made first. You are responsible for your chat backup password and for any chat files you export; we cannot recover a lost backup password.</p>

      <h2>6. Content you submit</h2>
      <h3>6.1 Ownership and licence</h3>
      <p>You keep ownership of what you create. By submitting it, you give EPE LAWA a worldwide, royalty-free licence to store, review, edit, publish, adapt and show it as part of running and promoting the service, and to keep archive copies. The licence ends for material you remove, except copies already published, kept for moderation, audit or legal reasons, or shared while it was public.</p>
      <h3>6.2 Your promise</h3>
      <p>You promise that what you submit is yours or that you have permission to share it, that it breaks no law and no one's rights, and that anything you present as fact is true to the best of your knowledge.</p>
      <h3>6.3 Review</h3>
      <p>History, tourism, event, business, product and store submissions are reviewed before they appear; sending something is not approval. We may edit, decline or remove any content, and we keep a record of these decisions.</p>

      <h2>7. Our content and news</h2>
      <p>Text, photographs, video and other material on EPE LAWA belong to us or to the person credited. You may read, share links to and fairly quote anything public, with credit and a link back. Republishing a whole piece, or using our content commercially, needs our permission. The EPE LAWA name, logo and design may not be used without permission.</p>
      <p>To keep the service fast and current, news stories are kept for the month they are published in and are deleted, with their comments, likes and pictures, when that month ends.</p>

      <h2>8. Accuracy and no professional advice</h2>
      <p>We work to report accurately, name our sources and correct mistakes openly, but we cannot promise that everything is complete, current or right for your situation. Listings, storefronts, tourism records, maps, travel times and community posts are for information only; check directly before you rely on them. Nothing on EPE LAWA is legal, medical, financial or other professional advice.</p>
      <p>Links, embedded maps and other services from third parties are there for convenience. Their own terms apply, and we are not responsible for their content or availability.</p>

      <h2>9. AI-written stories, pictures and replies</h2>
      <p>Some news is written by our AI assistant from other outlets' public reports and is marked as written by the EPE LAWA AI desk. It is told to rewrite rather than copy, to keep only facts the reports support, and to hold back anything it cannot check, but it can still make mistakes. A cover picture may come from a source report, be a freely licensed photo, or be an AI-generated illustration that shows the topic rather than the actual event. Use the correction form under any story to report an error.</p>
      <p>Replies to enquiries and support tickets may be written by the AI assistant and will say so. An AI reply is information only, not a promise, offer or decision: only a member of staff can agree prices, refunds, removals or corrections. You can ask for a person at any time.</p>

      <h2>10. Map AI and Emergency help</h2>
      <p>Map AI answers, routes and travel times are estimates and can be wrong. The Emergency help screen is a convenience, not an emergency service. In an emergency, call 112 or the local emergency services first.</p>

      <h2>11. Business listings</h2>
      <p>Listings describe independent businesses. We do not own, run, endorse or guarantee any listed business, product or service, and we are not part of any arrangement between you and a business. A verification mark means a reviewer recorded what was checked and when; it is not a guarantee. Any message you send through a listing simply goes to that business.</p>

      <h2>12. Paid plans and storefronts</h2>
      <h3>12.1 What you are buying</h3>
      <p>Listing plans, add-ons and storefronts are services bought from EPE LAWA. A storefront lets a business show its products, prices and stock and take orders by WhatsApp or phone. The price is the one shown when you order, set by us; later price changes never affect an order already placed. Codes and discounts apply only as stated.</p>
      <h3>12.2 Paying</h3>
      <p>You can pay by bank transfer to the account shown in the app, sending your reference and proof of payment, which an admin confirms, or online by card or bank through our payment provider, whose own terms also apply. We may switch either method on or off. We never ask for your card PIN or password.</p>
      <h3>12.3 When it starts and ends</h3>
      <p>A plan or storefront starts after payment is confirmed and the listing is approved, and runs for the period you paid for. Storefronts are monthly: you will be reminded before the month ends, and a storefront that is not renewed is paused, not deleted, until you pay again. We may pause or end a plan or storefront that breaks these terms or the guidelines.</p>
      <h3>12.4 Refunds</h3>
      <p>Because a plan or storefront starts as soon as it is activated, payments are not refundable once it is live, except where we could not provide it, you were charged twice or in error, or the law requires a refund. To ask for a refund, open a support ticket within 14 days of paying. Approved refunds are paid back the same way you paid.</p>
      <h3>12.5 On iPhone</h3>
      <p>Where App Store rules require it, the iPhone app does not show plan prices, bank details or payment buttons. You can pay on the EPE LAWA website, or the admin agrees the plan and price with you directly.</p>

      <h2>13. Buying from a store</h2>
      <p>Products in a storefront are sold by that business, not by EPE LAWA. Prices, stock, delivery, quality, returns and payment are agreed between you and the business, usually on WhatsApp or by phone. Check the details before you pay anyone. If a store misleads people or sells something it should not, report it and we will review it.</p>
      <p>Businesses must describe products honestly, show real prices, keep stock up to date, honour the orders they accept, and sell only what they are allowed to sell.</p>

      <h2>14. Support tickets and alerts</h2>
      <p>Support tickets are for help with the service. Each one has a private link: keep it to yourself, because anyone with it can read and reply. Never include passwords, PINs or card details. Alerts are optional and free; we decide which stories and programmes get one, and delivery depends on your phone, browser and network, so we cannot promise every alert arrives on time.</p>

      <h2>15. The app, updates and offline use</h2>
      <p>The app is installed through Google Play or the App Store, whose own terms also apply. Some updates may be required before the app can be used again; "Update automatically" only opens the store when you are on Wi-Fi. Chats and pages saved on your phone may be out of date until you reconnect, and a message only counts as sent once it shows as sent.</p>

      <h2>16. Availability and changes</h2>
      <p>The service is provided as it is and may be unavailable while it is improved, maintained or paused. We may change, suspend or end any part of it. Features we describe but have not switched on are not a promise of a date. We may update these terms; the current version is always on this page with its date, and continuing to use the service after a change means you accept it.</p>

      <h2>17. Disclaimers</h2>
      <p>To the fullest extent the law allows, the service and its content are provided "as is" and "as available", without warranties of any kind, including accuracy, fitness for a particular purpose and non-infringement. We do not promise that the service will be uninterrupted, secure or free of errors.</p>

      <h2>18. Limitation of liability</h2>
      <p>To the fullest extent the law allows, EPE LAWA and its team are not liable for indirect, incidental, special or consequential loss, or for loss of profit, data, goodwill or opportunity, arising from the service or its content, or from any dealing between you and a business. For a paid plan or storefront, our total liability is limited to the amount you paid us for it in the three months before the claim; for the free service it is limited to the lowest amount the law allows.</p>
      <p>Nothing in these terms limits liability that cannot be limited under Nigerian law, or your rights under the Federal Competition and Consumer Protection Act and other mandatory consumer law.</p>

      <h2>19. Indemnity</h2>
      <p>You agree to cover our reasonable losses and legal costs from claims caused by content you submit, products you sell, your breach of these terms or your misuse of the service, except where we caused them.</p>

      <h2>20. Governing law and disputes</h2>
      <p>These terms are governed by the laws of the Federal Republic of Nigeria, and the courts of Lagos State have jurisdiction over any dispute. Before going to court, please try to settle the matter with us through a <Link href="/support">support ticket</Link> or the <Link href="/contact">Contact page</Link>.</p>

      <h2>21. General</h2>
      <p>If any part of these terms cannot be enforced, the rest still applies. If we delay enforcing a right, we do not lose it. These terms, the <Link href="/privacy">Privacy policy</Link> and the <Link href="/guidelines">Community guidelines</Link> are the whole agreement between you and us about the service.</p>

      <h2>22. Contact</h2>
      <p>Questions about these terms: open a <Link href="/support">support ticket</Link> or see the <Link href="/contact">Contact page</Link>.</p>
      </EditableLegal>
    </InformationPage>
  );
}
