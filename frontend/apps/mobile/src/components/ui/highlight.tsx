/**
 * Search results: the words you searched for are shown in bold with a soft
 * highlight inside the text (case and accents as written). Plain text when
 * there is nothing to highlight.
 */
import type { ReactNode } from "react";
import { StyleSheet } from "react-native";
import { AppText } from "./text";
import { colors } from "../../theme";

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Splits `text` around every searched word (2+ letters). */
export function highlightParts(text: string, query: string | undefined): { text: string; hit: boolean }[] {
  const words = (query ?? "").trim().split(/\s+/).filter((w) => w.length >= 2).map(escape);
  if (!words.length || !text) return [{ text, hit: false }];
  // split() with one capture group puts the matches at the odd positions.
  return text
    .split(new RegExp(`(${words.join("|")})`, "i".concat("g")))
    .map((part, index) => ({ text: part, hit: index % 2 === 1 }))
    .filter((part) => part.text.length > 0);
}

/** Children for an AppText: the text with the matches highlighted. */
export function Highlight({ text, query }: { text: string; query?: string }): ReactNode {
  const parts = highlightParts(text, query);
  if (parts.length === 1 && !parts[0].hit) return text;
  return parts.map((part, index) => (part.hit ? <AppText key={index} style={styles.hit}>{part.text}</AppText> : part.text));
}

const styles = StyleSheet.create({
  hit: { fontWeight: "800", backgroundColor: colors.iceBlue, color: colors.navy },
});
