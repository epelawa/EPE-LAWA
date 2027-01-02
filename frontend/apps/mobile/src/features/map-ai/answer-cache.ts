import { answerLanguage, parseAssistantLanguage } from "../../../../main/lib/map-language";
/**
 * Map AI answers on this phone. Every answer is kept for a month, so a place
 * asked about before still answers — pins and all — when data is off. Only the
 * words of the question and its public answer are kept, on the phone only.
 */
import { readJson, writeJson } from "../../lib/storage";
import type { AssistantReply } from "./types";

const FILE = "map-answers.v1";
const KEEP = 60;
const KEEP_MS = 30 * 86_400_000;

type Saved = { k: string; q: string; text: string; reply: AssistantReply | null; at: number };

/** One key per question: lowercase, spaces folded, punctuation dropped. */
export function answerKey(question: string): string {
  return question.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim().slice(0, 180);
}

let memory: Saved[] | null = null;
let flushTimer: ReturnType<typeof setTimeout> | null = null;

function flush(): void {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    const entries = (memory ?? []).filter((entry) => Date.now() - entry.at < KEEP_MS).slice(0, KEEP);
    memory = entries;
    void writeJson(FILE, entries).catch(() => undefined);
  }, 600);
}

export function rememberAnswer(question: string, text: string, reply: AssistantReply | null): void {
  const language = parseAssistantLanguage(reply?.language);
  if (!language) return;
  const key = `${language}:${answerKey(question)}`;
  if (!answerKey(question) || !text) return;
  memory ??= [];
  const next: Saved = { k: key, q: question.slice(0, 240), text: text.slice(0, 8000), reply, at: Date.now() };
  memory = [next, ...(memory ?? []).filter((entry) => entry.k !== key)].slice(0, KEEP);
  flush();
}

export async function findCachedAnswer(question: string, preference?: string): Promise<{ text: string; reply: AssistantReply | null; at: number } | null> {
  const language = parseAssistantLanguage(preference) ?? answerLanguage([{ role: "user", text: question }]);
  const key = `${language}:${answerKey(question)}`;
  if (!answerKey(question)) return null;
  if (!memory) memory = (await readJson<Saved[] | null>(FILE, null).catch(() => null)) ?? [];
  const hit = (memory ?? []).find((entry) => entry.k === key && entry.reply?.language === language && Number.isFinite(entry.at) && entry.at <= Date.now() + 60_000 && Date.now() - entry.at < KEEP_MS);
  return hit ? { text: hit.text, reply: hit.reply, at: hit.at } : null;
}
