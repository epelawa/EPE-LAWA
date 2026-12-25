import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { checkPasswordBreach, newPasswordBreachProblem, BREACHED_PASSWORD_MESSAGE, PASSWORD_CHECK_UNAVAILABLE } from "../apps/main/lib/password-breach";
import { mapAuthProviderError } from "../apps/main/app/auth/auth-error";
const candidate = "Synthetic-test-choice-7!";
const digest = createHash("sha1").update(candidate).digest("hex").toUpperCase();
const suffix = digest.slice(5);
const other = (suffix[0] === "A" ? "B" : "A") + suffix.slice(1);
const request = vi.fn();
beforeEach(() => { vi.stubGlobal("fetch", request); request.mockReset(); });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
it("sends only a five-character prefix to the fixed HTTPS origin with padding, no credentials or cache", async () => {
  request.mockResolvedValue(new Response(`${other}:2\r\n${suffix}:1\r\n`));
  expect(await checkPasswordBreach(candidate)).toBe("listed");
  const [url, options] = request.mock.calls[0];
  expect(url).toBe(`https://api.pwnedpasswords.com/range/${digest.slice(0, 5)}`);
  expect(JSON.stringify([url, options])).not.toContain(candidate);
  expect(JSON.stringify([url, options])).not.toContain(digest);
  expect(JSON.stringify([url, options])).not.toContain(suffix);
  expect(options).toMatchObject({ cache: "no-store", credentials: "omit", redirect: "error", headers: { "Add-Padding": "true" } });
  expect(options.body).toBeUndefined();
});
it("does not count padding rows as breached and makes no safety guarantee for absence", async () => {
  request.mockResolvedValue(new Response(`${other}:2\n${suffix}:0`));
  expect(await checkPasswordBreach(candidate)).toBe("not-listed");
  request.mockResolvedValue(new Response(`${other}:2`));
  expect(await newPasswordBreachProblem(candidate)).toBeNull();
});
it.each(["", "<html>unavailable</html>", `${suffix}:0`, `${suffix}:oops`, `${suffix}:1\nTRUNCATED`, `${suffix.toLowerCase()}:1`])("refuses empty/padded-only/malformed ranges instead of a clean result: %s", async (body) => {
  request.mockResolvedValue(new Response(body));
  expect(await checkPasswordBreach(candidate)).toBe("unavailable");
});
it("refuses HTTP/rate limit/network/size failures without surfacing provider messages", async () => {
  for (const status of [429, 500]) {
    request.mockResolvedValue(new Response("upstream details", { status }));
    expect(await newPasswordBreachProblem(candidate)).toBe(PASSWORD_CHECK_UNAVAILABLE);
  }
  request.mockRejectedValue(new Error(`private failure ${candidate}`));
  expect(await newPasswordBreachProblem(candidate)).toBe(PASSWORD_CHECK_UNAVAILABLE);
  request.mockResolvedValue(new Response(`${other}:2`, { headers: { "content-length": "999999" } }));
  expect(await checkPasswordBreach(candidate)).toBe("unavailable");
  request.mockResolvedValue(new Response("A".repeat(256 * 1024 + 1)));
  expect(await checkPasswordBreach(candidate)).toBe("unavailable");
});
it("aborts at four seconds, including the body, and clears the deadline", async () => {
  vi.useFakeTimers();
  request.mockImplementation(async (_url, options) => new Promise((_resolve, reject) => options.signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true })));
  const pending = checkPasswordBreach(candidate);
  await vi.advanceTimersByTimeAsync(4000);
  expect(await pending).toBe("unavailable");
  expect(request.mock.calls[0][1].signal.aborted).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
  request.mockImplementation(async (_url, options) => new Response(new ReadableStream({ start(controller) { options.signal.addEventListener("abort", () => controller.error(new Error("body aborted")), { once: true }); } })));
  const body = checkPasswordBreach(candidate);
  await vi.advanceTimersByTimeAsync(4000);
  expect(await body).toBe("unavailable");
  expect(vi.getTimerCount()).toBe(0);
});
it("does not query on invalid length and does not persist results between attempts", async () => {
  expect(await checkPasswordBreach("short")).toBe("unavailable");
  expect(await checkPasswordBreach("x".repeat(129))).toBe("unavailable");
  expect(request).not.toHaveBeenCalled();
  request.mockResolvedValue(new Response(`${suffix}:1`));
  expect(await newPasswordBreachProblem(candidate)).toBe(BREACHED_PASSWORD_MESSAGE);
  request.mockResolvedValue(new Response(`${other}:1`));
  expect(await checkPasswordBreach(candidate)).toBe("not-listed");
  expect(request).toHaveBeenCalledTimes(2);
});
it("maps provider pwned and generic weak-password codes without account-breach claims or raw messages", () => {
  expect(mapAuthProviderError({ code: "weak_password", reasons: ["pwned"], message: "secret" }, "signup")).toBe(BREACHED_PASSWORD_MESSAGE);
  expect(mapAuthProviderError({ code: "weak_password", reasons: ["length"], message: "secret" }, "recovery")).toMatch(/stronger, unique/);
  expect(mapAuthProviderError({ code: "weak_password", reasons: { pwned: true } }, "recovery")).not.toContain("appears in");
});
