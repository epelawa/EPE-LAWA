/** Pure helpers for the in-app Live studio (unit-tested). */

export function clock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(0, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(bytes < 100 * 1024 ** 2 ? 1 : 0)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

/** Less than five minutes to the automatic cut-off. */
export function nearCutOff(elapsedSeconds: number, limitSeconds: number): boolean {
  return limitSeconds - elapsedSeconds < 5 * 60;
}

export function linkText(link: "idle" | "connecting" | "connected" | "reconnecting" | "failed", kbps: number | null): string | null {
  switch (link) {
    case "connecting": return "Connecting to Cloudflare…";
    case "connected": return `Sending to Cloudflare${kbps ? ` · ${kbps >= 1000 ? `${(kbps / 1000).toFixed(1)} Mbps` : `${kbps} kbps`}` : ""}`;
    case "reconnecting": return "Connection dropped · reconnecting…";
    case "failed": return "Not connected — press Reconnect";
    default: return null;
  }
}
