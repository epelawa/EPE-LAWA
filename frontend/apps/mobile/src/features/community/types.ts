/** Village Square shapes — real columns from `forum_threads`, `forum_categories`,
 * `forum_posts`, `profiles` and the existing forum RPCs. Nothing invented. */

export type SquareCategory = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
};

export type SquareThread = {
  id: string;
  slug: string;
  title: string;
  post_count: number | null;
  last_activity_at: string | null;
  state: "open" | "locked";
  is_pinned: boolean | null;
  category_id: string | null;
  category_label: string | null;
  created_at?: string | null;
  /** Who started it (used to hide discussions from members you blocked). */
  author_id?: string | null;
};

export type SquareAuthor = {
  name: string;
  handle: string | null;
  verified: boolean;
  avatar_key: string | null;
};

export type SquarePost = {
  id: string;
  author_id: string | null;
  body: string;
  created_at: string;
  removed: boolean;
  author: SquareAuthor;
  reactions: number;
  /** Per-kind counts and the member's own reaction (forum_reaction_breakdown). */
  reaction?: { counts: Partial<Record<string, number>>; mine: string | null };
  /** Set on the client when the author is someone this member blocked. */
  blocked?: boolean;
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

export type SquarePoll = {
  id: string;
  question: string;
  closes_at: string | null;
  options: { id: string; label: string; votes: number }[];
  /** The signed-in member's option, if they voted. */
  myChoice: string | null;
};

export const REPORT_REASONS = [
  { value: "spam", label: "Spam" },
  { value: "harassment", label: "Harassment" },
  { value: "hate", label: "Hate" },
  { value: "misinformation", label: "Misinformation" },
  { value: "privacy", label: "Privacy concern" },
  { value: "other", label: "Other" },
] as const;

export type ReportReason = (typeof REPORT_REASONS)[number]["value"];
