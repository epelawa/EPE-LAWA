/** Pure helpers for story comments and view counting (no device APIs, so they can be unit-tested). */
export type StoryComment = {
  id: string;
  parent_id: string | null;
  body: string;
  state: "visible" | "deleted";
  created_at: string;
  guest_name: string | null;
  edited_at: string | null;
};
export type CommentThread = { top: StoryComment[]; replies: Record<string, StoryComment[]>; votes: Record<string, number>; visibleCount: number };
export type ReaderState = { ownIds: string[]; votedIds: string[]; liked: boolean; likes: number; canPost: boolean };
export const REPORT_REASONS = [
  { value: "spam", label: "Spam" },
  { value: "harassment", label: "Harassment" },
  { value: "hate", label: "Hate or slurs" },
  { value: "misinformation", label: "Misinformation" },
  { value: "privacy", label: "Privacy concern" },
  { value: "other", label: "Other" },
] as const;
export const COMMENT_MAX = 4000;

/** Same shape as the website: newest comments first, replies oldest first under their comment. */
export function buildThread(list: StoryComment[], votes: Record<string, number> = {}): CommentThread {
  const replies: Record<string, StoryComment[]> = {};
  const top: StoryComment[] = [];
  for (const comment of [...list].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    if (comment.parent_id) (replies[comment.parent_id] ??= []).push(comment);
    else top.push(comment);
  }
  top.reverse();
  // A removed comment with no remaining replies says nothing; leave it out.
  const shown = top.filter((comment) => comment.state === "visible" || (replies[comment.id]?.some((reply) => reply.state === "visible") ?? false));
  return { top: shown, replies, votes, visibleCount: list.filter((comment) => comment.state === "visible").length };
}

export function commentAuthor(comment: Pick<StoryComment, "guest_name">): string {
  return comment.guest_name ? `${comment.guest_name} · Guest` : "Community member";
}

/** A random 32-hex-character reader key for this install (no account, no device id). */
export function newViewerKey(random: () => number = Math.random): string {
  let key = "";
  while (key.length < 32) key += Math.floor(random() * 16).toString(16);
  return key;
}

/** Queue entries are "<article id>|<Lagos day>" so a story read again tomorrow counts again. */
export function queueView(queue: string[], articleId: string, day: string): string[] {
  const entry = `${articleId}|${day}`;
  return queue.includes(entry) ? queue : [...queue, entry].slice(-VIEW_QUEUE_MAX);
}


export const VIEW_QUEUE_MAX = 60;
