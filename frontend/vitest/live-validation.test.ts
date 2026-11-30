import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { emailHint, handleFormatHint, nameHint, nameProblem, passwordStrength } from "../apps/main/lib/live-validation";

const read = (p: string) => readFileSync(new URL(`../apps/${p}`, import.meta.url), "utf8");

describe("live signup validation", () => {
  it("accepts real names, including Yoruba diacritics, hyphens and apostrophes", () => {
    for (const name of ["Akanji Mus'ab Ayomide", "Ọlá Adébáyọ̀", "Mary-Jane Okafor", "Bisi"]) {
      expect(nameHint(name)?.tone).toBe("ok");
      expect(nameProblem(name)).toBeNull();
    }
  });
  it("rejects names that do not look real", () => {
    for (const name of ["a", "john123", "me@site.com", "xxxxxx", "!!!", "bcdfghjk", "aaaa bbbb"]) {
      expect(nameProblem(name)).not.toBeNull();
    }
  });
  it("checks handle format before any database lookup", () => {
    expect(handleFormatHint("ab")?.tone).toBe("error");
    expect(handleFormatHint("bad handle")?.tone).toBe("error");
    expect(handleFormatHint("good_handle1")).toBeNull();
  });
  it("suggests common email-domain fixes", () => {
    expect(emailHint("ade@gmial.com")?.message).toContain("gmail.com");
    expect(emailHint("ade@")?.tone).toBe("error");
    expect(emailHint("ade@epelawa.com")?.tone).toBe("ok");
  });
  it("scores passwords with a letter/number/special checklist and calls common ones easy to guess", () => {
    const weak = passwordStrength("password123");
    expect(weak.label).toMatch(/easy to guess/i);
    const missing = passwordStrength("lagoonmarket7");
    expect(missing.checks.find((c) => c.id === "symbol")?.ok).toBe(false);
    expect(missing.problem).toMatch(/special character/);
    const strong = passwordStrength("Lagoon-Market-77!");
    expect(strong.problem).toBeNull();
    expect(strong.score).toBeGreaterThanOrEqual(3);
  });
});

describe("auth regressions fixed in turn 29", () => {
  it("a successful reset/confirm redirects to a done screen instead of re-reading the spent link", () => {
    const actions = read("main/app/auth/actions.ts");
    expect(actions).toMatch(/\/auth\/done\?kind=/);
    expect(read("main/app/auth/reset/page.tsx")).toMatch(/already used/i);
  });
  it("Google sign-in refreshes the member activity stamp", () => {
    expect(read("main/app/auth/callback/route.ts")).toMatch(/ACTIVITY_COOKIE\.member/);
  });
  it("profile completion falls back to a server-only direct insert and never exports it as an action", () => {
    const actions = read("main/app/auth/actions.ts");
    expect(actions).toContain("createVerifiedProfileDirect(user.id, handle, displayName)");
    expect(actions).not.toMatch(/export async function createVerifiedProfileDirect/);
    expect(read("main/lib/member-profile-repair.ts")).toMatch(/^import "server-only";/);
  });
  it("staff activation changes report a status instead of crashing the page", () => {
    const staff = read("admin/app/(protected)/users/actions.ts");
    const body = staff.slice(staff.indexOf("export async function setStaffActive"));
    expect(body).not.toMatch(/throw new Error/);
    expect(read("admin/app/(protected)/users/page.tsx")).toContain("deactivated");
  });
});
