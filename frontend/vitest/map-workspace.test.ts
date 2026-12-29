import { describe, expect, it } from "vitest";
import { coordinatesShareUrl, destinationFirst, mapPlace, parseSavedMapPlaces, routeToDestination, sameMapPlace } from "../apps/main/lib/map-workspace";
const point = { name: "My chosen place", lat: 6.58123456, lng: 3.98123456 };
describe("direct map workspace", () => {
  it("accepts valid coordinates, cleans names and bounds precision", () => { expect(mapPlace(point)).toEqual({ name: point.name, lat: 6.581235, lng: 3.981235 }); expect(mapPlace({ ...point, name: "  My\nplace  " })?.name).toBe("My place"); });
  it.each([NaN, Infinity, -91, 91, "6.5", null])("rejects invalid latitude %s", (lat) => expect(mapPlace({ ...point, lat })).toBeNull());
  it.each([NaN, Infinity, -181, 181, "3.9", null])("rejects invalid longitude %s", (lng) => expect(mapPlace({ ...point, lng })).toBeNull());
  it("rejects invalid storage and oversized payloads", () => { for (const raw of [null, "bad", "{}", " ".repeat(17_000)]) expect(parseSavedMapPlaces(raw)).toEqual([]); });
  it("deduplicates stored points and caps at twenty without accepting unknown fields", () => {
    const raw = JSON.stringify([point, point, null, ...Array.from({ length: 40 }, (_, i) => ({ ...point, name: `Saved ${i}`, lat: 6 + i / 100, extra: "ignored" }))]);
    const saved = parseSavedMapPlaces(raw); expect(saved).toHaveLength(20); expect(saved[0]).not.toHaveProperty("extra");
  });
  it("routes to an explicit destination instead of the AI’s first suggestion", () => {
    const pins = [{ name: "First answer", lat: 6.5, lng: 3.9, verified: true }, { name: "Selected answer", lat: 6.6, lng: 3.8, verified: true }];
    expect(destinationFirst(pins, { label: "Selected answer", latitude: 6.6, longitude: 3.8 })[0]).toEqual(pins[1]); expect(pins[0].name).toBe("First answer");
    expect(destinationFirst(pins, { label: "Dropped pin", latitude: 6.7, longitude: 3.7 })[0].verified).toBe(false);
  });
  it("does not route to invalid coordinate goals", () => { const pins: never[] = []; expect(destinationFirst(pins, { label: "Bad", latitude: NaN, longitude: 3 })).toBe(pins); });
  it("shares only selected coordinates, not conversation, location or labels", () => {
    const url = new URL(coordinatesShareUrl(point)); expect(url.origin).toBe("https://www.google.com"); expect(url.searchParams.get("query")).toBe(`${point.lat},${point.lng}`); expect(url.toString()).not.toContain("My");
    expect(sameMapPlace(point, { lat: point.lat + 0.000001, lng: point.lng })).toBe(true);
  });
});

it("never reverses an explicit destination when GPS is absent", () => {
  const pins = [{ name: "Target", lat: 6.5, lng: 3.9, verified: false }, { name: "Known start", lat: 6.6, lng: 3.8, verified: true }];
  const goal = { label: "Target", latitude: 6.5, longitude: 3.9 };
  expect(routeToDestination(pins, null, goal)).toMatchObject({ from: { name: "Known start" }, to: { name: "Target" } });
  expect(routeToDestination(pins.slice(0, 1), null, goal)).toBeNull();
  expect(routeToDestination(pins, { lat: 6.7, lng: 3.7 }, goal)).toMatchObject({ from: { name: "Your location", lat: 6.7 }, to: { name: "Target" } });
});
