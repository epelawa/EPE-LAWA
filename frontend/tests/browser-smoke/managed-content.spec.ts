import { expect, test } from "@playwright/test";

const fixtureURL = `http://localhost:${process.env.SMOKE_FIXTURE_PORT ?? "54321"}`;

async function managedMode(request: import("@playwright/test").APIRequestContext) {
  const response = await request.post(`${fixtureURL}/__smoke__/mode`, { data: { mode: "managed" } });
  expect(response.ok()).toBeTruthy();
}

test("managed public routes render only eligible synthetic content", async ({ page, request }) => {
  await managedMode(request);
  for (const [route, title] of [
    ["/updates", "Synthetic managed update"],
    ["/updates/managed-spring-update", "Synthetic managed update"],
    ["/announcements", "Synthetic managed announcement"],
    ["/tours", "Synthetic managed tour"],
  ] as const) {
    const response = await page.goto(route);
    expect(response?.status(), route).toBe(200);
    await expect(page.getByText(title, { exact: true }).first()).toBeVisible();
    for (const hidden of ["Synthetic draft must stay hidden", "Synthetic scheduled must stay hidden", "Synthetic expired must stay hidden", "Synthetic Android only must stay hidden on web", "Synthetic members must stay hidden from guests"]) {
      await expect(page.getByText(hidden, { exact: true })).toHaveCount(0);
    }
  }
});

test("managed video loads only after the reader chooses it", async ({ page, request }) => {
  await managedMode(request);
  await page.goto("/updates/managed-spring-update");
  const load = page.getByRole("button", { name: "Load video" });
  await expect(load).toBeVisible();
  await expect(page.locator("iframe")).toHaveCount(0);
  await load.click();
  const frame = page.locator('iframe[title="Synthetic managed update"]');
  await expect(frame).toHaveAttribute("src", "https://www.youtube.com/embed/smokeVideo123");
});

test("homepage features and update search use the same managed content", async ({ page, request }) => {
  await managedMode(request);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Featured from EPE LAWA" })).toBeVisible();
  await expect(page.getByText("Synthetic managed update", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Synthetic managed announcement", { exact: true }).first()).toBeVisible();

  const response = await request.get("/api/search?q=Synthetic&type=updates");
  expect(response.status()).toBe(200);
  const body = await response.json();
  const updates = body.groups?.find((group: { key: string }) => group.key === "updates")?.items ?? [];
  expect(updates.map((item: { title: string }) => item.title)).toEqual(["Synthetic managed update"]);
  expect(updates[0].href).toBe("/updates/managed-spring-update");
});

test("managed tours start, advance, skip and replay through the dialog", async ({ page, request }) => {
  await managedMode(request);
  await page.goto("/tours");
  await page.getByRole("button", { name: "Start guided tour" }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("Step 1 of 3", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Next" }).click();
  await expect(dialog.getByText("Step 2 of 3", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Skip tour" }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.getByRole("button", { name: "Replay guided tour" }).first()).toBeVisible();
});
