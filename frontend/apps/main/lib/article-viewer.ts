/** Per-reader state for a cached story page (GET /api/news/<id>/viewer). */
export type ArticleReport = { id: string; comment_id: string; reason: string; note: string | null; created_at: string };
export type ArticleViewer = {
  signedIn: boolean;
  email: string | null;
  saved: boolean;
  liked: boolean;
  /** Comments this reader may delete: written by their account, or by this browser as a guest. */
  ownCommentIds: string[];
  ownGuestCommentIds: string[];
  /** Comments this reader marked helpful. */
  votedCommentIds: string[];
  /** Staff with the moderation capability see the review tools and open reports. */
  reviewer: boolean;
  reports: ArticleReport[];
};
