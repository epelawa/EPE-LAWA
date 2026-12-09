import { DEFAULT_PAGE_TEXT } from "./legal-page-text";

/**
 * Legal pages are edited as a whole: the saved text *is* the public page (it replaces
 * the written page on the website and in the app), never a note shown above it.
 * Same rule as the website (components/editable-legal.tsx) and the app
 * (src/features/legal/page-text.ts).
 */
export type LegalKey = keyof typeof DEFAULT_PAGE_TEXT;

export function isLegalKey(value: string): value is LegalKey {
  return Object.prototype.hasOwnProperty.call(DEFAULT_PAGE_TEXT, value);
}

export function isFullPageText(text: string): boolean {
  const body = text.trim();
  return body.length >= 200 && /^##\s/m.test(body);
}

const same = (a: string, b: string) => a.replace(/\r\n?/g, "\n").trim() === b.replace(/\r\n?/g, "\n").trim();

/**
 * What to store for an edit: "" when it matches the written page (so the page keeps
 * following site updates), the text when it is a full page, or an error for a fragment.
 */
export function legalBodyToSave(page: LegalKey, body: string, reset: boolean): { body: string } | { error: "not_full_page" } {
  if (reset || !body.trim() || same(body, DEFAULT_PAGE_TEXT[page])) return { body: "" };
  return isFullPageText(body) ? { body: body.replace(/\r\n?/g, "\n").trim() } : { error: "not_full_page" };
}

/** The editor opens with the page exactly as the public sees it. */
export function legalEditorText(page: LegalKey, saved: string | null | undefined): string {
  return saved && isFullPageText(saved) ? saved : DEFAULT_PAGE_TEXT[page];
}

export { DEFAULT_PAGE_TEXT };
