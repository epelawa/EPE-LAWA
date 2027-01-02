import { cacheableQuestion, plainText, questionKey, type AssistantLanguage } from "./map-aliases";
import { answerLanguage } from "./map-language";
import { LOCATION_QUESTION, needsLocation, type DestinationContext, type LocationContext } from "./map-location";

/**
 * Shared Map AI answer cache (owner brief, turn 95): when one visitor's question
 * is answered, the next person who asks the same type of question gets that
 * answer at once, with no AI call. Answers are kept for 30 days, then deleted
 * (see the 20270107090000 migration).
 *
 * Questions whose answer depends on where the visitor is ("nearest bus stop",
 * "how do I get to the market") are shared only between people in the same
 * area: the key carries the chosen area name, or GPS rounded to ~1 km. Nothing
 * that identifies a person is stored — only the question, the area and the answer.
 */

export const ANSWER_CACHE_DAYS = 30;
export const ANSWER_CACHE_MS = ANSWER_CACHE_DAYS * 24 * 3_600_000;

type Turn = { role: "user" | "assistant"; text: string };
export type AnswerCacheTarget = { key: string; question: string; language: AssistantLanguage };

const UNSAFE = /\d{5,}|@|https?:|www\.|\+\d/i;

/** The visitor's area for sharing answers: an area name, or GPS rounded to ~1 km (0.01°). */
export function areaKey(location: LocationContext | null): string | null {
  if (!location) return null;
  if (location.source === "manual") return plainText(location.label).slice(0, 40) || null;
  if (typeof location.latitude === "number" && typeof location.longitude === "number"
    && Number.isFinite(location.latitude) && Number.isFinite(location.longitude)) {
    return `gps ${location.latitude.toFixed(2)} ${location.longitude.toFixed(2)}`;
  }
  return null;
}

/**
 * Which cached answer a conversation can use (and store), or null when the
 * answer depends on earlier turns. Two shapes qualify:
 * - a first question ("How do I get from Epe to Ikorodu?");
 * - a first question, the "Which area are you currently in?" prompt, and the
 *   visitor's area ("Ilorin") — cached for that question in that area.
 */
export function answerCacheTarget(turns: readonly Turn[], location: LocationContext | null, destination: DestinationContext | null = null, preference?: AssistantLanguage | null): AnswerCacheTarget | null {
  const last = turns.at(-1);
  if (!last || last.role !== "user") return null;
  let question = last.text;
  let area = areaKey(location);
  if (turns.length === 1) {
    if (!cacheableQuestion(question)) return null;
    if (!needsLocation(question)) area = null; // the same answer for everyone
    else if (!area) return null; // the server asks where they are first
  } else if (turns.length === 3 && turns[0]!.role === "user" && turns[1]!.role === "assistant" && turns[1]!.text.includes(LOCATION_QUESTION)) {
    question = turns[0]!.text;
    if (!cacheableQuestion(question)) return null;
    if (!area) {
      const typed = plainText(last.text);
      if (!typed || typed.length > 40 || typed.split(" ").length > 5 || UNSAFE.test(last.text)) return null;
      area = typed;
    }
  } else {
    return null;
  }
  // A picked destination changes the answer ("how do I get there?"): shared only for that destination.
  const goal = destination ? plainText(destination.label).slice(0, 40) : "";
  if (destination && !goal) return null;
  // Keys stay within the database's 160 characters: question + " > " + 40 + " @ " + 45.
  const language = answerLanguage(turns, preference);
  const prefix = `v2:${language}:`; // Old unscoped-language cache entries never match.
  const suffix = `${goal ? ` > ${goal}` : ""}${area ? ` @ ${area.slice(0, 45)}` : ""}`;
  const base = questionKey(question).slice(0, 160 - prefix.length - suffix.length).trim();
  const key = `${prefix}${base}${suffix}`;
  if (base.length < 3) return null;
  return { key, language, question: question.replace(/\s+/g, " ").trim().slice(0, 160) };
}
