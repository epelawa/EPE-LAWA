/** Home dashboard data shapes (master prompt Part 6). Every field maps to a real
 * column on the public views/tables the website already reads — nothing invented. */

export type HomeStory = {
  id: string;
  slug: string;
  title: string;
  summary: string | null;
  published_at: string | null;
  author_name: string | null;
  category_slug: string | null;
  category_label: string | null;
  cover_url: string | null;
  cover_alt: string | null;
  is_breaking: boolean;
  /** Views from the public published_article_engagement view; absent when unreadable. */
  views?: number;
};

export type HomeThread = {
  id: string;
  slug: string;
  title: string;
  post_count: number | null;
  last_activity_at: string | null;
  category_label: string | null;
  author_id?: string | null;
};

export type HomeBusiness = {
  id: string;
  slug: string;
  name: string;
  category_slug: string;
  category_label: string;
  area: string | null;
  is_verified: boolean;
  logo_key: string | null;
};

export type HomePerson = {
  id: string;
  slug: string;
  full_name: string;
  preferred_name: string | null;
  community: string | null;
  is_verified: boolean;
  portrait_key: string | null;
  portrait_alt: string | null;
};
