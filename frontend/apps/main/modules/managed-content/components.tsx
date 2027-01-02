import Link from "../../components/site-link";
import { publicMediaUrl } from "../../lib/media";
import type { ManagedContentRow } from "@epelawa/managed-content";
import { SafeVideo } from "./safe-video";
import { ManagedContentStateSync } from "./state-sync";
import { ManagedTourPlayer } from "./managed-tour-player";

export function ManagedContentBlocks({ blocks }: { blocks: ManagedContentRow["body"] }) {
  return (
    <div className="ui-stack-sm">
      {(Array.isArray(blocks) ? blocks : []).map((block, index) => {
        if (!block || typeof block.text !== "string") return null;
        return block.type === "heading" ? <h3 key={index}>{block.text}</h3> : <p key={index}>{block.text}</p>;
      })}
    </div>
  );
}

export function ManagedContentMedia({ row }: { row: ManagedContentRow }) {
  const image = publicMediaUrl(row.media?.animation_key ?? row.media?.image_key);
  const uploadedVideo = publicMediaUrl(row.media?.video_key);
  const externalVideo = row.media?.video_url;
  return (
    <div className="ui-stack-sm">
      {image ? <img src={image} alt={row.media?.image_alt ?? ""} loading="lazy" style={{ maxWidth: "100%", height: "auto" }} /> : null}
      {uploadedVideo ? <video controls preload="none" src={uploadedVideo} aria-label={row.media?.caption || row.title} style={{ maxWidth: "100%", width: 720 }} /> : null}
      {!uploadedVideo && externalVideo ? <SafeVideo url={externalVideo} title={row.media?.caption || row.media?.image_alt || row.title} /> : null}
    </div>
  );
}

function contentHref(row: ManagedContentRow): string {
  if (row.kind === "update") return `/updates/${row.slug}`;
  if (row.kind === "tour") return `/tours#${row.slug}`;
  return `/announcements#${row.slug}`;
}

export function ManagedContentAction({ row }: { row: ManagedContentRow }) {
  const action = row.action && "label" in row.action ? row.action : null;
  if (!action) return <Link className="ui-text-link" href={contentHref(row)}>Read more</Link>;
  if (action.href.startsWith("http")) return <a className="ui-text-link" href={action.href} rel="noopener noreferrer">{action.label}</a>;
  return <Link className="ui-text-link" href={action.href}>{action.label}</Link>;
}

export function ManagedContentCard({ row }: { row: ManagedContentRow }) {
  return (
    <article id={row.slug} className="ui-panel ui-stack-sm managed-content-card">
      <p className="ui-meta">{row.kind === "update" ? "What’s New" : row.kind === "tour" ? "Tour" : "Announcement"}</p>
      <h2><Link href={contentHref(row)}>{row.title}</Link></h2>
      {row.subtitle ? <p>{row.subtitle}</p> : null}
      <ManagedContentBlocks blocks={(Array.isArray(row.body) ? row.body : []).slice(0, 2)} />
      <ManagedContentMedia row={row} />
      <ManagedContentAction row={row} />
      {row.kind === "tour" ? <ManagedTourPlayer row={row} /> : null}
    </article>
  );
}

export function ManagedContentDetail({ row }: { row: ManagedContentRow }) {
  return (
    <article className="ui-stack managed-content-detail">
      <header className="ui-stack-sm">
        <p className="ui-meta">{row.kind === "update" ? "What’s New" : row.kind === "tour" ? "Tour" : "Announcement"} · {new Date(row.publish_at).toLocaleDateString("en-NG", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Lagos" })}</p>
        <h1>{row.title}</h1>
        {row.subtitle ? <p className="ui-muted">{row.subtitle}</p> : null}
      </header>
      <ManagedContentMedia row={row} />
      <ManagedContentBlocks blocks={row.body} />
      <ManagedContentAction row={row} />
      {row.kind === "tour" ? <ManagedTourPlayer row={row} /> : null}
      <ManagedContentStateSync id={row.id} kind={row.kind} revision={row.revision} />
    </article>
  );
}
