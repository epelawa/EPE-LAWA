import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {mobileNavigationCurrentState, shouldRenderMobileNavigation} from '../apps/main/lib/navigation.ts';
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const nav=read('../apps/main/components/mobile-bottom-nav.tsx');
const css=read('../apps/main/components/navigation-refinement.css');
const homeCss=read('../apps/main/app/home.css');
const layout=read('../apps/main/app/layout.tsx');
const dashboardCss=read('../apps/main/app/dashboard/dashboard.module.css');
const dashboard=read('../apps/main/app/dashboard/page.tsx');

test('mobile bottom navigation matches the dashboard tabs and uses only mounted routes',()=>{
  for (const [label,href] of [['Home','/dashboard?tab=home'],['Discover','/dashboard?tab=discover'],['Notifications','/dashboard?tab=notifications'],['Saved','/dashboard?tab=saved'],['Profile','/dashboard?tab=profile']]) {
    assert.match(nav,new RegExp(`label: "${label}", Icon:`));
    assert.match(nav,new RegExp(`href: "${href.replaceAll('/','\\/').replaceAll('?','\\?')}", label: "${label}"`));
  }
  assert.doesNotMatch(nav,/PUBLIC_TABS|label: "News"|label: "Account"/);
  assert.match(nav,/DASHBOARD_TABS\.map\(\(tab\)/);
  const mobileLandmark=nav.match(/<nav className="mobile-bottom-nav" aria-label="(Mobile (?:primary|bottom) navigation)"/);
  assert.ok(mobileLandmark?.[1].trim(),'mobile bottom tabs expose a named navigation landmark');
  const tabs=nav.match(/const DASHBOARD_TABS:[\s\S]*?\n\];/);
  assert.ok(tabs,'dashboard tabs declaration exists');
  assert.equal([...tabs[0].matchAll(/\{ key: "(?:home|discover|notifications|saved|profile)", href:/g)].length,5);
  assert.match(nav,/aria-current=\{current\}/);
  // Pages are cached for everyone, so the members-only tab bar checks sign-in in the browser.
  const memberNav=read('../apps/main/components/member-mobile-nav.tsx');
  assert.match(memberNav,/return useMember\(\)\.signedIn \? <MobileBottomNav \/> : null;/);
  assert.match(layout,/<MemberMobileNav\s*\/>/);
  assert.doesNotMatch(dashboard,/MobileBottomNav/);
  assert.match(dashboard,/if \(authError \|\| !user\) redirect/);
});

test('mobile bottom tabs mark exact pages and the Discover section semantically',()=>{
  assert.equal(mobileNavigationCurrentState('/','home'),undefined);
  assert.equal(mobileNavigationCurrentState('/dashboard','home','?tab=home'),'page');
  assert.equal(mobileNavigationCurrentState('/dashboard','home'),'page');
  assert.equal(mobileNavigationCurrentState('/dashboard','home','?tab=unknown'),'page');
  assert.equal(mobileNavigationCurrentState('/dashboard','discover','?tab=discover'),'page');
  assert.equal(mobileNavigationCurrentState('/dashboard','notifications','?tab=notifications'),'page');
  assert.equal(mobileNavigationCurrentState('/dashboard','home','?tab=notifications'),undefined);
  assert.equal(mobileNavigationCurrentState('/dashboard','saved','?tab=saved'),'page');
  assert.equal(mobileNavigationCurrentState('/dashboard','profile','?tab=profile'),'page');
  assert.equal(mobileNavigationCurrentState('/dashboard','saved','?tab=profile'),undefined);
  assert.equal(mobileNavigationCurrentState('/news/smoke-breaking-story','discover'),'location');
  assert.equal(mobileNavigationCurrentState('/news/smoke-breaking-story','home'),undefined);
  assert.equal(mobileNavigationCurrentState('/map','discover'),undefined);
  assert.equal(mobileNavigationCurrentState('/business-directory/submit','discover'),undefined);
  assert.equal(mobileNavigationCurrentState('/forum','discover'),undefined);
});

test('private screens are excluded; mobile bar has keyboard/touch access and no overlap',()=>{
  for (const path of ['/','/news','/tourism','/map','/forum','/admin','/admin/newsroom','/auth/verify','/login','/forgot-password','/status/500']) {
    assert.equal(shouldRenderMobileNavigation(path),false,path);
  }
  assert.equal(shouldRenderMobileNavigation('/dashboard'),true);
  assert.equal(shouldRenderMobileNavigation('/dashboard/profile'),false);
  assert.equal(shouldRenderMobileNavigation('/news/smoke-breaking-story'),true);
  assert.equal(shouldRenderMobileNavigation('/news/smoke-breaking-story/'),true);
  assert.equal(shouldRenderMobileNavigation('/news/smoke-breaking-story/comments'),false);
  assert.match(css,/@media\s*\(max-width:\s*767px\)/);
  assert.match(css,/\.mobile-bottom-nav__link[^\{]*\{[^}]*min-height:\s*56px/);
  assert.match(css,/\.mobile-bottom-nav ul\s*\{[^}]*display:\s*flex[^}]*overflow-x:\s*auto/);
  assert.match(css,/\.mobile-bottom-nav li\s*\{[^}]*flex:\s*1 0 64px/);
  assert.match(css,/--mobile-nav-clearance:\s*calc\(68px \+ env\(safe-area-inset-bottom/);
  assert.match(css,/body:has\(\.mobile-bottom-nav\)[^{]*\{[^}]*height:\s*100dvh[^}]*overflow:\s*hidden/);
  assert.match(css,/body:has\(\.mobile-bottom-nav\) \.site-main\s*\{[^}]*min-height:\s*0[^}]*overflow-y:\s*auto/);
  assert.match(css,/body:has\(\.mobile-bottom-nav\) \.site-footer\s*\{[^}]*display:\s*none/);
  assert.match(homeCss,/\.public-home\s+\.home-news\s*\{[^}]*padding-block:\s*clamp\(36px/);
  assert.match(css,/env\(safe-area-inset-bottom,\s*0px\)/);
  assert.match(css,/\.mobile-bottom-nav__link:focus-visible/);
  assert.match(css,/body:has\(\.mobile-bottom-nav\) \.toast-region\s*\{[^}]*bottom:\s*calc\(var\(--mobile-nav-clearance,68px\)/);
  assert.match(css,/body:has\(\.focused-error-shell\) \.mobile-bottom-nav/);
  assert.match(dashboardCss,/@media\s*\(max-width:\s*767px\)\s*\{\s*\.tabs\s*\{\s*display:\s*none;\s*\}\s*\}/);
  assert.match(nav,/aria-label="Mobile primary navigation"/);
  const header=read('../apps/main/components/site-header.tsx');
  assert.doesNotMatch(header,/Appearance|appearance|ThemeToggle|Member dashboard|href="\/dashboard"/);
  assert.match(header,/renderLink\("\/auth", "Create account", "btn-primary"\)/);
  assert.match(header,/renderLink\("\/login", "Sign in", "btn-secondary"\)/);
  const desktopLandmark=header.match(/<nav ref=\{desktopNavRef\} className="site-head__nav" aria-label="([^"]+)"/);
  const menuNames=header.match(/aria-label=\{drawerOpen \? "([^"]+)" : "([^"]+)"\}/);
  assert.ok(desktopLandmark?.[1].trim(),'desktop navigation exposes a named landmark');
  assert.ok(menuNames?.[1].trim()&&menuNames?.[2].trim(),'menu trigger has accessible names for open and close states');
  assert.match(header,/aria-label="Close [^"]*menu"/);
});

test('homepage hero copy retains the shared 16px minimum side gutter on phones',()=>{
  const globals=read('../apps/main/app/globals.css');
  const contentRule=homeCss.match(/\.home-hero__content\s*\{([^}]*)\}/);
  assert.ok(contentRule,'hero content rule exists');
  assert.doesNotMatch(contentRule[1],/\bwidth\s*:\s*100%/i,'hero must not override ep-container width');
  assert.match(globals,/--gutter:\s*clamp\(16px,\s*4vw,\s*48px\)/);
  assert.match(globals,/\.ep-container[^\{]*\{\s*width:\s*min\(var\(--content-max\),\s*calc\(100%\s*-\s*var\(--gutter\)\s*\*\s*2\)\)/);
});
