import { expect, test } from "@playwright/test";

test("the latest map reply stays above the composer when its notice wraps", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 320, height: 740 });
  await page.addInitScript(() => {
    localStorage.setItem("epelawa_cookie_consent", "true");
    localStorage.setItem("epelawa-push-onboarding", "dismissed");
    // Synthetic speech engine whose start() throws, so the "could not start" notice appears deterministically.
    class FailingRecognition {
      lang = "";
      continuous = false;
      interimResults = false;
      onresult = null;
      onerror = null;
      onend = null;
      start() { throw new Error("synthetic: microphone unavailable"); }
      stop() {}
      abort() {}
    }
    Object.defineProperty(window, "SpeechRecognition", { configurable: true, value: FailingRecognition });
  });
  const reply = "Here is the route to your destination. Confirm the route before travelling.";
  // The assistant streams NDJSON events; one final "reply" event is enough for this layout check.
  await page.route("**/api/map/assistant", (route) =>
    route.fulfill({
      status: 200,
      headers: { "content-type": "application/x-ndjson" },
      body: `${JSON.stringify({ type: "reply", reply: { answer: reply, places: [] } })}\n`,
    }),
  );
  await page.goto("/map");
  // The live map loads its own code after the page; in dev that chunk compiles on first use.
  // Wait for it, so typing never races a rebuild.
  await expect(page.getByRole("button", { name: "Zoom in" })).toBeVisible({ timeout: 60_000 });
  // A question naming its own starting point ("from …") skips the "Which area are you in?" step.

  const input = page.getByRole("textbox", { name: "Ask about a road, market or landmark in Epe" });
  for (let turn = 1; turn <= 4; turn++) {
    await input.fill(`Directions from Ita Opo to the Epe fish market, please. Question ${turn}`);
    await input.press("Enter");
    await expect(page.getByText(reply, { exact: true })).toHaveCount(turn);
  }

  const notice = page.getByText("Voice input could not start. Please type your question instead.", { exact: true });
  await page.getByRole("button", { name: "Speak your question" }).click();
  await expect(notice).toBeVisible();
  const conversation = page.getByRole("list", { name: "Map assistant conversation" });
  const latest = conversation.getByRole("listitem").last();
  // The chat deliberately does not auto-scroll (46acd0d); scroll to the latest reply as a reader would.
  await latest.scrollIntoViewIfNeeded();
  await expect(latest).toBeInViewport({ ratio: 1 });
  await expect.poll(async () => {
    const [replyBox, noticeBox] = await Promise.all([latest.boundingBox(), notice.boundingBox()]);
    return replyBox && noticeBox ? noticeBox.y - replyBox.y - replyBox.height : -1;
  }).toBeGreaterThan(0);
});
