import { SubmitButton } from "@epelawa/ui";
import { toggleSavedArticle } from "../app/dashboard/saved-actions";
import { BookmarkIcon } from "./icons";

/**
 * Save/unsave control for a published story. Rendered as a plain form so it
 * works before hydration; the server action revalidates the member dashboard.
 */
export default function SaveArticleButton({
  articleId,
  slug,
  saved,
  className,
  onSubmit,
}: {
  articleId: string;
  slug: string;
  saved: boolean;
  className?: string;
  /** Lets a client parent show the new state straight away. */
  onSubmit?: () => void;
}) {
  return (
    <form action={toggleSavedArticle} className={className} onSubmit={onSubmit}>
      <input type="hidden" name="articleId" value={articleId} />
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="intent" value={saved ? "remove" : "save"} />
      <SubmitButton aria-pressed={saved} title={saved ? "Remove from saved stories" : "Save this story"} pendingLabel={saved ? "Removing…" : "Saving…"}>
        <BookmarkIcon size={18} filled={saved} />
        <span className="sr-only">{saved ? "Remove from saved stories" : "Save this story"}</span>
      </SubmitButton>
    </form>
  );
}
