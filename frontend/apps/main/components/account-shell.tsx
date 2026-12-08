import type { ReactNode } from "react";
import FocusedPageControls from "./focused-page-controls";
import EpePhoto from "./epe-photo";

export default function AccountShell({
  title,
  description,
  children,
  fixedViewport = false,
  story = true,
}: {
  title: string;
  description: string;
  children: ReactNode;
  fixedViewport?: boolean;
  /** Website redesign: the photo-and-benefits column beside the form on wide screens. Off for staff sign-in. */
  story?: boolean;
}) {
  return (
    <section className={`auth-page${fixedViewport ? " auth-page--fixed-viewport" : ""}`} aria-labelledby="auth-title">
      <div className="auth-frame">
        <header className="auth-art">
          <span className="auth-art__shape auth-art__shape--left" aria-hidden="true" />
          <span className="auth-art__shape auth-art__shape--right" aria-hidden="true" />
          <span className="auth-art__texture" aria-hidden="true" />
          <FocusedPageControls />
          <div className="auth-art__heading">
            <h1 id="auth-title">{title}</h1>
            <p className="auth-art__description">{description}</p>
          </div>
        </header>
        <div className="auth-card">
          <div className="auth-card__content">{children}</div>
        </div>
      </div>
      {story ? <aside className="auth-story" aria-label="Why join EPE LAWA">
        <EpePhoto slug="43-epe-water-transportation-in-epe-town" sizes="(min-width: 1100px) 44vw, 1px" className="auth-story__photo" />
        <div className="auth-story__copy">
          <p className="kicker">One account, everywhere</p>
          <p className="auth-story__title">The voice of Epe Division.</p>
          <ul>
            <li>Comment on stories and save them for later</li>
            <li>List your business and share your town&apos;s history</li>
            <li>Chats, radio and alerts in the EPE LAWA app</li>
          </ul>
        </div>
      </aside> : null}
    </section>
  );
}
