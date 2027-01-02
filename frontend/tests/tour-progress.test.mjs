import assert from "node:assert/strict";
import { test } from "node:test";

const { TOURS, TOUR_VERSION, managedTourSteps } = await import("../apps/mobile/src/features/tour/steps.ts");
const { canResumeTour, clampTourIndex, normalizeTourProgress } = await import("../apps/mobile/src/features/tour/progress.ts");

test("tour progress accepts only complete saved records", () => {
  const updatedAt = "2027-01-02T00:00:00.000Z";
  const normalized = normalizeTourProgress({
    app: { version: TOUR_VERSION.app, index: 4, status: "in_progress", updatedAt },
    other: { version: 1, index: 0, status: "completed", updatedAt },
  });
  assert.deepEqual(normalized, { app: { version: TOUR_VERSION.app, index: 4, status: "in_progress", updatedAt } });
  for (const value of [null, [], "bad", { app: null }, { app: { version: 1, index: -1, status: "completed", updatedAt } }, { app: { version: 1, index: 0, status: "unknown", updatedAt } }]) {
    assert.deepEqual(normalizeTourProgress(value), {});
  }
});

test("only the current in-progress tour resumes automatically", () => {
  const current = { app: { version: TOUR_VERSION.app, index: 2, status: "in_progress", updatedAt: "2027-01-02T00:00:00.000Z" } };
  assert.equal(canResumeTour(current, "app"), true);
  assert.equal(canResumeTour({ app: { ...current.app, status: "completed" } }, "app"), false);
  assert.equal(canResumeTour({ app: { ...current.app, status: "skipped" } }, "app"), false);
  assert.equal(canResumeTour({ app: { ...current.app, version: TOUR_VERSION.app - 1 } }, "app"), false);
  assert.equal(canResumeTour({}, "app"), false);
});

test("tour indexes stay within the actual steps", () => {
  assert.equal(clampTourIndex("app", -10), 0);
  assert.equal(clampTourIndex("app", Number.NaN), 0);
  assert.equal(clampTourIndex("app", TOURS.app.length + 10), TOURS.app.length - 1);
  assert.equal(clampTourIndex("app", 3.8), 3);
});

test("managed tours reuse the coach step model without inventing targets", () => {
  const steps = managedTourSteps({
    id: "11111111-1111-4111-8111-111111111111",
    title: "Find your way",
    subtitle: "A short tour",
    revision: 2,
    body: [
      { type: "heading", text: "Choose a destination" },
      { type: "paragraph", text: "Tap Directions when you are ready." },
      { type: "paragraph", text: "" },
    ],
  });
  assert.equal(steps.length, 2);
  assert.deepEqual(steps[0], { targets: [], text: { title: "Choose a destination", body: "Choose a destination" } });
  assert.deepEqual(steps[1], { targets: [], text: { title: "Find your way", body: "Tap Directions when you are ready." } });
  assert.ok(steps.every((step) => step.targets.length === 0 && step.text));
  assert.deepEqual(managedTourSteps({ id: "empty", title: "Empty tour", revision: 1, body: [] }), [
    { targets: [], text: { title: "Empty tour", body: "Read this guided tour." } },
  ]);
});
