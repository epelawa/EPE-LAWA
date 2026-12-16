/** Rows from the public `published_articles` view — never editorial drafts. */
export type NewsListItem = {
  id: string;
  slug: string;
  title: string;
  summary: string | null;
  published_at: string;
  is_breaking: boolean;
  breaking_until: string | null;
  author_name: string | null;
  category_slug: string | null;
  category_label: string | null;
  cover_url: string | null;
  cover_alt: string | null;
  /** jsonb `[{ slug, label }]` on the website; older rows may hold plain strings. Read with tagLabels(). */
  tags: unknown;
};

/** Hashtag labels from either shape — never "[object Object]". */
export function tagLabels(tags: unknown): string[] {
  if (!Array.isArray(tags)) return [];
  const labels: string[] = [];
  for (const tag of tags) {
    let label = "";
    if (typeof tag === "string") label = tag;
    else if (tag && typeof tag === "object") {
      const record = tag as { label?: unknown; name?: unknown; slug?: unknown };
      const value = record.label ?? record.name ?? record.slug;
      label = typeof value === "string" ? value : "";
    }
    label = label.replace(/^#+/, "").trim();
    if (label && !labels.includes(label)) labels.push(label);
  }
  return labels;
}

export type ArticleDetail = NewsListItem & {
  cover_credit: string | null;
  cover_caption: string | null;
  author_slug: string | null;
  seo_title: string | null;
  seo_description: string | null;
  /** The other newsroom's report this story is based on, when editors added one (20270205092000). */
  source_url: string | null;
};

export type RelatedArticle = Pick<
  NewsListItem,
  "id" | "slug" | "title" | "summary" | "published_at" | "cover_url" | "cover_alt" | "category_label"
>;

export type ArticleCategory = { slug: string; label: string };
