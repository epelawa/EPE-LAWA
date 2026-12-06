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
  /**
   * Reviewers only: this story's hidden comments and replies, so they can be read and
   * restored. They come from this private read and are never part of the cached page.
   */
  hiddenComments: HiddenComment[];
};

export type HiddenComment = { id: string; parent_id: string | null; body: string; state: "hidden"; created_at: string; guest_name: string | null; guest: boolean };
