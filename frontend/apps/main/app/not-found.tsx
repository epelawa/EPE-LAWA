import Link from "../components/site-link";
import OpenSearchButton from "../components/open-search-button";
import FocusedPageControls from "../components/focused-page-controls";
import EpePhoto from "../components/epe-photo";
import { PageFrame } from "../components/design-system";
import type { Metadata } from "next";

/** The tab and search result say plainly what happened; a missing page is never indexed. */
export const metadata: Metadata = { title: "Page not found", robots: { index: false, follow: true } };

const POPULAR: ReadonlyArray<readonly [string, string, string]> = [
  ["/news", "News", "The latest from Epe Division"],
  ["/itan-ilu-mi", "Ìtàn Ilú Mi", "Community history"],
  ["/business-directory", "Business Directory", "Local businesses"],
  ["/tourism", "Tourism & Historical Sites", "Places to visit"],
  ["/radio", "EPE LAWA Radio", "Listen live"],
  ["/who-is-who", "Who is Who", "People of Epe"],
  ["/map", "Map & Navigation", "Find your way"],
];

/** Branded 404: Epe waters, one clear message, search and the popular sections. */
export default function NotFound() {
  return (
    <div className="focused-error-shell">
      <PageFrame className="not-found">
        <FocusedPageControls />
        <section className="not-found__hero" aria-labelledby="not-found-title">
          <div className="not-found__photo"><EpePhoto slug="26-epe-epe-waters" sizes="(min-width: 961px) 45vw, 100vw" eager /></div>
          <div className="not-found__copy">
            <p className="kicker">Error 404</p>
            <h1 id="not-found-title">Page not found.</h1>
            <p className="not-found__lede">This page has drifted off. The address may have changed, or the page may not be public. Let&rsquo;s find your way back.</p>
            <div className="ui-actions">
              <Link className="btn-primary" href="/">Back to EPE LAWA</Link>
              <OpenSearchButton />
            </div>
          </div>
        </section>
        <nav className="not-found__sections" aria-label="Popular sections">
          <h2 className="kicker">Popular sections</h2>
          <ul>
            {POPULAR.map(([href, label, note]) => <li key={href}><Link href={href}><strong>{label}</strong><span>{note}</span></Link></li>)}
          </ul>
        </nav>
      </PageFrame>
    </div>
  );
}
