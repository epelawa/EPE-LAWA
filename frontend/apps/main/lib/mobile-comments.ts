/** Shared by /api/mobile/comments and its tests. */
export const COMMENT_ACTIONS = ["state", "post", "edit", "delete", "vote", "like", "report", "correction"] as const;
export type CommentAction = (typeof COMMENT_ACTIONS)[number];

/** Plain sentences for the database's comment errors. */
export function commentErrorText(message: string | undefined, code: string | undefined): string {
  if (message === "comment_thread_depth") return "Replies are one level deep. Reply to the main comment instead.";
  if (message === "comment_parent_not_visible") return "That comment is no longer visible, so it cannot take replies.";
  if (message === "comment_not_editable") return "Only visible comments can be edited.";
  if (message === "comment_body_length") return "Write between 1 and 4,000 characters.";
  if (message === "member_not_active") return "Your account cannot post right now. Contact support if you think this is a mistake.";
  if (message === "comment_not_votable") return "That comment can no longer be marked helpful.";
  if (code === "42501") return "Only the person who wrote a comment can change it.";
  if (code === "23505") return "You already reported this comment. Thank you.";
  return "That did not go through. Try again in a moment.";
}
