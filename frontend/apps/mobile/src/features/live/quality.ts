/**
 * Picks the Live playback address. Data Saver on → a trimmed copy of the
 * broadcast's playlist holding only its lowest rendition, written to the app
 * cache and played from there. Anything unexpected falls back to the normal
 * adaptive stream, so Live always plays.
 */
import { File, Paths } from "expo-file-system";
import { lowestVariantManifest } from "./quality-core";

export type LiveSource = { uri: string; lowest: boolean; kbps: number };

export async function liveSource(hls: string, saver: boolean): Promise<LiveSource> {
  if (!saver) return { uri: hls, lowest: false, kbps: 0 };
  try {
    const response = await fetch(hls, { headers: { accept: "application/vnd.apple.mpegurl" } });
    if (!response.ok) return { uri: hls, lowest: false, kbps: 0 };
    const trimmed = lowestVariantManifest(await response.text(), response.url || hls);
    if (!trimmed) return { uri: hls, lowest: false, kbps: 0 };
    const file = new File(Paths.cache, `live-lowest-${Date.now() % 100000}.m3u8`);
    file.create({ overwrite: true });
    file.write(trimmed.manifest);
    return { uri: file.uri, lowest: true, kbps: Math.round(trimmed.bandwidth / 1000) };
  } catch {
    return { uri: hls, lowest: false, kbps: 0 };
  }
}
