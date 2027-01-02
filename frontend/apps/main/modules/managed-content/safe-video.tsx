"use client";

import { useState } from "react";
import { managedContentVideoEmbedUrl } from "@epelawa/managed-content";

export function SafeVideo({ url, title }: { url: string; title: string }) {
  const [load, setLoad] = useState(false);
  const embed = managedContentVideoEmbedUrl(url);
  if (!embed) return null;
  if (embed.endsWith(".mp4")) {
    return <video controls preload="none" src={embed} aria-label={title} style={{ maxWidth: "100%", width: 720 }} />;
  }
  if (!load) return <button type="button" className="btn-secondary" onClick={() => setLoad(true)}>Load video</button>;
  return (
    <iframe
      src={embed}
      title={title}
      width={720}
      height={405}
      loading="lazy"
      allowFullScreen
      referrerPolicy="strict-origin-when-cross-origin"
      allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
      style={{ maxWidth: "100%", border: 0 }}
    />
  );
}
