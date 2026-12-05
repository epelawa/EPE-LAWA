"use client";

import { useState } from "react";
import SaveArticleButton from "../../../components/save-article-button";
import ArticleLikeButton from "../../../components/article-like-button";
import { useArticleViewer } from "../article-viewer";

/** Save/unsave for signed-in readers; the saved state comes from the private viewer read. */
export function ArticleSaveControl({ articleId, slug, className }: { articleId: string; slug: string; className?: string }) {
  const viewer = useArticleViewer();
  // Set when this reader presses the button, so the icon changes before the page refreshes.
  const [override, setOverride] = useState<boolean | null>(null);
  if (!viewer?.signedIn) return null;
  const saved = override ?? viewer.saved;
  return <SaveArticleButton articleId={articleId} slug={slug} saved={saved} className={className} onSubmit={() => setOverride(!saved)} />;
}

/** Like button whose "already liked" state arrives with the private viewer read. */
export function ArticleLikeControl({ articleId, count, className, activeClassName }: { articleId: string; count: number | null; className?: string; activeClassName?: string }) {
  const liked = useArticleViewer()?.liked === true;
  return <ArticleLikeButton key={liked ? "liked" : "not-liked"} articleId={articleId} initialLiked={liked} initialCount={count} className={className} activeClassName={activeClassName} />;
}
