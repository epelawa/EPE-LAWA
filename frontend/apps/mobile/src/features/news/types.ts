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
  tags: string[] | null;
};

export type ArticleDetail = NewsListItem & {
  cover_credit: string | null;
  cover_caption: string | null;
  author_slug: string | null;
  seo_title: string | null;
  seo_description: string | null;
};

export type RelatedArticle = Pick<
  NewsListItem,
  "id" | "slug" | "title" | "summary" | "published_at" | "cover_url" | "cover_alt" | "category_label"
>;

export type ArticleCategory = { slug: string; label: string };
