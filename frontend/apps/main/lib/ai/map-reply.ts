/**
 * Never show the visitor raw JSON. The model is asked for "answer text, then
 * <<<DATA>>>, then JSON", but free models sometimes skip the marker, fence the
 * JSON in ```json, or answer with JSON only. These pure helpers clean the
 * visible text and, when nothing readable is left, turn the structured data
 * into a short clarifying question. Safe for client and server.
 */

import { keySpots, knowledgeFor, visitorSummary } from "../epe-knowledge";
import { settlementsIn } from "../epe-gazetteer";

export const DATA_MARKER = "<<<DATA>>>";
export const CLARIFY_FOLLOW_UPS = ["From where?", "Best route?", "Estimated travel time?"] as const;

/** True when the text is (or starts as) a JSON object/array or a code fence. */
export function looksLikeJson(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("```")) return true;
  if (!(trimmed.startsWith("{") || trimmed.startsWith("["))) return false;
  return /"\s*:/.test(trimmed) || trimmed.length < 3;
}

/** Index where machine data starts in a reply (marker, fence or a JSON object), or -1. */
export function dataStart(text: string): number {
  const candidates = [text.indexOf(DATA_MARKER), text.indexOf("```")];
  const brace = text.search(/\{\s*"/);
  if (brace >= 0) candidates.push(brace);
  const bare = text.search(/(^|\n)\s*\{/);
  if (bare >= 0) candidates.push(bare);
  const found = candidates.filter((index) => index >= 0);
  return found.length ? Math.min(...found) : -1;
}

/** The readable part of a reply: no JSON, no fences, no marker, no markdown symbols. */
export function visibleAnswer(text: string): string {
  if (typeof text !== "string") return "";
  let out = text;
  const at = dataStart(out);
  if (at >= 0) out = out.slice(0, at);
  out = out.replace(/<{2,}[A-Z]*>{0,}/g, "").replace(/[*#`]+/g, "").replace(/\s+/g, " ").trim();
  if (looksLikeJson(out)) return "";
  // A lone "answer:" or "Here is the JSON" lead-in is not an answer.
  if (/^(here('s| is) (the )?(json|data)|json|data)\s*:?$/i.test(out)) return "";
  return out;
}

type ReplyRecord = { unsure?: unknown; places?: unknown; options?: unknown; off_topic?: unknown; answer?: unknown };

function firstPlaceName(record: ReplyRecord): string {
  if (!Array.isArray(record.places)) return "";
  for (const place of record.places) {
    const name = place && typeof place === "object" ? (place as Record<string, unknown>).name : null;
    if (typeof name === "string" && name.trim()) return name.replace(/\s+/g, " ").trim().slice(0, 60);
  }
  return "";
}

/**
 * Turn structured-only output into words. For {"unsure":true,"places":[{"name":"Epe"}]}
 * the visitor sees a question about what they mean, with quick replies.
 */
export function clarifyingReply(record: ReplyRecord): { answer: string; followUps: string[] } {
  if (record.off_topic === true) {
    return { answer: "I can only help with places, directions and getting around in Epe Division.", followUps: [] };
  }
  const place = firstPlaceName(record);
  // A place EPE LAWA knows gets a real answer, not a question back (T143: "Itamarun",
  // "Epe local government"): what and where it is, then the next steps as quick replies.
  const known = place ? knowledgeFor(place, 1)[0]?.place : undefined;
  if (known) {
    const spots = keySpots(known);
    if (spots.length) {
      return {
        answer: `${visitorSummary(known)} Main places: ${spots.join(", ")}. Tell me which one, or where you are starting from, and I'll give you the way.`,
        followUps: spots,
      };
    }
    return {
      answer: `${visitorSummary(known)} Turn on location or tell me where you are starting from, and I'll give you the way there step by step.`,
      followUps: ["Directions from here", "What's near it?", "Best route?"],
    };
  }
  // A settlement from the knowledge bank's Epe LGA directory: say what the directory says, never invent the spot.
  const listed = place ? settlementsIn(place, 1).find((match) => !match.spelling)?.settlement : undefined;
  if (listed?.district) {
    return {
      answer: `${listed.name} is listed as a community in the ${listed.district.replace(/ District$/, "")} traditional district of ${listed.lga} LGA, Lagos State. Its exact spot is not confirmed on the map yet, so tell me a nearby landmark or where you are starting from and I'll guide you as far as the known roads go.`,
      followUps: ["Nearest main road?", "Directions from here", "What's near it?"],
    };
  }
  if (place) {
    return {
      answer: `Are you looking for directions within ${place}, or are you travelling to ${place} from another location?`,
      followUps: [...CLARIFY_FOLLOW_UPS],
    };
  }
  return { answer: "Which place in Epe Division do you mean, and where are you starting from?", followUps: ["From where?", "Best route?"] };
}
