/**
 * Blocked words on this phone.
 *
 * Admins keep the list in chat_word_filters; the server applies it where it can
 * read the text (General Group, channels). This phone applies the same list
 * BEFORE a message is sealed and queued, so private chats, groups and Saved
 * Messages — which only the phones in them can read — are filtered too.
 *
 * Only the phrase strings are fetched (chat_blocked_words, signed-in members
 * only): nothing about who added a phrase, when, or any report or moderation
 * history. The list is kept sealed with the rest of this phone's chat data and
 * refreshed at most once a day, so the check also works with data off.
 */
import { fetchBlockedWords } from "./api";
import { readSealed, writeSealed } from "./crypto/vault";

const DOC = "blocked-words.v1";
const REFRESH_MS = 24 * 60 * 60 * 1000;

type Saved = { at: number; phrases: string[] };

let memory: Saved | null = null;
let fetching: Promise<string[]> | null = null;

function clean(phrases: unknown): string[] {
  return Array.isArray(phrases)
    ? [...new Set(phrases.filter((p): p is string => typeof p === "string" && p.trim().length >= 2))]
    : [];
}

/** The phrases to check against, from memory, then the sealed copy, then the server. */
export async function blockedWords(): Promise<string[]> {
  if (memory && Date.now() - memory.at < REFRESH_MS) return memory.phrases;
  if (!memory) memory = (await readSealed<Saved | null>(DOC, null).catch(() => null)) ?? null;
  if (memory && Date.now() - memory.at < REFRESH_MS) return memory.phrases;
  fetching ??= fetchBlockedWords()
    .then((phrases) => {
      memory = { at: Date.now(), phrases: clean(phrases) };
      void writeSealed(DOC, memory).catch(() => undefined);
      return memory.phrases;
    })
    .catch(() => memory?.phrases ?? [])
    .finally(() => { fetching = null; });
  return fetching;
}

/** The first blocked phrase in `body` (case doesn't matter), or null when it's clean. */
export async function findBlockedPhrase(body: string | undefined | null): Promise<string | null> {
  if (!body || body.length < 2) return null;
  const phrases = await blockedWords();
  if (!phrases.length) return null;
  const lower = body.toLowerCase();
  // Longest first, so a phrase inside another phrase still reports the full one.
  for (const phrase of [...phrases].sort((a, b) => b.length - a.length)) {
    if (lower.includes(phrase.toLowerCase())) return phrase;
  }
  return null;
}
