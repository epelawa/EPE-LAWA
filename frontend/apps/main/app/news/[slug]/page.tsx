import type { Metadata } from "next";
import Link from "../../../components/site-link";
import StructuredData from "../../../components/structured-data";
import { breadcrumbSchema, newsArticleSchema } from "../../../lib/structured-data";
import { notFound } from "next/navigation";
import { failCachedRender } from "../../../lib/cached-render";
import { cache } from "react";
import { publicDb } from "../../../lib/supabase-public";
import { newsArticlePath, publicNewsArticleUrl } from "../../../lib/news-urls";
import { absoluteUrl, siteUrl } from "../../../lib/site";
import { publishedNewsCover } from "../../../lib/published-news-cover";
import { readPublishedArticleBody } from "../../../lib/published-article-body";
import { detectNewsPlatform } from "../../../lib/news-source";
import { formatLagosDateTime, formatPublishedDate } from "../../../lib/dates";
import { ArticleBody } from "../../../lib/editorial-body";
import { loadArticleEngagement, type ArticleEngagement } from "../../../lib/article-engagement";
import { CommentThread } from "../comment-thread";
import ArticleCoverStats from "../../../components/article-cover-stats";
import ArticleViewPing from "../../../components/article-view-ping";
import OfflineArticleDownload from "../../../components/offline-article-download";
import ArticleShareActions from "../../../components/article-share-actions";
import ReadingProgress from "../../../components/reading-progress";
import { buildShareText } from "../../../lib/share-text";
import CorrectionForm from "../../../components/correction-form";
import NewsImage from "../../../components/news-image";
import { ArticleViewerProvider } from "../article-viewer";
import { ArticleLikeControl, ArticleSaveControl } from "./reader-controls";
import { PageFrame } from "../../../components/design-system";
import styles from "../news.module.css";
import a from "./article.module.css";

type PublishedArticle = {
  id: string;
  slug: string;
  title: string;
  summary: string | null;
  published_at: string | null;
  is_breaking: boolean;
  breaking_until: string | null;
  seo_title: string | null;
  seo_description: string | null;
  cover_url: string | null;
  cover_alt: string | null;
  cover_credit: string | null;
  cover_caption: string | null;
  source_url: string | null;
  author_name: string;
  author_slug: string;
  category_slug: string;
  category_label: string;
  tags: { slug: string; label: string }[] | null;
};
type RelatedArticle = {
  slug: string;
  title: string;
  summary: string | null;
  published_at: string | null;
  cover_url: string | null;
  cover_alt: string | null;
  category_label: string;
};
type ArticleResult = { status: "found"; article: PublishedArticle } | { status: "missing" } | { status: "error" };

const loadArticle = cache(async (slug: string): Promise<ArticleResult> => {
  try {
    const supabase = publicDb();
    const { data, error } = await supabase
      .from("published_articles")
      .select("id,slug,title,summary,published_at,is_breaking,breaking_until,seo_title,seo_description,cover_url,cover_alt,cover_credit,cover_caption,source_url,author_name,author_slug,category_slug,category_label,tags")
      .eq("slug", slug)
      .maybeSingle();
    if (error) {
      console.error("published_articles read failed", { code: error.code });
      return { status: "error" };
    }
    if (!data) return { status: "missing" };
    return { status: "found", article: data as PublishedArticle };
  } catch {
    console.error("published_articles article client unavailable", { reason: "configuration_or_provider" });
    return { status: "error" };
  }
});

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const result = await loadArticle(slug);
  if (result.status === "error") failCachedRender("article");
  if (result.status !== "found") return { title: "Article not found", robots: { index: false, follow: false } };
  const article = result.article;
  const title = article.seo_title || article.title;
  const description = article.seo_description || article.summary || undefined;
  const coverImage = publishedNewsCover(article)?.url ?? null;
  const image = coverImage ? new URL(coverImage, siteUrl).toString() : absoluteUrl("/brand-logo.webp");
  const articleUrl = publicNewsArticleUrl(article.slug);
  return {
    title,
    description,
    alternates: { canonical: articleUrl },
    openGraph: {
      type: "article",
      title,
      description,
      url: articleUrl,
      publishedTime: article.published_at ?? undefined,
      images: [{ url: image, alt: coverImage ? article.title : "EPE LAWA — The Voice of Epe Division" }],
    },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}

function ArticleUnavailable() {
  return <PageFrame className={`${styles.articlePage} ${a.page} ui-stack`}><div className="ui-empty"><h1>This story did not load</h1><p className="ui-muted">The newsroom could not reach the published story, so no article text is shown rather than a guess. Try again in a moment.</p><Link href="/news" className="btn-secondary">Back to News</Link></div></PageFrame>;
}

/**
 * Story pages are the same for every reader, so they are cached on the CDN and
 * rebuilt when a story is published, edited or commented on (revalidatePath),
 * or at most every 10 minutes. The reader's own state (saved, liked, own
 * comments, staff tools) loads from /api/news/<id>/viewer in the browser.
 */
export const revalidate = 600;
export function generateStaticParams() { return []; }

export default async function ArticlePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const result = await loadArticle(slug);
  if (result.status === "error") { failCachedRender("article"); return <ArticleUnavailable />; }
  if (result.status !== "found") notFound();

  const article = result.article;
  let body: unknown;
  let related: RelatedArticle[] = [];
  let engagement: ArticleEngagement | null = null;
  let visibleComments: number | null = null;
  let likes: number | null = null;
  try {
    const supabase = publicDb();
    const [bodyResult, relatedResult, commentCountResult, engagementResult, likeTotal] = await Promise.all([
      readPublishedArticleBody(supabase, article.id),
      supabase.from("published_articles").select("slug,title,summary,published_at,cover_url,cover_alt,category_label").neq("slug", article.slug).order("published_at", { ascending: false, nullsFirst: false }).order("slug", { ascending: true }).limit(3),
      supabase.from("comments").select("id", { count: "exact", head: true }).eq("article_id", article.id).eq("state", "visible"),
      loadArticleEngagement(supabase, article.id),
      supabase.rpc("article_like_total", { p_article_id: article.id }),
    ]);
    if (bodyResult.error || !bodyResult.data) {
      console.error("published article body read failed", { code: bodyResult.error?.code ?? "missing_published_version" });
      failCachedRender("article body");
      return <ArticleUnavailable />;
    }
    body = bodyResult.data.body;
    if (relatedResult.error) console.error("related published articles read failed", { code: relatedResult.error.code });
    else related = (relatedResult.data ?? []) as RelatedArticle[];
    engagement = engagementResult;
    visibleComments = commentCountResult.error ? null : commentCountResult.count;
    likes = likeTotal.error ? null : Number(likeTotal.data ?? 0);
  } catch {
    console.error("published article body client unavailable", { reason: "configuration_or_provider" });
    failCachedRender("article body");
    return <ArticleUnavailable />;
  }

  const articleUrl = publicNewsArticleUrl(article.slug);
  const publishedCover = publishedNewsCover(article);
  const imageUrl = publishedCover?.url;
  const uploaded = formatLagosDateTime(article.published_at);
  const commentCount = engagement?.comments ?? visibleComments;
  const authorInitials = article.author_name.split(/[\s-]+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "E";
  const shareText = buildShareText({ title: article.title, summary: article.summary, body, author: article.author_name, tags: article.tags });
  const breaking = article.is_breaking && (!article.breaking_until || Date.parse(article.breaking_until) > Date.now());

  return (
    <>
    <StructuredData
      data={[
        newsArticleSchema({
          slug: article.slug,
          title: article.title,
          summary: article.summary,
          published_at: article.published_at,
          cover_url: imageUrl,
          cover_alt: article.cover_alt,
          author_name: article.author_name,
          author_slug: article.author_slug,
          // One news section (owner, turn 26): every story is Epe Division news.
          section: { slug: "", label: "Epe Division" },
          tags: article.tags,
        }),
        breadcrumbSchema([
          { name: "Epe Division news", path: "/news" },
          { name: article.title, path: newsArticlePath(article.slug) },
        ]),
      ]}
    />
    <ArticleViewerProvider articleId={article.id}>
    <PageFrame className={`${styles.articlePage} ${a.page}`}>
      <ArticleViewPing articleId={article.id} />
      <ReadingProgress />
      <article className={a.article}>
        <nav className={a.topBar} aria-label="Story controls">
          <Link href="/news" className={`${a.iconControl} ${a.backLink}`} aria-label="Back to News">
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m15 18-6-6 6-6"/><path d="M9 12h12"/></svg>
            <span className="sr-only">Back to News</span>
          </Link>
          <div className={a.topBarEnd}>
            <ArticleSaveControl articleId={article.id} slug={article.slug} className={a.iconControl} />
            <ArticleShareActions title={article.title} imageUrl={imageUrl} url={articleUrl} shareText={shareText} coverPath={imageUrl ? `${newsArticlePath(article.slug)}/cover` : null} compact showCopyButton={false} className={a.shareGroup} shareButtonClassName={a.shareButton} feedbackClassName={a.shareFeedback} fallbackClassName={a.shareFallback} />
          </div>
        </nav>

        <header className={`${a.header} ${a.column}`}>
          <p className={a.kicker}>
            {breaking ? <span className={a.breaking}>Breaking</span> : null}
            <Link className={a.category} href="/news">Epe Division</Link>
          </p>
          <h1 className={a.title}>{article.title}</h1>
          {article.summary ? <p className={a.standfirst}>{article.summary}</p> : null}
          <p className={a.meta} aria-label="Story details">
            <span className={a.authorMark} aria-hidden="true">{authorInitials}</span>
            <span className={a.metaItem}>By&nbsp;{article.author_slug ? <Link className={a.metaLink} href={`/news/author/${encodeURIComponent(article.author_slug)}`}>{article.author_name}</Link> : <strong>{article.author_name}</strong>}</span>
            {uploaded ? <><span className={a.metaDot} aria-hidden="true">·</span><time className={a.metaItem} dateTime={article.published_at ?? undefined}>{uploaded}&nbsp;<abbr title="West Africa Time">WAT</abbr></time></> : null}
          </p>
        </header>

        <figure className={a.cover}>
          <NewsImage className={a.coverImage} src={imageUrl} alt={publishedCover?.alt ?? ""} loading="eager" fetchPriority="high" />
          <ArticleCoverStats body={body} engagement={engagement} commentCount={commentCount} />
          {imageUrl && (article.cover_caption || article.cover_credit) ? <figcaption className={a.coverCaption}>{[article.cover_caption, article.cover_credit ? `Photo: ${article.cover_credit}` : null].filter(Boolean).join(" · ")}</figcaption> : null}
        </figure>

        <div className={`ui-prose ${a.body} ${a.column}`} data-offline-article-body data-no-translate><ArticleBody body={body} /></div>

        {article.tags?.length ? <nav className={a.column} aria-label="Story topics"><ul className={a.hashtags}>{article.tags.map((tag) => tag.slug ? <li key={tag.slug}><Link className={a.hashtag} href={`/news?tag=${encodeURIComponent(tag.slug)}`}>#{(tag.label ?? tag.slug).replace(/^#/, "").replace(/\s+/g, "")}</Link></li> : null)}</ul></nav> : null}

        <div className={`${a.actions} ${a.column}`} role="group" aria-label="React to this story">
          <div className={a.actionsStart}>
            <ArticleLikeControl articleId={article.id} count={likes} className={a.pill} activeClassName={a.pillActive} />
            <a className={a.pill} href="#comments"><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12a8 8 0 0 1-11.8 7L3 21l2-6.2A8 8 0 1 1 21 12Z"/></svg><span>{commentCount ? `${commentCount.toLocaleString("en-NG")} comments` : "Comment"}</span></a>
          </div>
          <ArticleShareActions title={article.title} imageUrl={imageUrl} url={articleUrl} shareText={shareText} coverPath={imageUrl ? `${newsArticlePath(article.slug)}/cover` : null} showCopyButton={false} className={a.shareGroup} shareButtonClassName={a.pill} feedbackClassName={a.shareFeedback} fallbackClassName={a.shareFallback} />
        </div>

        <aside className={`${a.authorBox} ${a.column}`} aria-label="About the author">
          <span className={a.authorMark} aria-hidden="true">{authorInitials}</span>
          <div>
            <p className={a.authorName}>{article.author_name}</p>
            <p className={a.authorNote}>Reporting for EPE LAWA, the voice of Epe Division. Every story follows our editorial policy and is corrected openly when we get something wrong.</p>
            <p className={a.authorLinks}>
              {article.author_slug ? <Link href={`/news/author/${encodeURIComponent(article.author_slug)}`}>More from this author</Link> : null}
              <Link href="/editorial-policy">Editorial policy</Link>
              <Link href="/corrections">Corrections</Link>
            </p>
          </div>
        </aside>

        <div className={`${a.extras} ${a.column}`}>
          {article.source_url ? (
            <p className={a.sourceRow}>
              <a className={a.sourceButton} href={article.source_url} target="_blank" rel="noopener noreferrer nofollow">
                Read the original{detectNewsPlatform(article.source_url) ? ` at ${detectNewsPlatform(article.source_url)}` : ""} <span aria-hidden="true">↗</span>
              </a>
              <span className="ui-meta">This story is based on a report by another newsroom.</span>
            </p>
          ) : null}
          <CorrectionForm articleId={article.id} articleTitle={article.title} />
          <details><summary>Save this story for offline reading</summary><OfflineArticleDownload article={{ slug: article.slug, title: article.title, summary: article.summary, publishedAt: article.published_at, author: article.author_name, category: article.category_label, sourceUrl: articleUrl }} /></details>
        </div>

        <div className={a.column}><CommentThread articleId={article.id} slug={article.slug} /></div>

        {related.length ? <section className={a.related} aria-labelledby="related-heading"><div className={a.relatedHead}><h2 id="related-heading">Related stories</h2><Link href="/news">All news <span aria-hidden="true">→</span></Link></div><ul className={a.relatedGrid}>{related.map((item) => { const relatedImage = publishedNewsCover(item)?.url; const when = formatPublishedDate(item.published_at); return <li key={item.slug}><Link href={newsArticlePath(item.slug)} className={a.relatedLink}><NewsImage className={a.relatedImage} src={relatedImage} alt="" /><span className={a.relatedCategory}>Epe Division</span><span className={a.relatedTitle}>{item.title}</span>{when ? <span className={a.relatedTime}>{when}</span> : null}</Link></li>; })}</ul></section> : null}

      </article>
    </PageFrame>
    </ArticleViewerProvider>
    </>
  );
}
