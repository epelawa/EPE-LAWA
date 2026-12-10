/**
 * Types mirroring the website's map assistant contract
 * (frontend/apps/main/lib/ai/map-assistant.ts). Keep in sync with the server —
 * the mobile app only ever renders what the server actually sent; it never
 * invents places, fares or times.
 */

export type AssistantTurn = { role: "user" | "assistant"; text: string };

export type AssistantPlace = {
  name: string;
  query: string;
  latitude?: number;
  longitude?: number;
  pinSource?: "verified" | "openstreetmap" | "dataset";
};

export type AssistantOption = { mode: string; cost: string; time: string; note: string };

export type AssistantReply = {
  answer: string;
  options: AssistantOption[];
  places: AssistantPlace[];
  offTopic: boolean;
  grounded: boolean;
  unsure: boolean;
  park: string;
  followUps: string[];
  verified: { fares: string | null; hours: string | null };
  nearestKnown: AssistantPlace | null;
  language: string;
  fallback: boolean;
  /** Replayed instantly from the website's recent-answer cache. */
  cached?: boolean;
  needsLocation?: boolean;
};

export type AssistantEvent =
  | { type: "status"; text: string }
  | { type: "delta"; text: string }
  | { type: "reset" }
  | { type: "reply"; reply: AssistantReply }
  | { type: "error"; error: string };

export type AssistantLanguage = "english" | "yoruba" | "pidgin";
