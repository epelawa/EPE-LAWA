/// <reference types="node" />
/**
 * Builds the in-app copy of the legal pages from the website's own source
 * (frontend/apps/main/app/{terms,privacy,guidelines,about}/page.tsx), so the
 * app never needs a browser and works offline from the first launch.
 *
 *   pnpm --filter ./frontend/apps/mobile legal:build
 *
 * The frontend test `mobile-legal-bundle` fails if the website copy changes
 * without re-running this, so the two can never drift. Staff notes edited in
 * Admin (site_pages) and the live page text are still loaded on top at runtime.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseLegalHtml, type LegalBlock } from "../src/features/legal/html";
import { blocksToPageText } from "../src/features/legal/page-text";

const MAIN = fileURLToPath(new URL("../../main/app/", import.meta.url).href);
const OUT = fileURLToPath(new URL("../src/features/legal/bundled.ts", import.meta.url).href);
/** The full page text the editors open with (app Admin and the website's Admin). */
const TEXT_OUT = [
  fileURLToPath(new URL("../src/features/legal/page-text-defaults.ts", import.meta.url).href),
  fileURLToPath(new URL("../../admin/lib/legal-page-text.ts", import.meta.url).href),
];
const CONTACT_EMAIL = /CONTACT_EMAIL\s*=\s*"([^"]+)"/.exec(readFileSync(fileURLToPath(new URL("../../main/lib/site-identity.ts", import.meta.url).href), "utf8"))?.[1] ?? "hello@epelawa.com";

/** JSX → plain HTML that parseLegalHtml understands. */
export function jsxToHtml(jsx: string): string {
  return jsx
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/<SitePageNote[^>]*\/>/g, "")
    .replace(/<\/?EditableLegal[^>]*>/g, "")
    .replace(/\{\s*[\w.]+\s*\?\s*"([^"]*)"\s*:\s*"([^"]*)"\s*\}/g, (_m, _yes, no: string) => no)
    .replace(/\{\s*"([^"]*)"\s*\}/g, "$1")
    .replace(/\{\s*'([^']*)'\s*\}/g, "$1")
    .replace(/\{`mailto:\$\{CONTACT_EMAIL\}`\}/g, `"mailto:${CONTACT_EMAIL}"`)
    .replace(/\{CONTACT_EMAIL\}/g, CONTACT_EMAIL)
    .replace(/<(Link|TextLink)\b/g, "<a")
    .replace(/<\/(Link|TextLink)>/g, "</a>");
}

function informationPage(page: string): { updated: string | null; blocks: LegalBlock[] } {
  const source = readFileSync(`${MAIN}${page}/page.tsx`, "utf8");
  const start = source.indexOf("<InformationPage");
  const end = source.indexOf("</InformationPage>");
  if (start < 0 || end < 0) throw new Error(`${page}: InformationPage not found`);
  const body = source.slice(source.indexOf(">", start) + 1, end);
  const updated = /<strong>Last updated:<\/strong>\s*([^<]+)</.exec(body)?.[1]?.trim() ?? null;
  const html = `<article class="info-content">${jsxToHtml(body.replace(/<p className="legal-date">[\s\S]*?<\/p>/, ""))}</article>`;
  return { updated, blocks: parseLegalHtml(html) };
}

function aboutPage(): { updated: string | null; blocks: LegalBlock[] } {
  const source = readFileSync(`${MAIN}about/page.tsx`, "utf8");
  const blocks: LegalBlock[] = [];
  const description = /description="(A web home for people[^"]+)"/.exec(source)?.[1];
  if (description) blocks.push({ kind: "p", parts: [{ text: description }] });
  const tail = source.slice(source.indexOf('aria-labelledby="mission-title"'));
  // Static headings and paragraphs only (dynamic/form sections are skipped).
  for (const match of jsxToHtml(tail).matchAll(/<(h2)[^>]*>([^{}]*?)<\/h2>|<p(?: className="[^"]*")?>([^{}]*?)<\/p>|title="([^"]+)"/g)) {
    const html = match[2] !== undefined ? `<h2>${match[2]}</h2>` : match[3] !== undefined ? `<p>${match[3]}</p>` : `<h2>${match[4]}</h2>`;
    blocks.push(...parseLegalHtml(`<article class="info-content">${html}</article>`));
    if (match[4]?.startsWith("One community")) {
      for (const item of source.matchAll(/\{ href: "([^"]+)", label: "([^"]+)", description: "([^"]+)" \}/g)) {
        blocks.push({ kind: "li", parts: [{ text: item[2]!, href: item[1]!, strong: true }, { text: ` — ${item[3]}` }] });
      }
    }
  }
  // Stop before the web-only correction form section.
  const cut = blocks.findIndex((block) => block.kind === "h2" && /^Correction requests/.test(block.parts[0]?.text ?? ""));
  return { updated: null, blocks: cut >= 0 ? blocks.slice(0, cut) : blocks };
}

/** The written page as editable text: date, summary box and every section, in order. */
function informationPageText(page: string): string {
  const source = readFileSync(`${MAIN}${page}/page.tsx`, "utf8");
  const start = source.indexOf("<InformationPage");
  const body = source.slice(source.indexOf(">", start) + 1, source.indexOf("</InformationPage>"));
  const updated = /<strong>Last updated:<\/strong>\s*([^<]+)</.exec(body)?.[1]?.trim() ?? null;
  const unwrapped = body.replace(/<p className="legal-date">[\s\S]*?<\/p>/, "").replace(/<aside className="legal-glance">/g, "").replace(/<\/aside>/g, "");
  return blocksToPageText(parseLegalHtml(`<article class="info-content">${jsxToHtml(unwrapped)}</article>`), updated);
}

export function buildPageTexts() {
  return { terms: informationPageText("terms"), privacy: informationPageText("privacy"), guidelines: informationPageText("guidelines") };
}

export function renderPageTexts(texts: ReturnType<typeof buildPageTexts>): string {
  return `/* Generated by frontend/apps/mobile/scripts/build-legal.ts from the website's legal pages. Do not edit by hand. */
/** The written legal pages as editable text: Admin editors open with this when no edit is saved. */
export const DEFAULT_PAGE_TEXT: Record<"terms" | "privacy" | "guidelines", string> = ${JSON.stringify(texts, null, 2)};
`;
}

export function buildLegalBundle() {
  return {
    terms: informationPage("terms"),
    privacy: informationPage("privacy"),
    guidelines: informationPage("guidelines"),
    about: aboutPage(),
  };
}

export function renderBundle(bundle: ReturnType<typeof buildLegalBundle>): string {
  return `/* Generated by scripts/build-legal.ts from the website's legal pages. Do not edit by hand. */
import type { LegalBlock } from "./html";

export const BUNDLED_LEGAL: Record<"terms" | "privacy" | "guidelines" | "about", { updated: string | null; blocks: LegalBlock[] }> = ${JSON.stringify(bundle)};
`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const bundle = buildLegalBundle();
  writeFileSync(OUT, renderBundle(bundle));
  const texts = renderPageTexts(buildPageTexts());
  for (const file of TEXT_OUT) writeFileSync(file, texts);
  console.log(Object.entries(bundle).map(([page, value]) => `${page}: ${value.blocks.length} blocks`).join("\n"));
}
