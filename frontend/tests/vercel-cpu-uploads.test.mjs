// Vercel CPU, CDN caching, polling, rate limits and upload compression (PR "2+3").
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cdnListCacheHeader, CDN_LIST_CACHE } from "../apps/main/lib/cdn-cache.ts";
import { readWebpHeader, storableWebpAsIs, MAX_STORED_SIDE } from "../packages/image-optimizer/src/optimize.ts";

const root = new URL("../../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");

/** A minimal single-chunk lossy WebP header of the given size (frame data padded with zeros). */
function lossyWebp(width, height, payload = 200) {
  const vp8 = new Uint8Array(payload);
  vp8.set([0x00, 0x00, 0x00, 0x9d, 0x01, 0x2a, width & 0xff, (width >> 8) & 0x3f, height & 0xff, (height >> 8) & 0x3f]);
  const bytes = new Uint8Array(20 + payload);
  const view = new DataView(bytes.buffer);
  bytes.set([..."RIFF"].map((c) => c.charCodeAt(0)), 0);
  view.setUint32(4, bytes.byteLength - 8, true);
  bytes.set([..."WEBPVP8 "].map((c) => c.charCodeAt(0)), 8);
  view.setUint32(16, payload, true);
  bytes.set(vp8, 20);
  return bytes;
}

/** An extended (VP8X) WebP built from [id, payloadLength] chunks after the VP8X header; flags left clear. */
function extendedWebp(width, height, chunks) {
  const parts = [["VP8X", 10], ...chunks];
  const total = parts.reduce((sum, [, size]) => sum + 8 + size + (size & 1), 0);
  const bytes = new Uint8Array(12 + total);
  const view = new DataView(bytes.buffer);
  const put = (offset, text) => bytes.set([...text].map((c) => c.charCodeAt(0)), offset);
  put(0, "RIFF"); view.setUint32(4, bytes.byteLength - 8, true); put(8, "WEBP");
  let offset = 12;
  for (const [id, size] of parts) {
    put(offset, id); view.setUint32(offset + 4, size, true);
    if (id === "VP8X") {
      bytes.set([(width - 1) & 0xff, ((width - 1) >> 8) & 0xff, ((width - 1) >> 16) & 0xff], offset + 12);
      bytes.set([(height - 1) & 0xff, ((height - 1) >> 8) & 0xff, ((height - 1) >> 16) & 0xff], offset + 15);
    }
    offset += 8 + size + (size & 1);
  }
  return bytes;
}

test("public list pages get a short CDN cache; navigations, actions and other paths do not", () => {
  const plain = new Headers();
  for (const path of ["/news", "/business-directory", "/who-is-who", "/tourism", "/itan-ilu-mi", "/map/contribute", "/news/author/ada", "/forum", "/forum/category/general"]) {
    assert.equal(cdnListCacheHeader("GET", path, plain), CDN_LIST_CACHE, path);
  }
  assert.equal(CDN_LIST_CACHE, "s-maxage=60, stale-while-revalidate=300");
  for (const path of ["/dashboard", "/login", "/forum/thread/hello", "/forum/new", "/admin", "/news/some-story", "/search"]) {
    assert.equal(cdnListCacheHeader("GET", path, plain), null, path);
  }
  assert.equal(cdnListCacheHeader("POST", "/news", plain), null);
  for (const header of ["rsc", "next-router-prefetch", "next-action"]) {
    assert.equal(cdnListCacheHeader("GET", "/news", new Headers({ [header]: "1" })), null, header);
  }
  assert.match(read("frontend/apps/main/proxy.ts"), /Vercel-CDN-Cache-Control/);
});

test("public pages read the database without the visitor session", () => {
  const publicDb = read("frontend/apps/main/lib/supabase-public.ts");
  assert.match(publicDb, /persistSession: false/);
  assert.doesNotMatch(publicDb, /cookies\(\)|SERVICE_ROLE/);
  for (const page of ["news/page.tsx", "business-directory/page.tsx", "who-is-who/page.tsx", "tourism/page.tsx", "itan-ilu-mi/page.tsx", "news/[slug]/page.tsx"]) {
    const source = read(`frontend/apps/main/app/${page}`);
    assert.match(source, /publicDb\(\)/, page);
    assert.doesNotMatch(source, /auth\.getUser\(\)|from "next\/headers"/, page);
  }
  assert.match(read("frontend/apps/main/app/news/[slug]/page.tsx"), /export const revalidate = 600;/);
});

test("staff changes refresh exactly the public pages that show them", () => {
  const refresh = read("frontend/apps/admin/lib/public-refresh.ts");
  assert.match(refresh, /news: \["\/", "\/news", "\/news\/\[slug\]"/);
  assert.match(refresh, /revalidatePath\("\/", "layout"\)/, "a restore drops every cached page");
  assert.match(read("frontend/apps/main/lib/public-refresh.ts"), /export \{[^}]*refreshPublic[^}]*\} from/);
  assert.match(read("frontend/apps/admin/lib/actions.ts"), /refreshPublic\("news"\)/);
  assert.match(read("frontend/apps/admin/app/(protected)/danger/actions.ts"), /refreshPublic\("everything"\)/);
  assert.match(read("frontend/apps/main/app/api/mobile/admin/route.ts"), /refreshPublic\("everything"\)/);
});

test("search and article views are rate limited per network and search answers are CDN cached", () => {
  const search = read("frontend/apps/main/app/api/search/route.ts");
  assert.match(search, /status: 429/);
  assert.match(search, /"retry-after": "600"/i);
  assert.match(search, /public, max-age=60, s-maxage=300, stale-while-revalidate=600/);
  assert.doesNotMatch(search, /private, max-age=60/);
  const view = read("frontend/apps/main/app/api/news/view/route.ts");
  assert.match(view, /publicDb\(\)/);
  assert.doesNotMatch(view, /createClient\(\)/);
  const scopes = read("frontend/apps/main/lib/form-server.ts");
  for (const scope of ["site_search", "article_view", "member_comment", "notification_update"]) assert.match(scopes, new RegExp(`${scope}:`), scope);
});

test("live polling is shared, slower and pauses in background tabs", () => {
  const feed = read("frontend/apps/main/lib/live-home-feed.ts");
  assert.match(feed, /export function subscribeLiveHome/);
  assert.match(feed, /visibilityState/);
  assert.match(feed, /60_000|60000/);
  for (const component of ["home-live-pill.tsx", "home-breaking-ticker.tsx"]) {
    const source = read(`frontend/apps/main/components/${component}`);
    assert.match(source, /subscribeLiveHome\(/, component);
    assert.doesNotMatch(source, /setInterval|setTimeout\(poll|fetch\("\/api\/live\/home/, component);
  }
  const forum = read("frontend/apps/main/app/api/live/forum/route.ts");
  assert.match(forum, /publicDb\(\)/);
  assert.match(forum, /s-maxage=30, stale-while-revalidate=60/);
  const count = read("frontend/apps/main/app/forum/live-count.tsx");
  assert.doesNotMatch(count, /no-store/);
  assert.match(count, /visibilityState/);
  const notifications = read("frontend/apps/main/components/notification-live-refresh.tsx");
  assert.match(notifications, /const CHECK_MS = 60_000;/);
  assert.match(notifications, /\.limit\(1\)/);
});

test("browser-compressed WebP uploads are stored as they are; anything else is re-encoded", () => {
  const ok = lossyWebp(1200, 800);
  assert.deepEqual(readWebpHeader(ok), { width: 1200, height: 800, animated: false, metadata: false, alpha: false });
  const kept = storableWebpAsIs(ok);
  assert.ok(kept, "a clean, small WebP is kept");
  assert.equal(kept.mimeType, "image/webp");
  assert.equal(Buffer.compare(kept.bytes, Buffer.from(ok)), 0, "kept byte for byte");

  assert.equal(storableWebpAsIs(lossyWebp(MAX_STORED_SIDE + 1, 600)), null, "too large: re-encoded");
  const truncated = ok.subarray(0, ok.byteLength - 10);
  assert.equal(readWebpHeader(truncated), null, "declared length must match");
  const appended = new Uint8Array(ok.byteLength + 12);
  appended.set(ok);
  new DataView(appended.buffer).setUint32(4, appended.byteLength - 8, true);
  assert.equal(readWebpHeader(appended), null, "nothing may follow the single image chunk");
  // Extended WebP: the chunks decide, not the flags. Alpha + one image is kept; EXIF/XMP/ICC or animation is not.
  assert.ok(storableWebpAsIs(extendedWebp(800, 600, [["ALPH", 120], ["VP8 ", 400]])), "alpha photo kept");
  for (const extra of ["EXIF", "XMP ", "ICCP", "ANIM", "zzzz"]) {
    assert.equal(storableWebpAsIs(extendedWebp(800, 600, [["VP8 ", 400], [extra, 40]])), null, `${extra} chunk forces a re-encode even with clear flags`);
  }
  assert.equal(storableWebpAsIs(extendedWebp(800, 600, [["VP8 ", 200], ["VP8 ", 200]])), null, "two image chunks");
  const cut = extendedWebp(800, 600, [["VP8 ", 400]]);
  new DataView(cut.buffer).setUint32(34, 9999, true); // the VP8 chunk size field
  assert.equal(readWebpHeader(cut), null, "chunk sizes must tile the file");
  // 12-byte header + 10-byte VP8X + odd 27-byte image chunk = 65 bytes: the padding byte is missing.
  const padded = extendedWebp(800, 600, [["VP8 ", 27]]);
  assert.equal(padded.byteLength, 66);
  assert.ok(readWebpHeader(padded), "with its padding byte the file is valid");
  const unpadded = padded.slice(0, 65);
  new DataView(unpadded.buffer).setUint32(4, unpadded.byteLength - 8, true);
  assert.equal(readWebpHeader(unpadded), null, "an odd final chunk without its padding byte is truncated");
  const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, ...new Array(80).fill(0)]);
  assert.equal(readWebpHeader(jpeg), null, "a JPEG labelled as WebP is not trusted");
});

test("admin and member image pickers shrink photos in the browser before upload", () => {
  const browser = read("frontend/packages/image-optimizer/src/browser.ts");
  assert.match(browser, /image\/webp/);
  assert.match(browser, /export async function compressFileInput/);
  assert.match(browser, /new DataTransfer\(\)/);
  assert.match(read("frontend/packages/image-optimizer/package.json"), /"\.\/browser"/);
  assert.match(read("frontend/apps/main/lib/client-image.ts"), /from "@epelawa\/image-optimizer\/browser"/);
  assert.match(read("frontend/apps/admin/components/upload-modal-field.tsx"), /holdFormUntil\(input, compressFileInput\(input\)/);
  assert.match(read("frontend/apps/admin/components/news-cover-url-fields.tsx"), /holdFormUntil\(input, compressFileInput\(input\)/);
});

test("the storage desk lists uploaded photos that no page uses", () => {
  const jobs = read("frontend/apps/admin/lib/storage-jobs.ts");
  assert.match(jobs, /export const UNPLACED_LIMIT = 200;/);
  assert.match(jobs, /unplaced_images: plan[\s\S]*?entry\.bucket === "public" && entry\.object\.key\.startsWith\(MEDIA_PREFIX\) && isImageObject\(entry\.object\)/);
  // Leftover direct-upload copies are cleaned up but never shown as "photos no page uses".
  assert.match(jobs, /listBucket\("public", STAGED_PREFIX\)[\s\S]*?stagedLeftovers\(incoming\.objects\)/);
  const page = read("frontend/apps/admin/app/(protected)/storage/page.tsx");
  assert.match(page, /<UnplacedImages job=\{latestCheck \?\? null\} \/>/);
  assert.match(page, /\/api\/media\/thumb\?key=\$\{encodeURIComponent\(item\.key\)\}&w=320/);
});

test("cached detail pages never cache a database failure", () => {
  const helper = read("frontend/apps/main/lib/cached-render.ts");
  assert.match(helper, /NEXT_PHASE === "phase-production-build"/);
  assert.match(helper, /throw new Error/);
  for (const page of ["news/[slug]/page.tsx", "tourism/[slug]/page.tsx", "business-directory/[slug]/page.tsx", "who-is-who/[slug]/page.tsx"]) {
    assert.match(read(`frontend/apps/main/app/${page}`), /failCachedRender\(/, page);
  }
});

test("reviewers can still restore hidden comments, read privately and never cached", () => {
  const viewer = read("frontend/apps/main/app/api/news/[id]/viewer/route.ts");
  // Hidden rows come from a function that checks moderation.review and returns a guest flag, not author ids.
  assert.match(viewer, /db\.rpc\("comment_hidden_for_review", \{ p_article_id: id \}\)/);
  assert.match(viewer, /isReviewer\s*\n?\s*\? await Promise\.all/);
  const thread = read("frontend/apps/main/app/news/comment-thread.tsx");
  assert.doesNotMatch(thread, /"hidden"/);
  const view = read("frontend/apps/main/app/news/comment-thread-view.tsx");
  assert.match(view, /viewer\?\.hiddenComments/);
  // A failed staff read fails the whole request (503), so the page keeps its last good viewer state.
  assert.equal((viewer.match(/if \(result\.error\) throw result\.error;/g) ?? []).length, 2);
  // The private hidden state replaces a cached row with the same id instead of being dropped.
  assert.match(view, /for \(const \{ guest: _guest, \.\.\.row \} of hidden\) byId\.set\(row\.id, row\)/);
  // Replies can be hidden and restored too, not only top-level comments.
  assert.match(view, /reviewer && reply\.state !== "deleted" \? <ModerateForm slug=\{slug\} comment=\{reply\} noun="reply" \/>/);
  assert.match(view, /reviewer && comment\.state !== "deleted" \? <ModerateForm slug=\{slug\} comment=\{comment\} \/>/);
});

test("the page language follows the visitor's choice on cached pages", () => {
  const translator = read("frontend/apps/main/components/yoruba-translator.tsx");
  assert.match(translator, /root\.lang = lang === "yo" \? "yo" : "en";/);
  // Smoke sign-ins use a page-readable session cookie, as @supabase/ssr writes it.
  assert.doesNotMatch(read("frontend/tests/browser-smoke/dashboard-tabs.spec.ts"), /httpOnly: true/);
});

test("topic links keep their filter for signed-in readers; a newer photo pick always wins", () => {
  assert.match(read("frontend/apps/main/components/member-news-redirect.tsx"), /if \(!signedIn \|\| params\.get\("tag"\)\) return;/);
  assert.match(read("frontend/packages/image-optimizer/src/browser.ts"), /if \(input\.files\?\.\[0\] !== file\) return null;/);
  assert.match(read("frontend/apps/admin/components/upload-modal-field.tsx"), /latest\.current === file/);
});

test("forum lists are shared by every visitor; the member's parts load in the browser", () => {
  for (const page of ["frontend/apps/main/app/forum/page.tsx", "frontend/apps/main/app/forum/category/[slug]/page.tsx", "frontend/apps/main/components/follow-button.tsx"]) {
    const source = read(page);
    assert.doesNotMatch(source, /auth\.getUser\(\)|lib\/supabase"/, `${page} must not read the session on the server`);
  }
  assert.match(read("frontend/apps/main/app/forum/page.tsx"), /publicDb\(\)/);
  assert.match(read("frontend/apps/main/app/forum/category/[slug]/page.tsx"), /publicDb\(\)/);
  assert.match(read("frontend/apps/main/components/follow-button.tsx"), /^"use client";/);
  const member = read("frontend/apps/main/app/forum/forum-member.tsx");
  assert.match(member, /^"use client";/);
  assert.match(member, /setState\(EMPTY\);\n    if \(!member\.signedIn \|\| !member\.userId\) return;/, "signed-out visitors make no extra requests");
  // Switching accounts restarts the member reads and never shows the previous member's state.
  assert.match(member, /\[member\.signedIn, member\.userId, withProfile, withCategories\]/);
  assert.match(member, /userId !== expectedUser\) return;/);
  const follow = read("frontend/apps/main/components/follow-button.tsx");
  assert.match(follow, /if \(!member\.signedIn \|\| !member\.userId\) \{ setFollowing\(null\); return; \}/);
  assert.match(follow, /following\.user !== member\.userId\) return/);
  assert.match(read("frontend/apps/main/lib/use-member.ts"), /userId: session\?\.user\?\.id \?\? null/);
  // A vote stands even when its totals cannot be read straight away.
  const poll = read("frontend/apps/main/app/poll-actions.ts");
  assert.match(poll, /return \{ voted: true, totals: resultsError \? null : pollTotals\(data\) \};/);
  const card = read("frontend/apps/main/components/site-poll-card.tsx");
  assert.match(card, /if \(!next\) next = await readTotals\(pollRow\.id\);/);
  assert.match(read("frontend/apps/main/app/forum/thread/[slug]/page.tsx"), /supabase\.auth\.getUser\(\)/, "conversations stay live and personal");
});

test("pressing Save while a staff photo is still being shrunk waits, then sends the smaller photo", async () => {
  const { compressFileInputBeforeSubmit } = await import("../packages/image-optimizer/src/browser.ts");
  const listeners = [];
  const submitted = [];
  const form = {
    isConnected: true,
    addEventListener: (type, fn, capture) => listeners.push({ type, fn, capture }),
    requestSubmit: (submitter) => submitted.push(submitter),
  };
  // No DataTransfer here, so compression resolves on the next tick with the same file.
  const file = { name: "photo.jpg", type: "image/jpeg", size: 9_000_000 };
  const input = { form, files: [file] };
  const work = compressFileInputBeforeSubmit(input);
  assert.equal(listeners.length, 1);
  assert.equal(listeners[0].type, "submit");
  assert.equal(listeners[0].capture, true, "runs before React's form handling");
  const button = { isConnected: true };
  globalThis.HTMLElement ??= class {};
  Object.setPrototypeOf(button, globalThis.HTMLElement.prototype);
  let prevented = false, stopped = false;
  listeners[0].fn({ submitter: button, preventDefault: () => { prevented = true; }, stopImmediatePropagation: () => { stopped = true; } });
  assert.equal(prevented && stopped, true, "the early press is held");
  assert.equal(await work, file);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(submitted, [button], "sent once, with the same button, after compression");
  // Nothing pending: a later press goes straight through.
  let later = false;
  listeners[0].fn({ submitter: button, preventDefault: () => { later = true; }, stopImmediatePropagation: () => {} });
  assert.equal(later, false);
  compressFileInputBeforeSubmit(input);
  assert.equal(listeners.length, 1, "one listener per form");
  // A double press while the photo is still being prepared sends the form once, not twice.
  submitted.length = 0;
  const again = compressFileInputBeforeSubmit(input);
  let held = 0;
  for (let press = 0; press < 3; press += 1) listeners[0].fn({ submitter: button, preventDefault: () => { held += 1; }, stopImmediatePropagation: () => {} });
  assert.equal(held, 3, "every press during preparation is stopped");
  await again;
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(submitted, [button], "three presses, one submission");
  for (const field of ["upload-modal-field.tsx", "news-cover-url-fields.tsx"]) {
    assert.match(read(`frontend/apps/admin/components/${field}`), /holdFormUntil\(input, compressFileInput\(input\)/, field);
  }
});
