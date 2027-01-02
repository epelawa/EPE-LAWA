/** Language selection for answers, separate from geographical question matching.
 * No language/model call, translation, identity or location tracking is needed. */
import { detectLanguage, plainText, type AssistantLanguage } from "./map-aliases";
export function parseAssistantLanguage(value: unknown): AssistantLanguage | null {
  return value === "en" || value === "pcm" || value === "yo" ? value : null;
}
export function requestedAnswerLanguage(text: string): AssistantLanguage | null {
  const plain = plainText(text);
  // Only explicit reply-language requests; mentioning a Yoruba place, English
  // school or Pidgin title is not itself an instruction to switch language.
  const matches = [...plain.matchAll(/\b(?:answer|reply|respond|explain|speak|write)(?:\s+(?:to me|it|this|me|only)){0,2}\s+(?:in\s+)?(english|pidgin|yoruba)\b/g)];
  const name = matches.filter((match) => !/\b(?:not|never|don t|dont)\s*$/.test(plain.slice(0, match.index))).at(-1)?.[1];
  return name === "english" ? "en" : name === "pidgin" ? "pcm" : name === "yoruba" ? "yo" : null;
}
export function answerLanguage(turns: readonly { role: string; text: string }[], preference?: unknown): AssistantLanguage {
  const explicit = parseAssistantLanguage(preference);
  if (explicit) return explicit;
  const users = turns.filter((turn) => turn.role === "user").slice(-10);
  for (const turn of [...users].reverse()) {
    const requested = requestedAnswerLanguage(turn.text);
    if (requested) return requested;
  }
  const question = users.at(-1)?.text ?? "";
  const language = detectLanguage(question);
  if (language !== "en" || plainText(question).split(" ").length >= 4) return language;
  // A short typed start/place after the location prompt must not silently switch
  // a Pidgin/Yorùbá conversation to English.
  for (const turn of [...users].reverse()) {
    const previous = detectLanguage(turn.text);
    if (previous !== "en") return previous;
  }
  return "en";
}
