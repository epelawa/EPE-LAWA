"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Notice } from "@epelawa/ui";
import { statusLine, type LiveResult } from "./live-status";
import styles from "./studio.module.css";
import { StudioIcon } from "./studio-controls";

type Notify = (status: string | null) => void;
const NoticeContext = createContext<Notify>(() => undefined);

/** Holds the latest Live studio result line; actions report into it instead of redirecting. */
export function LiveNoticeProvider({ initial, children }: { initial?: string; children: ReactNode }) {
  const [status, setStatus] = useState<{ key: string; at: number } | null>(initial ? { key: initial, at: 0 } : null);
  const notify = useCallback<Notify>((key) => setStatus(key ? { key, at: Date.now() } : null), []);
  const line = statusLine(status?.key);
  // Success lines fade after a while; problems stay until dismissed.
  useEffect(() => {
    if (!line || line.tone === "danger") return;
    const timer = window.setTimeout(() => setStatus(null), 12_000);
    return () => window.clearTimeout(timer);
  }, [line, status?.at]);
  return (
    <NoticeContext.Provider value={notify}>
      <div className={styles.noticeSlot} aria-live="polite">
        {line ? (
          <Notice key={status?.at} tone={line.tone} role={line.tone === "danger" ? "alert" : "status"}>
            <span>{line.text}</span>{" "}
            <button type="button" className={styles.noticeClose} onClick={() => setStatus(null)} aria-label="Dismiss message" title="Dismiss message"><StudioIcon name="close" size={16} /><span className={styles.srOnly}>Dismiss message</span></button>
          </Notice>
        ) : null}
      </div>
      {children}
    </NoticeContext.Provider>
  );
}

export function useLiveNotice(): Notify {
  return useContext(NoticeContext);
}

/**
 * A form whose server action returns a status. The page refreshes in place (same URL),
 * so a camera broadcast running in the studio is never interrupted.
 */
export function LiveForm({ action, children, className, onResult }: {
  action: (form: FormData) => Promise<LiveResult>;
  children: ReactNode;
  className?: string;
  onResult?: (result: LiveResult) => void;
}) {
  const notify = useLiveNotice();
  const router = useRouter();
  return (
    <form
      className={className}
      action={async (form) => {
        let result: LiveResult;
        try {
          result = await action(form);
        } catch {
          result = { status: "failed" };
        }
        notify(result.status);
        onResult?.(result);
        router.refresh();
      }}
    >
      {children}
    </form>
  );
}
