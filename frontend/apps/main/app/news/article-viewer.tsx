"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { ArticleViewer } from "../../lib/article-viewer";

export type { ArticleViewer };

type ViewerContextValue = { viewer: ArticleViewer | null; refresh: () => void };
/** viewer is null while loading, or when it could not be read (the page then shows the signed-out view). */
const ViewerContext = createContext<ViewerContextValue>({ viewer: null, refresh: () => undefined });

/**
 * Loads what belongs to the current reader of a cached story page (one small
 * private request) and shares it with the like, save and comment controls.
 */
export function ArticleViewerProvider({ articleId, children }: { articleId: string; children: ReactNode }) {
  const [viewer, setViewer] = useState<ArticleViewer | null>(null);
  const latest = useRef(0);
  const refresh = useCallback(() => {
    const request = ++latest.current;
    void fetch(`/api/news/${encodeURIComponent(articleId)}/viewer`, { cache: "no-store", credentials: "same-origin" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: ArticleViewer | null) => { if (request === latest.current && data && typeof data.signedIn === "boolean") setViewer(data); })
      .catch(() => undefined);
  }, [articleId]);
  useEffect(() => {
    refresh();
    // Coming back to the tab (after signing in elsewhere, for example) re-reads the reader's state.
    const onVisible = () => { if (document.visibilityState === "visible") refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { latest.current += 1; document.removeEventListener("visibilitychange", onVisible); };
  }, [refresh]);
  return <ViewerContext.Provider value={{ viewer, refresh }}>{children}</ViewerContext.Provider>;
}

export function useArticleViewer(): ArticleViewer | null {
  return useContext(ViewerContext).viewer;
}

export function useRefreshArticleViewer(): () => void {
  return useContext(ViewerContext).refresh;
}
