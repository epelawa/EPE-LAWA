/**
 * Lowest-quality Live playback for Data Saver — pure helpers (unit-tested).
 *
 * Cloudflare Stream's HLS master playlist lists several video renditions
 * (#EXT-X-STREAM-INF, each with a BANDWIDTH) plus a shared audio group
 * (#EXT-X-MEDIA:TYPE=AUDIO). Keeping only the lowest-bandwidth rendition (and
 * the audio it refers to) makes the player stay at that quality instead of
 * climbing to HD on a good connection. URIs are made absolute so the trimmed
 * playlist can be played from a file on the phone.
 */

function absolute(uri: string, base: string): string | null {
  try {
    const url = new URL(uri, base);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export type Variant = { info: string; uri: string; bandwidth: number };

export function variantsOf(master: string, base: string): Variant[] {
  const lines = master.split(/\r?\n/).map((line) => line.trim());
  const out: Variant[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (!lines[i].startsWith("#EXT-X-STREAM-INF:")) continue;
    const next = lines.slice(i + 1).find((line) => line && !line.startsWith("#"));
    const uri = next ? absolute(next, base) : null;
    const bandwidth = Number(/BANDWIDTH=(\d+)/.exec(lines[i])?.[1]);
    if (uri && Number.isFinite(bandwidth) && bandwidth > 0) out.push({ info: lines[i], uri, bandwidth });
  }
  return out;
}

/** A master playlist with only the lowest rendition, or null when the input is not a usable master playlist. */
export function lowestVariantManifest(master: string, base: string): { manifest: string; bandwidth: number } | null {
  if (!master.startsWith("#EXTM3U")) return null;
  const variants = variantsOf(master, base);
  if (variants.length < 1) return null;
  const lowest = variants.reduce((min, v) => (v.bandwidth < min.bandwidth ? v : min));
  const audioGroup = /AUDIO="([^"]+)"/.exec(lowest.info)?.[1] ?? null;
  const header: string[] = ["#EXTM3U"];
  for (const raw of master.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith("#EXT-X-VERSION") || line === "#EXT-X-INDEPENDENT-SEGMENTS") header.push(line);
    if (line.startsWith("#EXT-X-MEDIA:")) {
      if (/TYPE=AUDIO/.test(line) && audioGroup && !line.includes(`GROUP-ID="${audioGroup}"`)) continue;
      const uri = /URI="([^"]+)"/.exec(line)?.[1];
      if (uri) {
        const full = absolute(uri, base);
        if (!full) continue;
        header.push(line.replace(`URI="${uri}"`, `URI="${full}"`));
      } else header.push(line);
    }
  }
  return { manifest: `${header.join("\n")}\n${lowest.info}\n${lowest.uri}\n`, bandwidth: lowest.bandwidth };
}
