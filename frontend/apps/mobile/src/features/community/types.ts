/** Village Square shapes — real columns from `forum_threads`, `forum_categories`,
 * `forum_posts`, `profiles` and the existing forum RPCs. Nothing invented. */

export type SquareCategory = {
  id: string;
  slug: string;
  name: string;
};

export type SquareThread = {
  id: string;
  slug: string;
  title: string;
  post_count: number | null;
  last_activity_at: string | null;
  state: "open" | "locked";
  is_pinned: boolean | null;
  category_label: string | null;
};

export type SquarePost = {
  id: string;
  author_id: string;
  body: string;
  created_at: string;
  author_name: string | null;
  reactions: number;
};

export type SquareThreadDetail = {
  id: string;
  slug: string;
  title: string;
  state: "open" | "locked";
  category_label: string | null;
  created_at: string | null;
  posts: SquarePost[];
};
