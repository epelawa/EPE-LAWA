import { describe, expect, it } from "vitest";
import { cacheableQuestion, closestQuestion, detectLanguage, matchAliases, plainText, questionKey, searchText } from "../apps/main/lib/map-aliases";
import { AnswerStreamSplitter, DATA_MARKER, SseLineReader, deltaText } from "../apps/main/lib/ai/answer-stream";

describe("map aliases", () => {
  it("strips Yoruba tone marks and subdots", () => {
    expect(plainText("Ọjà Ẹ̀pẹ́!")).toBe("oja epe");
  });

  it("maps local spellings and slang to the canonical place", () => {
    expect(matchAliases("how far to ejirin abeg")).toEqual([{ said: "ejirin", means: "Ejinrin" }]);
    expect(matchAliases("Oluwo market opens when?")[0]).toEqual({ said: "oluwo market", means: "Oluwo Market, Epe" });
    expect(matchAliases("from itokin to the jetty").map((match) => match.means)).toEqual(["Itoikin", "Epe Marina (jetty)"]);
    expect(matchAliases("random words only")).toEqual([]);
  });

  it("translates Yoruba and Pidgin words for search", () => {
    expect(searchText("Nibo ni oja Oluwo wa?")).toContain("market");
    expect(searchText("Nibo ni oja Oluwo wa?")).toContain("oluwo market epe");
    expect(searchText("How I fit reach Poka?")).toContain("how do i get to poka");
  });

  it("detects the visitor's language", () => {
    expect(detectLanguage("Báwo ni mo ṣe lè dé Ọjà Oluwo?")).toBe("yo");
    expect(detectLanguage("Abeg how I fit reach Epe garage?")).toBe("pcm");
    expect(detectLanguage("How do I get to Epe Marina?")).toBe("en");
  });

  it("gives the same key to the same question asked differently", () => {
    expect(questionKey("How do I get to Oluwo market, please?")).toBe(questionKey("how do i get to oluwo market"));
  });

  it("caches only plain route questions, never personal details", () => {
    expect(cacheableQuestion("How do I get to Oluwo market from Poka?")).toBe(true);
    expect(cacheableQuestion("Call me on 08031234567 about Poka")).toBe(false);
    expect(cacheableQuestion("email me at a@b.com")).toBe(false);
    expect(cacheableQuestion("hi")).toBe(false);
  });

  it("finds the closest saved question for offline answers and refuses weak matches", () => {
    const saved = [{ question: "How do I get to Oluwo market from Poka?" }, { question: "When does Epe fish market open?" }];
    expect(closestQuestion("how do i get to oluwo market from poka", saved)).toBe(saved[0]);
    expect(closestQuestion("best hotel in Ibeju-Lekki", saved)).toBeNull();
  });
});

describe("answer stream", () => {
  it("streams the answer text and holds back a partial marker", () => {
    const splitter = new AnswerStreamSplitter();
    const pieces = ["  Take a bike", " from Poka. <<<DA", "TA>>>", '{"places":[]}'].map((chunk) => splitter.push(chunk));
    expect(pieces.join("")).toBe("Take a bike from Poka. ");
    expect(splitter.streamed).toBe(true);
    expect(splitter.finish()).toEqual({ answer: "Take a bike from Poka.", data: '{"places":[]}', jsonOnly: false });
  });

  it("never streams a reply that starts as raw JSON", () => {
    const splitter = new AnswerStreamSplitter();
    expect(splitter.push('{"answer":"hi"')).toBe("");
    expect(splitter.push("}")).toBe("");
    expect(splitter.streamed).toBe(false);
    expect(splitter.finish()).toEqual({ answer: "", data: '{"answer":"hi"}', jsonOnly: true });
  });

  it("keeps text without a marker as the whole answer", () => {
    const splitter = new AnswerStreamSplitter();
    splitter.push("Just text");
    expect(splitter.finish()).toEqual({ answer: "Just text", data: "", jsonOnly: false });
    expect(DATA_MARKER).toBe("<<<DATA>>>");
  });

  it("reads server-sent events split across chunks", () => {
    const reader = new SseLineReader();
    expect(reader.push('data: {"a":1}\n\ndata: {"b"')).toEqual(['{"a":1}']);
    expect(reader.push(":2}\n")).toEqual(['{"b":2}']);
    expect(reader.push("data: [DONE]")).toEqual([]);
    expect(reader.flush()).toEqual(["[DONE]"]);
  });

  it("extracts text deltas, the done signal and provider errors", () => {
    expect(deltaText('{"choices":[{"delta":{"content":"Hi"}}]}')).toEqual({ text: "Hi", done: false });
    expect(deltaText("[DONE]")).toEqual({ text: "", done: true });
    expect(deltaText('{"error":{"message":"rate limited"}}')).toEqual({ text: "", done: true, error: "rate limited" });
    expect(deltaText("not json")).toEqual({ text: "", done: false });
  });
});
