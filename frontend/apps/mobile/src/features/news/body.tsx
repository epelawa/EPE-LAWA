import { Fragment, type ReactNode } from "react";
import { nodeText } from "./plain-text";
import { Linking, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { colors, spacing, typeScale as type } from "../../theme";
import { savedImageUrl } from "../data/images";
import { dataSaverOn } from "../data/saver";

type JsonRecord = Record<string, unknown>;

/** Optional public media base for body images keyed by path (R2 bucket). */
const MEDIA_BASE = process.env.EXPO_PUBLIC_R2_PUBLIC_BASE_URL;

function record(value: unknown): JsonRecord | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as JsonRecord)
    : null;
}

function text(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

/** Same rules as the website: https-only absolute links, site-relative links allowed. */
function safeHref(value: unknown): string | null {
  const href = text(value)?.trim();
  if (!href || href.startsWith("//")) return null;
  if (href.startsWith("/")) return href;
  try {
    const url = new URL(href);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

function mediaUrl(value: string | null): string | null {
  if (!value) return null;
  const key = value.trim();
  if (!key) return null;
  if (/^https:\/\//i.test(key)) return key;
  if (key.startsWith("/") || key.includes("\\") || key.split("/").some((s) => !s || s === "." || s === "..")) {
    return null;
  }
  if (!MEDIA_BASE || !/^https:\/\//i.test(MEDIA_BASE)) return null;
  return `${MEDIA_BASE.replace(/\/+$/, "")}/${key.split("/").map(encodeURIComponent).join("/")}`;
}

const INLINE_STYLES = StyleSheet.create({
  bold: { fontWeight: "700" },
  italic: { fontStyle: "italic" },
  strike: { textDecorationLine: "line-through" },
  code: { fontFamily: "monospace", color: colors.heading },
  link: { color: colors.heading, textDecorationLine: "underline" },
});

function renderInline(value: unknown, key: string): ReactNode {
  const node = record(value);
  if (!node) return null;
  if (text(node.type) === "text") {
    let content: ReactNode = text(node.text) ?? "";
    const marks = Array.isArray(node.marks) ? node.marks : [];
    for (const [index, markValue] of marks.entries()) {
      const mark = record(markValue);
      const markType = text(mark?.type);
      if (markType === "bold") content = <Text key={`b${index}`} style={INLINE_STYLES.bold}>{content}</Text>;
      else if (markType === "italic") content = <Text key={`i${index}`} style={INLINE_STYLES.italic}>{content}</Text>;
      else if (markType === "strike") content = <Text key={`s${index}`} style={INLINE_STYLES.strike}>{content}</Text>;
      else if (markType === "code") content = <Text key={`c${index}`} style={INLINE_STYLES.code}>{content}</Text>;
      else if (markType === "link") {
        const href = safeHref(record(mark?.attrs)?.href);
        if (href) {
          content = (
            <Text
              key={`a${index}`}
              style={INLINE_STYLES.link}
              onPress={() => {
                void Linking.openURL(href).catch(() => {});
              }}
            >
              {content}
            </Text>
          );
        }
      }
    }
    return <Fragment key={key}>{content}</Fragment>;
  }
  if (text(node.type) === "hardBreak") return <Text key={key}>{"\n"}</Text>;
  return null;
}

const BASE_STYLES = {
  paragraph: { ...type.body, color: colors.ink, marginBottom: spacing.md },
  heading: { ...type.headline, color: colors.heading, marginTop: spacing.lg, marginBottom: spacing.sm },
  quote: {
    borderLeftWidth: 3,
    borderLeftColor: colors.mist,
    paddingLeft: spacing.md,
    marginBottom: spacing.md,
  },
  quoteText: { ...type.body, fontStyle: "italic", color: colors.ink },
  listItem: { ...type.body, color: colors.ink, marginBottom: spacing.xs, paddingLeft: spacing.md },
  rule: { height: 1, backgroundColor: colors.hairline, marginVertical: spacing.lg },
  image: { width: "100%", aspectRatio: 16 / 9, borderRadius: 10, marginBottom: spacing.sm, backgroundColor: colors.mist },
  caption: { ...type.caption, color: colors.inkMuted, marginBottom: spacing.lg },
} as const;

type BodyStyles = ReturnType<typeof scaledStyles>;
const styleCache = new Map<number, BodyStyles>();

/** Reader text size (Account → Reading / the Aa button): scales type, never layout. */
function scaledStyles(scale: number) {
  const grow = <T extends { fontSize: number; lineHeight: number }>(t: T) => ({ ...t, fontSize: Math.round(t.fontSize * scale), lineHeight: Math.round(t.lineHeight * scale) });
  return StyleSheet.create({
    ...BASE_STYLES,
    paragraph: grow(BASE_STYLES.paragraph),
    heading: grow(BASE_STYLES.heading),
    quoteText: grow(BASE_STYLES.quoteText),
    listItem: grow(BASE_STYLES.listItem),
  });
}

function stylesFor(scale: number): BodyStyles {
  const key = Math.round(scale * 100) / 100;
  let cached = styleCache.get(key);
  if (!cached) {
    cached = scaledStyles(key);
    styleCache.set(key, cached);
  }
  return cached;
}

/** Long-press a paragraph to share it as a quote. */
function quoteHandler(node: unknown, onQuote?: (text: string) => void): (() => void) | undefined {
  if (!onQuote) return undefined;
  const value = nodeText(node).replace(/\s+/g, " ").trim();
  if (value.length < 12) return undefined;
  return () => onQuote(value);
}

function renderBlock(value: unknown, key: string, st: BodyStyles, onQuote?: (text: string) => void): ReactNode {
  const node = record(value);
  if (!node) return null;
  const type = text(node.type);
  const children = Array.isArray(node.content) ? node.content : [];

  switch (type) {
    case "paragraph":
      return (
        <Text key={key} style={st.paragraph} onLongPress={quoteHandler(node, onQuote)}>
          {children.map((child, i) => renderInline(child, `${key}-${i}`))}
        </Text>
      );
    case "heading":
      return (
        <Text key={key} style={st.heading} onLongPress={quoteHandler(node, onQuote)}>
          {children.map((child, i) => renderInline(child, `${key}-${i}`))}
        </Text>
      );
    case "blockquote":
      return (
        <View key={key} style={st.quote}>
          {children.map((child, i) => renderBlock(child, `${key}-${i}`, st, onQuote))}
        </View>
      );
    case "bulletList":
    case "orderedList":
      return (
        <View key={key}>
          {children.map((child, i) => {
            const item = record(child);
            const itemChildren = Array.isArray(item?.content) ? item.content : [];
            return (
              <Text key={`${key}-${i}`} style={st.listItem} onLongPress={quoteHandler(item, onQuote)}>
                {type === "bulletList" ? "•  " : `${i + 1}.  `}
                {itemChildren.map((c, j) => renderInline(c, `${key}-${i}-${j}`))}
              </Text>
            );
          })}
        </View>
      );
    case "image": {
      const attrs = record(node.attrs);
      const full = mediaUrl(text(attrs?.src) ?? text(attrs?.key));
      const src = full ? savedImageUrl(full, 720, dataSaverOn()) ?? full : null;
      if (!src) return null;
      return (
        <Image
          key={key}
          source={{ uri: src }}
          style={st.image}
          accessibilityLabel={text(attrs?.alt) ?? undefined}
          recyclingKey={src}
        />
      );
    }
    case "horizontalRule":
      return <View key={key} style={st.rule} />;
    default:
      // Unknown structural nodes are unwrapped; unknown attributes and raw HTML are never rendered.
      return (
        <Fragment key={key}>
          {children.map((child, i) => renderInline(child, `${key}-${i}`))}
        </Fragment>
      );
  }
}

function plainParagraphs(body: string, st: BodyStyles, onQuote?: (text: string) => void): ReactNode[] {
  return body
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((paragraph, index) => (
      <Text key={`p-${index}`} style={st.paragraph} onLongPress={onQuote && paragraph.length >= 12 ? () => onQuote(paragraph.replace(/\s+/g, " ")) : undefined}>
        {paragraph}
      </Text>
    ));
}

/**
 * Renders the editorial JSON body (Tiptap/ProseMirror shape) with the same
 * whitelist the website uses, or plain paragraphs for legacy string bodies.
 * Raw HTML is never rendered.
 */
export function ArticleBody({ body, scale = 1, onQuote }: { body: unknown; scale?: number; onQuote?: (text: string) => void }) {
  const st = stylesFor(scale);
  if (typeof body === "string") return <>{plainParagraphs(body, st, onQuote)}</>;
  const doc = record(body);
  if (!doc || text(doc.type) !== "doc" || !Array.isArray(doc.content)) return null;
  return <>{doc.content.map((node, i) => renderBlock(node, `root-${i}`, st, onQuote))}</>;
}
