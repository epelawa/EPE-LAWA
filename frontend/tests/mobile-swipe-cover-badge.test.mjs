import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const root = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const mobile = (path) => root(`frontend/apps/mobile/${path}`);

test("swiping between sections lands on a page that is already drawn", () => {
  const layout = mobile("app/(tabs)/_layout.tsx");
  // Every section stays attached to the native pager (Android otherwise detaches pages).
  assert.match(layout, /offscreenPageLimit=\{layout\.order\.length\}/);
  // react-native-tab-view does not forward offscreenPageLimit on its own: the patch does.
  const patch = root("patches/react-native-tab-view@4.3.5.patch");
  assert.match(patch, /\+\s+offscreenPageLimit: offscreenPageLimit,/);
  assert.match(patch, /\+\s+offscreenPageLimit=\{offscreenPageLimit\}/);
  assert.match(root("pnpm-workspace.yaml"), /patchedDependencies:\n\s+react-native-tab-view@4\.3\.5: patches\/react-native-tab-view@4\.3\.5\.patch/);
  // Lists keep their rows while their section is off-screen (no blank list on arrival).
  assert.match(mobile("src/lib/scroll-feel.ts"), /removeClippedSubviews: false/);
});

test("the article cover takes the photo's own shape and is never stretched", () => {
  const article = mobile("app/article/[slug].tsx");
  assert.match(article, /onSize=\{\(w, h\) => setCoverRatio\(h \/ w\)\}/);
  assert.match(article, /fit=\{coverFits \? "cover" : "contain"\}/);
  assert.match(article, /COVER_RATIO_MIN = 9 \/ 16/);
  assert.match(article, /COVER_RATIO_MAX = 5 \/ 4/);
  // The pull-down zoom stops at 2x instead of growing without limit.
  assert.match(article, /outputRange: \[2, 1\], extrapolate: "clamp"/);
  const cover = mobile("src/components/ui/cover-image.tsx");
  assert.match(cover, /contentFit=\{fit\}/);
  assert.match(cover, /blurRadius=\{24\}/);
  assert.match(cover, /savedImageUrl\(uri, thumb, saver\)/);
});

test("Square in the bottom bar shows unread messages like the inbox rows", () => {
  const bar = mobile("src/components/ui/tab-bar.tsx");
  assert.match(bar, /const chatUnread = useUnreadChats\(\);/);
  assert.match(bar, /\{ square: chatUnread \}/);
  // Square moved into More: More carries the badge.
  assert.match(bar, /includes\("square"\)\) badges\.more = chatUnread/);
  assert.match(bar, /<ChatBadge count=\{badges\[item\.key\]\} \/>/);
  // A fill made for white text (cobalt is a text colour in dark mode).
  assert.match(bar, /backgroundColor: colors\.badgeFill/);
  assert.match(bar, /badgeText\(count\)/);
  // Screen readers hear the count with the tab name.
  assert.match(bar, /unread \$\{count === 1 \? "message" : "messages"\}/);
});
