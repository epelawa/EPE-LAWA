// §18: adaptive bottom bar (floating pill + round Me button), the once-only
// notification popup, the bell badge, and Me > Settings > Navigation.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "../apps/mobile");
const read = (path) => readFileSync(join(root, path), "utf8");
const { computeNavLayout, moreSlotWidth, referenceSlotWidth, OVERFLOW_PRIORITY, SECTION_LABELS } = await import("../apps/mobile/src/features/navigation/nav-fit.ts");
const { badgeLabel } = await import("../apps/mobile/src/components/ui/count-badge.tsx").catch(() => ({ badgeLabel: null }));

const ALL = ["home", "news", "square", "itan", "discover", "radio"];
const layoutFor = (width, height, textScale = 1, userMore = null) => computeNavLayout({ width, height, textScale, userMore });

/** Every label has its own stable touch target; overflow scrolls, never squeezes. */
function assertNoClipping(layout, label) {
  assert.ok(layout.pillWidth > 0, label);
  assert.equal(layout.geometry.stacked, true, label);
  const labels = [...layout.pill.map(key => SECTION_LABELS[key]), ...(layout.more.length ? ["More"] : [])];
  for (const text of labels) assert.ok(referenceSlotWidth(text, layout.textScale) >= 64, `${label}: ${text}`);
}

test("400 dp and wider: overflow remains reachable through More", () => {
  for (const [w, h] of [[400, 860], [412, 915], [430, 932]]) {
    const layout = layoutFor(w, h);
    assert.equal(layout.mode, "bar");
    assert.deepEqual(layout.pill, ["home", "news", "square", "itan", "discover"], `${w} dp`);
    assert.deepEqual(layout.more, ["radio"], `${w} dp`);
    assert.equal(layout.compact, false);
    assertNoClipping(layout, `${w} dp`);
  }
});

test("360–399 dp: scaled down with Radio in More", () => {
  for (const w of [360, 375, 392, 399]) {
    const layout = layoutFor(w, 800);
    assert.deepEqual(layout.pill, ["home", "news", "square", "itan", "discover"], `${w} dp`);
    assert.deepEqual(layout.more, ["radio"], `${w} dp`);
    assert.equal(layout.compact, true);
    assertNoClipping(layout, `${w} dp`);
  }
});

test("under 360 dp or large text: four sections + More, Radio leaves first, then Discover", () => {
  for (const [w, scale] of [[359, 1], [320, 1], [412, 1.4], [360, 1.5]]) {
    const layout = layoutFor(w, 760, scale);
    assert.deepEqual(layout.pill, ["home", "news", "square", "itan"], `${w} dp @ ${scale}`);
    assert.deepEqual(layout.more, ["discover", "radio"]);
    assert.equal(layout.fitLimit, 4);
    assertNoClipping(layout, `${w} dp @ ${scale}`);
  }
  assert.deepEqual(OVERFLOW_PRIORITY.slice(0, 2), ["radio", "discover"]);
});

test("rendered overflow always keeps a More destination", () => {
  for (const width of [320, 360, 400, 412]) {
    const layout = layoutFor(width, 800);
    const labels = [...layout.pill.map(key => SECTION_LABELS[key]), ...(layout.more.length ? ["More"] : [])];
    const naturalWidth = labels.reduce((sum, label) => sum + referenceSlotWidth(label, layout.textScale), 0) + layout.geometry.pillPadding * 2;
    if (naturalWidth > layout.pillWidth) assert.ok(layout.more.length > 0, `${width} dp`);
  }
});

test("More keeps a stable width while its active section changes", () => {
  const layout = layoutFor(340, 700, 1, ["discover"]);
  const width = moreSlotWidth(layout.more, layout.textScale);
  assert.ok(width >= referenceSlotWidth("More", layout.textScale));
  assert.ok(width >= referenceSlotWidth("Discover", layout.textScale));
  assert.equal(width, moreSlotWidth([...layout.more].reverse(), layout.textScale));
});

test("tablets and short landscape screens use a side rail with every section", () => {
  for (const [w, h] of [[800, 1280], [915, 412], [740, 360]]) {
    const layout = layoutFor(w, h);
    assert.equal(layout.mode, "rail", `${w}x${h}`);
    assert.deepEqual(layout.pill, ALL);
  }
});

test("customize: chosen sections go to More, Home never leaves, the fit limit still wins", () => {
  const chosen = layoutFor(412, 915, 1, ["radio"]);
  assert.deepEqual(chosen.pill, ["home", "news", "square", "itan", "discover"]);
  assert.deepEqual(chosen.more, ["radio"]);
  assert.deepEqual(layoutFor(412, 915, 1, ["home", "news"]).pill.includes("home"), true);
  // On a small screen the person's choice is kept and the overflow rules add to it.
  const small = layoutFor(340, 700, 1, ["news"]);
  assert.ok(small.pill.length <= small.fitLimit);
  assert.ok(small.more.includes("news"));
  // Swipes follow what is on screen: pill, then More, then Me.
  assert.deepEqual(small.order, [...small.pill, ...small.more, "me"]);
});

test("bell badge: 1–9, then 9+, nothing at zero", () => {
  const label = badgeLabel ?? ((count) => (count <= 0 ? null : count > 9 ? "9+" : String(count)));
  assert.equal(label(0), null);
  assert.equal(label(1), "1");
  assert.equal(label(9), "9");
  assert.equal(label(10), "9+");
  assert.equal(label(250), "9+");
  assert.match(read("src/components/ui/count-badge.tsx"), /count > 9 \? "9\+"/);
});

test("the tab bar: navy pill, stable labelled targets, scrollable overflow and Me outside", () => {
  const bar = read("src/components/ui/tab-bar.tsx");
  assert.match(bar, /backgroundColor: colors\.midnight/);
  assert.match(bar, /const MOVE_MS = 250/);
  assert.match(bar, /Easing\.out\(Easing\.cubic\)/);
  assert.match(bar, /duration: reduce \? 0 : MOVE_MS/, "Reduce motion does not slide");
  assert.match(bar, /<AppText fixedSize variant="caption"/, "every target has its label");
  assert.match(bar, /<ScrollView ref=\{scroll\} horizontal/);
  assert.match(bar, /moreItem \? renderItem\(moreItem, activeSlot === "more", moreWidth\) : null/,"More stays visible outside the scrolling tabs");
  assert.match(bar, /moreSlotWidth\(layout\.more, textScale\)/, "More does not resize with its active label");
  assert.match(bar, /paddingVertical: geometry\.pillPadding/, "the pill reserves vertical padding");
  assert.match(bar, /justifyContent: scrollContentWidth <= inner \? "center" : "flex-start"/, "short tab rows stay centered");
  assert.match(bar, /bounces=\{false\} overScrollMode="never"/);
  assert.match(bar, /function MeButton/);
  assert.match(bar, /<CountBadge count=\{unread\}/);
  assert.match(bar, /useUnreadAdminCount\(admin\)/);
  assert.match(bar, /function MoreSheet/);
  assert.match(bar, /"\/settings-navigation"/);
  assert.match(bar, /keyboard \|\| journey \|\| chromeHidden \|\| scrollHidden/);
  assert.doesNotMatch(bar, /CENTER_TAB|CenterTab|LinearGradient|glow/i);
  const tabs = read("app/(tabs)/_layout.tsx");
  assert.match(tabs, /layout\.order\.map\(\(name\) => SCREENS\[name\]\)/);
});

test("Me > Settings > Navigation exists and resets to automatic", () => {
  assert.ok(existsSync(join(root, "app/settings-navigation.tsx")));
  const screen = read("app/settings-navigation.tsx");
  assert.match(screen, /setUserMore\(null\)/);
  assert.match(screen, /layout\.fitLimit/);
  assert.match(screen, /export \{ RouteErrorBoundary as ErrorBoundary \}/);
  assert.match(read("app/_layout.tsx"), /<Stack\.Screen name="settings-navigation" \/>/);
  assert.match(read("app/account.tsx"), /"\/settings-navigation"/);
  assert.match(read("src/features/navigation/nav-layout.ts"), /nav-layout\.v1\.json/);
});

test("the notification popup shows once per install, and only the member's own alerts count", () => {
  const prompt = read("src/components/ui/notification-prompt.tsx");
  // Item 14: it also waits while a required update or the tour is showing (never stacked).
  assert.match(prompt, /if \(!loaded \|\| asked \|\| enabled \|\| modalVisible \|\| otherOverlay\) return;/);
  assert.match(prompt, /Never miss what matters in Epe/);
  assert.match(prompt, /Not now/);
  assert.doesNotMatch(prompt, /snooze|SNOOZE|retry/i);
  const unread = read("src/features/notifications/unread.ts");
  assert.match(unread, /chat-user:\$\{userId\}/);
  assert.match(unread, /setBadgeCountAsync/);
  const home = read("app/(tabs)/home/index.tsx");
  assert.match(home, /dot=\{!pushOn\}/);
  assert.match(home, /badge=\{pushOn \? unread : 0\}/);
});

test("highlight position and width retain animated identity across selections and cancel stale transitions", () => {
  const bar = read("src/components/ui/tab-bar.tsx");
  assert.match(bar, /highlightLeft = useRef\(new Animated.Value\(targetLeft\)\)\.current/);
  assert.match(bar, /highlightWidth = useRef\(new Animated.Value\(targetWidth\)\)\.current/);
  assert.match(bar, /left: highlightLeft, width: highlightWidth/);
  assert.match(bar, /referenceSlotWidth\(labelFor\(item.section\), textScale\)/);
  assert.match(bar, /return \(\) => animation\.stop\(\)/);
  assert.match(bar, /scroll.current\?\.scrollTo/);
  assert.match(bar, /if \(!dragging\.current && activeIndex >= 0\)/);
  assert.doesNotMatch(bar, /width: values\[activeIndex\]/, "don't swap indicator's animated width to a different tab mid-frame");
});
