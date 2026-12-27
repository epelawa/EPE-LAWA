/** Public build-asset evidence only. Never include query strings, cookies or bodies. */
export function staticAssetPath(documentUrl: string, assetUrl: string): string | null {
  try {
    const document = new URL(documentUrl);
    const asset = new URL(assetUrl);
    return asset.origin === document.origin && !asset.username && !asset.password && asset.pathname.startsWith("/_next/static/")
      ? asset.pathname : null;
  } catch { return null; }
}

export function staticAssetProblem(documentUrl: string, assetUrl: string, status: number, contentType: string, cacheState: string): string | null {
  const path = staticAssetPath(documentUrl, assetUrl);
  if (!path) return null;
  const mime = contentType.split(";")[0]!.trim().toLowerCase();
  const wrongMime = status >= 200 && status < 300 && (
    path.endsWith(".js") && !["application/javascript", "text/javascript", "application/ecmascript", "text/ecmascript"].includes(mime)
    || path.endsWith(".css") && mime !== "text/css"
  );
  if (status < 400 && !wrongMime) return null;
  // Metadata is untrusted too; retain only bounded, printable MIME/cache tokens.
  const clean = (value: string) => value.replace(/[^a-zA-Z0-9/;= _.-]/g, "").slice(0, 80);
  return `build asset ${path} returned ${status}; type=${clean(mime) || "missing"}; cache=${clean(cacheState) || "unknown"}`;
}
