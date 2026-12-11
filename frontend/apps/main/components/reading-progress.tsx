"use client";

import { useEffect, useRef } from "react";

/**
 * A thin bar under the site header that fills as the reader moves through the story body. It reads
 * the element marked data-offline-article-body, is decorative (aria-hidden) and does nothing for
 * readers who prefer reduced motion beyond jumping straight to the right width.
 */
export default function ReadingProgress() {
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const body = document.querySelector<HTMLElement>("[data-offline-article-body]");
    if (!body || !bar.current) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const rect = body.getBoundingClientRect();
      const total = rect.height - window.innerHeight * 0.6;
      const done = total > 0 ? Math.min(1, Math.max(0, -rect.top / total)) : rect.top < 0 ? 1 : 0;
      if (bar.current) bar.current.style.transform = `scaleX(${done})`;
    };
    const queue = () => { if (!frame) frame = window.requestAnimationFrame(update); };
    update();
    window.addEventListener("scroll", queue, { passive: true });
    window.addEventListener("resize", queue);
    return () => { window.removeEventListener("scroll", queue); window.removeEventListener("resize", queue); if (frame) window.cancelAnimationFrame(frame); };
  }, []);
  return <div className="reading-progress" aria-hidden="true"><div ref={bar} className="reading-progress__bar" /></div>;
}
