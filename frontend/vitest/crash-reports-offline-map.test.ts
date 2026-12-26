import { describe, expect, it } from "vitest";
import { parseReports, scrub } from "../apps/main/lib/error-reports";
import { findSavedAnswers, type Conversation } from "../apps/mobile/src/features/map-ai/history-core";

describe("crash reports are cleaned before they are stored", () => {
  it("removes emails, phone numbers, tokens, ids and query strings", () => {
    const out = scrub("Failed for ada@example.com +234 803 123 4567 at https://epelawa.com/news?id=7 token=abc123 eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N 0b5c0d1e-2f3a-4b5c-8d9e-0f1a2b3c4d5e");
    expect(out).not.toMatch(/ada@example\.com|803 123|id=7|abc123|eyJhbGci|0b5c0d1e/);
    expect(out).toContain("[email]");
    expect(out).toContain("https://epelawa.com/news");
  });
  it("keeps at most ten well-formed reports and skips the rest", () => {
    const one = { platform: "android", version: "1.0.0", place: "app", message: "TypeError: x is undefined", stack: "at y", screen: "/news" };
    expect(parseReports({ reports: Array.from({ length: 15 }, () => one) })).toHaveLength(10);
    expect(parseReports({ reports: [{ ...one, platform: "windows" }, { ...one, message: "" }, null, "x"] })).toHaveLength(0);
    expect(parseReports(null)).toEqual([]);
    expect(parseReports({ reports: [{ ...one, message: "m".repeat(900) }] })[0].message).toHaveLength(400);
  });
});

describe("Map AI offline: saved answers that match", () => {
  const list: Conversation[] = [{ id: "c1", title: "", updatedAt: 2, messages: [
    { role: "user", text: "Where is the nearest hospital in Epe?" },
    { role: "assistant", text: "General Hospital Epe.", reply: null },
    { role: "user", text: "Best place to buy fish" },
    { role: "assistant", text: "The fish market.", reply: null },
    { role: "user", text: "A question with no answer saved" },
  ] }];
  it("finds the closest earlier questions", () => {
    expect(findSavedAnswers(list, "hospital near Epe market").map((s) => s.question)).toEqual(["Where is the nearest hospital in Epe?"]);
    expect(findSavedAnswers(list, "fish market today").map((s) => s.question)).toEqual(["Best place to buy fish"]);
  });
  it("returns nothing for unrelated or empty questions and never an unanswered one", () => {
    expect(findSavedAnswers(list, "football results")).toEqual([]);
    expect(findSavedAnswers(list, "the and of")).toEqual([]);
    expect(findSavedAnswers(list, "question saved")).toEqual([]);
  });
});

describe("error report scrubbing (quoted secrets)", () => {
  it("hides quoted credential values but keeps ordinary error text", () => {
    expect(scrub('{"password":"hunter2","user":"x"}')).toBe('{"password":"[secret]","user":"x"}');
    expect(scrub("{'token': 'abc'}")).toBe("{'token': \"[secret]\"}");
    expect(scrub('{"api_key":12345678}')).toBe('{"api_key":"[secret]"}');
    expect(scrub("TypeError: cannot read 'key' of undefined")).toBe("TypeError: cannot read 'key' of undefined");
    expect(scrub('{"code":"PGRST116"}')).toBe('{"code":"PGRST116"}');
  });
  it("tells the sender which reports to send again, by position", () => {
    const reports = parseReports({ reports: [null, { platform: "web", message: "Error: a" }, { platform: "android", message: "Error: b" }] });
    expect(reports.map((r) => r.index)).toEqual([1, 2]);
  });
});

describe("diagnostic delivery metadata", () => {
  it("preserves occurrence time and a per-event UUID without treating it as account data", () => {
    const at = Date.parse("2026-11-26T12:30:00Z");
    const eventId = "ab000000-0000-4000-8000-000000000001";
    expect(parseReports({ reports: [{ platform: "android", message: "fixture", at, eventId }] })[0])
      .toMatchObject({ occurredAt: "2026-11-26T12:30:00.000Z", eventId });
  });
  it("does not pass unvalidated dates, identifiers or arbitrary metadata to the database", () => {
    for (const at of [NaN, Infinity, -1, 8.65e15, "2026-01-01", {}]) {
      expect(parseReports({ reports: [{ platform: "web", message: "fixture", at, eventId: "private@example.com" }] })[0])
        .toMatchObject({ occurredAt: null, eventId: null });
    }
  });
});
