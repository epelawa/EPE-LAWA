/**
 * Calm loading placeholder shown while an uncached page renders on the server.
 * No <h1> (the real page brings its own), a polite status for screen readers,
 * and the shimmer stops for people who prefer reduced motion.
 */
export default function PageSkeleton({ variant = "list", label }: { variant?: "list" | "article"; label: string }) {
  return <div className="ui-page ui-skeleton-page" aria-busy="true">
    <p className="sr-only" role="status" aria-live="polite">{label}</p>
    <div aria-hidden="true">
      <div className="ui-skel ui-skel--kicker" />
      <div className="ui-skel ui-skel--title" />
      <div className="ui-skel ui-skel--line" />
      <div className="ui-skel ui-skel--line ui-skel--short" />
      {variant === "article" ? <>
        <div className="ui-skel ui-skel--media" />
        {[0, 1, 2, 3, 4].map((i) => <div key={i} className={`ui-skel ui-skel--line ${i === 4 ? "ui-skel--short" : ""}`} />)}
      </> : <div className="ui-skel-grid">
        {[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="ui-skel-card"><div className="ui-skel ui-skel--thumb" /><div className="ui-skel ui-skel--line" /><div className="ui-skel ui-skel--line ui-skel--short" /></div>)}
      </div>}
    </div>
  </div>;
}
