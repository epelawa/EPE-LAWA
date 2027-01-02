import { beforeEach, expect, test, vi } from "vitest";

const io = vi.hoisted(() => ({ read: vi.fn(), write: vi.fn() }));
vi.mock("../apps/mobile/src/lib/storage", () => ({
  readJson: (...args: unknown[]) => io.read(...args),
  writeJson: (...args: unknown[]) => io.write(...args),
}));

import { TOURS, TOUR_VERSION } from "../apps/mobile/src/features/tour/steps";
import { useTour } from "../apps/mobile/src/features/tour/store";

beforeEach(() => {
  vi.clearAllMocks();
  io.read.mockResolvedValue(null);
  io.write.mockResolvedValue(undefined);
  useTour.setState({ loaded: false, seen: {}, progress: {}, active: null });
});

test("an interrupted app tour resumes at its saved step and can be replayed", async () => {
  io.read.mockImplementation((key: string) => Promise.resolve(key === "tours"
    ? { app: TOUR_VERSION.app }
    : { app: { version: TOUR_VERSION.app, index: 2, status: "in_progress", updatedAt: "2027-01-02T00:00:00.000Z" } }));
  await useTour.getState().load();
  expect(useTour.getState().start("app")).toBe(true);
  expect(useTour.getState().active?.index).toBe(2);
  useTour.getState().next();
  expect(useTour.getState().active?.index).toBe(3);
  expect(useTour.getState().progress.app?.status).toBe("in_progress");
  useTour.getState().skip();
  expect(useTour.getState().active).toBeNull();
  expect(useTour.getState().progress.app?.status).toBe("skipped");
  expect(useTour.getState().replay("app")).toBe(true);
  expect(useTour.getState().active?.index).toBe(0);
});

test("finishing the last app step records completion", () => {
  useTour.getState().start("app", { force: true });
  useTour.setState({ active: { tour: "app", index: TOURS.app.length - 1, dir: 1 } });
  useTour.getState().next();
  expect(useTour.getState().active).toBeNull();
  expect(useTour.getState().progress.app).toMatchObject({ status: "completed", index: TOURS.app.length - 1 });
});

test("managed tours reuse the coach and report started, completed and skipped states", () => {
  const states: string[] = [];
  const input = {
    id: "11111111-1111-4111-8111-111111111111",
    title: "Managed tour",
    revision: 1,
    body: [{ type: "paragraph" as const, text: "First step" }, { type: "paragraph" as const, text: "Second step" }],
  };
  expect(useTour.getState().startManaged(input, (state) => states.push(state))).toBe(true);
  expect(states).toEqual(["started"]);
  useTour.getState().next();
  expect(useTour.getState().active?.index).toBe(1);
  useTour.getState().skip();
  expect(states).toEqual(["started", "skipped"]);

  expect(useTour.getState().startManaged(input, (state) => states.push(state))).toBe(true);
  useTour.setState({ active: { ...useTour.getState().active!, index: 1 } });
  useTour.getState().next();
  expect(states).toEqual(["started", "skipped", "started", "completed"]);
});
