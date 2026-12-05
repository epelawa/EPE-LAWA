"use client";

import { useState } from "react";
import type { LiveReplay } from "../../lib/live-news-shared";
import styles from "./live.module.css";

function duration(seconds: number | null): string | null {
  if (!seconds) return null;
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}

/**
 * "Watch again": past broadcasts staff published as replays. Nothing streams until a
 * visitor taps one, and only one replay plays at a time (data and Stream minutes).
 */
export default function Replays({ replays }: { replays: LiveReplay[] }) {
  const [playing, setPlaying] = useState<string | null>(null);
  const [broken, setBroken] = useState<Set<string>>(() => new Set());
  if (!replays.length) return null;
  return (
    <section className={styles.replays} aria-labelledby="watch-again">
      <h2 id="watch-again">Watch again</h2>
      <p className={styles.replaysLede}>Recent EPE LAWA broadcasts. Video uses data — tap one to start it.</p>
      <ul className={styles.replayGrid}>
        {replays.map((replay) => {
          const length = duration(replay.durationSeconds);
          const when = new Date(replay.recordedAt).toLocaleDateString("en-GB", { timeZone: "Africa/Lagos", day: "numeric", month: "short", year: "numeric" });
          return (
            <li key={replay.id} className={styles.replay}>
              <div className={styles.replayMedia}>
                {playing === replay.id ? (
                  <iframe
                    src={`${replay.iframe}?autoplay=true&letterboxColor=transparent`}
                    title={`Replay: ${replay.title}`}
                    allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                    allowFullScreen
                    loading="lazy"
                    className={styles.frame}
                  />
                ) : (
                  <button type="button" className={styles.replayPlay} onClick={() => setPlaying(replay.id)} aria-label={`Play replay: ${replay.title}`}>
                    {!broken.has(replay.id) ? (
                      <img src={replay.thumbnail} alt="" loading="lazy" decoding="async" onError={() => setBroken((set) => new Set(set).add(replay.id))} />
                    ) : null}
                    <span className={styles.replayIcon} aria-hidden="true">▶</span>
                    {length ? <span className={styles.replayLength}>{length}</span> : null}
                  </button>
                )}
              </div>
              <h3>{replay.title}</h3>
              <p className={styles.replayMeta}>{when}</p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
