import Link from "./site-link";
import type { HTMLAttributes, ReactNode } from "react";
import { ArrowRightIcon } from "./icons";

export function PageFrame({ children, className = "", ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={`ui-page ${className}`} {...props}>{children}</div>;
}

export function PageIntro({ title, description, actions, meta, kicker }: {
  title: ReactNode; description?: ReactNode; actions?: ReactNode; meta?: ReactNode;
  /** Small section label above the headline ("Business directory", "Tourism"…). */
  kicker?: ReactNode;
}) {
  return <header className="ui-page-intro"><div className="ui-page-intro__copy">{kicker ? <p className="ui-page-intro__kicker">{kicker}</p> : null}<h1>{title}</h1>{description ? <div className="ui-page-intro__description">{description}</div> : null}{meta ? <div className="ui-meta">{meta}</div> : null}</div>{actions ? <div className="ui-page-intro__actions">{actions}</div> : null}</header>;
}

export function Panel({ children, className = "", ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={`ui-panel ${className}`} {...props}>{children}</div>;
}

export function SectionHeading({ title, description, action, id }: {
  title: ReactNode; description?: ReactNode; action?: ReactNode; id?: string;
}) {
  return <div className="ui-section-heading"><div><h2 id={id}>{title}</h2>{description ? <div className="ui-muted">{description}</div> : null}</div>{action ? <div>{action}</div> : null}</div>;
}

/** `as="h1"` when the panel is the whole page (error/unavailable states), so the page still has one h1. */
export function EmptyPanel({ title, description, actions, icon, as: Heading = "h2" }: {
  title: ReactNode; description: ReactNode; actions?: ReactNode; /** Leave out for the default mark; pass `false` when the page already has its own artwork. */
  icon?: ReactNode; as?: "h1" | "h2";
}) {
  return <div className="ui-empty">{icon === false ? null : icon ? <div className="ui-empty__icon" aria-hidden="true">{icon}</div> : <div className="ui-empty__icon" aria-hidden="true"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M4 13.5 6.6 6.4A2 2 0 0 1 8.5 5h7a2 2 0 0 1 1.9 1.4L20 13.5V18a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-4.5Z" /><path d="M4 13.5h4.5l1.2 2h4.6l1.2-2H20" /></svg></div>}<Heading>{title}</Heading><div className="ui-muted">{description}</div>{actions ? <div className="ui-actions">{actions}</div> : null}</div>;
}

export function StatusBadge({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "success" | "warning" | "danger" }) {
  return <span className={`ui-badge ui-badge--${tone}`}>{children}</span>;
}

export function Notice({ children, tone = "neutral", className = "", ...props }: HTMLAttributes<HTMLDivElement> & { tone?: "neutral" | "success" | "warning" | "danger" }) {
  return <div className={`ui-notice ui-notice--${tone} ${className}`} {...props}>{children}</div>;
}

export function TextLink({ href, children }: { href: string; children: ReactNode }) {
  return <Link href={href} className="ui-text-link">{children}<ArrowRightIcon size={16} aria-hidden="true" /></Link>;
}
