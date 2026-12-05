"use client";

import { useState } from "react";
import { SubmitButton } from "@epelawa/ui";
import ConfirmSubmit from "../../../components/confirm-submit";
import { deleteRecording, offerAudio, publishReplay, unpublishReplay, withdrawAudio } from "./actions";
import { LiveForm } from "./live-ui";
import { clock, formatBytes } from "./studio-media";
import styles from "./studio.module.css";

export type RecordingCard = {
  uid: string;
  title: string;
  created: string;
  duration: number;
  state: "ready" | "processing" | "live" | "error";
  percent: number;
  broadcastId: string | null;
  kind: "camera" | "encoder";
  replay: boolean;
  audio: "none" | "processing" | "ready" | "error";
  sizeBytes: number | null;
  deletesAt: string | null;
  thumbnail: string | null;
  iframe: string | null;
};

const LAGOS: Intl.DateTimeFormatOptions = { timeZone: "Africa/Lagos", dateStyle: "medium", timeStyle: "short" };

function daysLeft(iso: string | null): string | null {
  if (!iso) return null;
  const days = Math.ceil((Date.parse(iso) - Date.now()) / 86_400_000);
  return Number.isFinite(days) ? (days <= 1 ? "deleted within a day" : `deleted in ${days} days`) : null;
}

function Hidden({ card }: { card: RecordingCard }) {
  return (
    <>
      <input type="hidden" name="uid" value={card.uid} />
      {card.broadcastId ? <input type="hidden" name="broadcast" value={card.broadcastId} /> : null}
    </>
  );
}

function Card({ card }: { card: RecordingCard }) {
  const [playing, setPlaying] = useState(false);
  const [thumbFailed, setThumbFailed] = useState(false);
  const ready = card.state === "ready";
  const linked = Boolean(card.broadcastId);
  return (
    <article className={styles.card}>
      <div className={styles.cardMedia}>
        {playing && card.iframe ? (
          <iframe
            src={`${card.iframe}?autoplay=true&letterboxColor=transparent`}
            title={`Play ${card.title}`}
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
            className={styles.frame}
          />
        ) : (
          <button type="button" className={styles.cardPlay} disabled={!ready || !card.iframe} onClick={() => setPlaying(true)} aria-label={ready ? `Play ${card.title}` : `${card.title} is not ready`}>
            {card.thumbnail && ready && !thumbFailed ? (
              <img src={card.thumbnail} alt="" loading="lazy" decoding="async" onError={() => setThumbFailed(true)} />
            ) : null}
            <span className={styles.cardPlayIcon} aria-hidden="true">{ready ? "▶" : card.state === "live" ? "●" : card.state === "error" ? "!" : "…"}</span>
            {card.duration ? <span className={styles.cardDuration}>{clock(card.duration)}</span> : null}
          </button>
        )}
      </div>
      <div className={styles.cardBody}>
        <h3>{card.title}</h3>
        {/* Time-relative text: server and browser clocks differ by a moment. */}
        <p className={styles.cardMeta} suppressHydrationWarning>
          {new Date(card.created).toLocaleString("en-GB", LAGOS)}
          {card.sizeBytes ? ` · ${formatBytes(card.sizeBytes)}` : ""}
          {daysLeft(card.deletesAt) ? ` · ${daysLeft(card.deletesAt)}` : ""}
        </p>
        <p className={styles.chips}>
          <span className={styles.chip}>{card.kind === "camera" ? "Camera" : "Encoder"}</span>
          {card.state === "processing" ? <span className={styles.chip}>Preparing {card.percent ? `${card.percent}%` : "…"}</span> : null}
          {card.state === "live" ? <span className={styles.chip}>Recording now</span> : null}
          {card.state === "error" ? <span className={`${styles.chip} ${styles.chipBad}`}>Cloudflare could not process it</span> : null}
          {card.replay ? <span className={`${styles.chip} ${styles.chipOk}`}>Replay on /live</span> : null}
          {card.audio === "ready" ? <span className={`${styles.chip} ${styles.chipOk}`}>Past show in the app</span> : null}
          {card.audio === "processing" ? <span className={styles.chip}>Making audio…</span> : null}
          {card.audio === "error" ? <span className={`${styles.chip} ${styles.chipBad}`}>Audio failed</span> : null}
        </p>
        <div className={styles.cardActions}>
          {linked && ready ? (
            card.replay ? (
              <LiveForm action={unpublishReplay}><Hidden card={card} /><SubmitButton pendingLabel="Removing…" className="btn-secondary" useLegacyClasses>Remove replay</SubmitButton></LiveForm>
            ) : (
              <LiveForm action={publishReplay}><Hidden card={card} /><SubmitButton pendingLabel="Publishing…" className="btn-primary" useLegacyClasses>Publish replay</SubmitButton></LiveForm>
            )
          ) : null}
          {linked && ready ? (
            card.audio === "none" ? (
              <LiveForm action={offerAudio}><Hidden card={card} /><SubmitButton pendingLabel="Preparing…" className="btn-secondary" useLegacyClasses>Offer audio download</SubmitButton></LiveForm>
            ) : (
              <LiveForm action={withdrawAudio}><Hidden card={card} /><SubmitButton pendingLabel="Withdrawing…" className="btn-secondary" useLegacyClasses>Withdraw audio</SubmitButton></LiveForm>
            )
          ) : null}
          {card.state !== "live" ? (
            <LiveForm action={deleteRecording}>
              <Hidden card={card} />
              <ConfirmSubmit message={`Delete “${card.title}” at Cloudflare? Any replay or past show made from it disappears too. This cannot be undone.`} confirmLabel="Delete recording" className="btn-danger">Delete</ConfirmSubmit>
            </LiveForm>
          ) : null}
        </div>
        {!linked ? <p className={styles.cardNote}>Not linked to a broadcast, so it can only be watched or deleted.</p> : null}
      </div>
    </article>
  );
}

export default function Recordings({ cards }: { cards: RecordingCard[] }) {
  return (
    <div className={styles.cards}>
      {cards.map((card) => <Card key={card.uid} card={card} />)}
    </div>
  );
}
