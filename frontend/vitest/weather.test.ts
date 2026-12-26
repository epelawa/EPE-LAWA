import { describe, expect, it } from "vitest";
import {
  EPE_TOWN, describeWeather, parseForecast, parseEpeWeather, modelTime, weatherFreshness,
  formatMeasurement, forecastQueryKey, usableLocationFix, weatherAdvice, dayLabel,
} from "../apps/mobile/src/features/weather/core";
import { tripWeatherLine } from "../apps/mobile/src/features/map-ai/map-tools";
import { isPersistableKey, sanitizeSnapshotQueries } from "../apps/mobile/src/lib/snapshot-core";

const NOW = Date.parse("2026-11-26T13:20:00Z"); // 14:20 WAT, regardless of device timezone
const fixture = () => ({
  current: { time: "2026-11-26T14:15", temperature_2m: 29, weather_code: 2, is_day: 1 },
  hourly: { time: ["2026-11-26T13:00", "2026-11-26T14:00", "2026-11-26T15:00", "2026-11-26T16:00"],
    temperature_2m: [30, 29, 28, 27], precipitation_probability: [90, 10, 70, 20], weather_code: [2, 2, 61, 2] },
  daily: { time: ["2026-11-26", "2026-11-27"], temperature_2m_max: [31, 32], temperature_2m_min: [24, 23], precipitation_probability_max: [70, 30] },
});

describe("weather response validation", () => {
  it("never invents zeros, clear skies, day flags or feels-like temperature for absent fields", () => {
    const out = parseForecast({ current: { temperature_2m: 29 } }, null, EPE_TOWN, NOW);
    expect(out.current).toEqual({ temperature: 29, feelsLike: null, humidity: null, wind: null, windDirection: null,
      gusts: null, pressure: null, visibilityKm: null, cloudCover: null, code: null, isDay: null, uv: null });
    expect(out.hours).toEqual([]); expect(out.days).toEqual([]); expect(out.air).toBeNull();
    expect(out.currentAt).toBeNull();
    expect(describeWeather(out.current.code, out.current.isDay).label).toBe("Conditions unavailable");
    expect(formatMeasurement(null, "%")).toBe("Unavailable");
    expect(formatMeasurement(0, "%")).toBe("0%");
  });
  it("rejects malformed payloads and invalid required temperature", () => {
    for (const body of [null, [], { current: null }, { current: { temperature_2m: "29" } }, { current: { temperature_2m: 999 } }]) {
      expect(() => parseForecast(body, null, EPE_TOWN, NOW)).toThrow("weather_shape");
    }
  });
  it("preserves genuine zeros but rejects impossible optional values", () => {
    const body = { current: { temperature_2m: 0, relative_humidity_2m: 0, wind_speed_10m: 0, is_day: 0,
      cloud_cover: 101, wind_gusts_10m: -3, surface_pressure: 0, weather_code: -1, visibility: 9000, uv_index: 0 } };
    expect(parseForecast(body, null, EPE_TOWN, NOW).current).toMatchObject({ temperature: 0, humidity: 0, wind: 0, isDay: false,
      cloudCover: null, gusts: null, pressure: null, code: null, visibilityKm: 9, uv: 0 });
  });
  it("aligns sparse arrays by index, drops old/duplicate/invalid times and never turns missing entries into zeros", () => {
    const body = fixture();
    body.hourly.time = ["2026-11-26T16:00", "not-a-time", "2026-11-26T14:00", "2026-11-26T16:00", "2026-11-27T14:00"];
    body.hourly.temperature_2m = [27];
    const out = parseForecast(body, null, EPE_TOWN, NOW);
    expect(out.hours.map((h) => h.time)).toEqual(["2026-11-26T14:00", "2026-11-26T16:00"]);
    expect(out.hours[0].temperature).toBeNull();
    expect(out.hours[1].temperature).toBe(27);
  });
  it("does not attach tomorrow's high/rain to today or accept inverted daily ranges", () => {
    const body = fixture();
    body.daily.time = ["2026-11-27", "bad"];
    body.daily.temperature_2m_max = [20]; body.daily.temperature_2m_min = [30];
    const out = parseEpeWeather(body, NOW);
    expect(out).toMatchObject({ high: null, low: null, rainChance: null, forecastDate: "2026-11-26" });
    expect(parseForecast(body, null, EPE_TOWN, NOW).days[0]).toMatchObject({ high: null, low: null });
  });
  it("only accepts dated, sufficiently recent air-quality data", () => {
    const air = { current: { time: "2026-11-26T14:00", us_aqi: 0, pm2_5: 0 } };
    expect(parseForecast(fixture(), air, EPE_TOWN, NOW).air).toMatchObject({ aqi: 0, pm25: 0 });
    expect(parseForecast(fixture(), { current: { us_aqi: 10 } }, EPE_TOWN, NOW).air).toBeNull();
    air.current.time = "2026-11-25T14:00";
    expect(parseForecast(fixture(), air, EPE_TOWN, NOW).air).toBeNull();
  });
});

describe("weather freshness, place and privacy", () => {
  it("uses explicit WAT timestamps, distinguishes model from download time, and ages without a new request", () => {
    expect(modelTime("2026-11-26T14:15")).toBe(Date.parse("2026-11-26T13:15:00Z"));
    expect(modelTime("2026-02-30T10:00")).toBeNull();
    expect(modelTime("2026-11-26T99:00")).toBeNull();
    expect(modelTime("2026-11-26")).toBeNull();
    const parsed = parseForecast(fixture(), null, EPE_TOWN, NOW);
    expect(weatherFreshness(parsed.currentAt, NOW, NOW)).toEqual({ old: false,
      label: "Model time 2026-11-26 14:15 WAT · Downloaded 2026-11-26 14:20 WAT" });
    expect(weatherFreshness(parsed.currentAt, NOW, NOW + 4 * 3600_000).old).toBe(true);
    expect(weatherFreshness(null, NOW, NOW).label).toContain("Model time unavailable");
    expect(weatherFreshness(NOW, NaN, NOW).label).toContain("Download time unavailable");
    expect(parseForecast({ current: { temperature_2m: 29, time: "2027-11-26T14:00" } }, null, EPE_TOWN, NOW).currentAt).toBeNull();
  });
  it("never labels tomorrow Today because it was the first returned row", () => {
    expect(dayLabel("2026-11-27", 0, NOW)).toBe("Tomorrow");
    expect(dayLabel("2026-11-26", 4, NOW)).toBe("Today");
  });
  it("keys full forecasts at the same precision as requested coordinates and keeps Home on the town point", () => {
    const a = forecastQueryKey({ ...EPE_TOWN, latitude: 6.581 });
    const b = forecastQueryKey({ ...EPE_TOWN, latitude: 6.584 });
    expect(a).not.toEqual(b);
    expect(forecastQueryKey(EPE_TOWN)).toEqual(["weather", "forecast-v2", "epe", "latitude=6.584&longitude=3.983"]);
    expect(() => forecastQueryKey({ ...EPE_TOWN, latitude: NaN })).toThrow("weather_location");
  });
  it("does not persist GPS-based forecasts, including legacy keys restored from disk", () => {
    const privateKey = forecastQueryKey({ ...EPE_TOWN, id: "me" });
    expect(isPersistableKey(privateKey)).toBe(false);
    expect(isPersistableKey(["weather", "forecast", "me", "6.58", "3.98"])).toBe(false);
    expect(isPersistableKey(forecastQueryKey(EPE_TOWN))).toBe(true);
    expect(isPersistableKey(["weather", "epe-v2"])).toBe(true);
    const queries = [{ queryKey: privateKey, state: { data: {}, status: "success" } }, { queryKey: forecastQueryKey(EPE_TOWN), state: { data: {}, status: "success" } }];
    expect(sanitizeSnapshotQueries(queries)).toHaveLength(1);
  });
  it("refuses stale, inaccurate, future-dated and malformed location fixes", () => {
    const fix = { timestamp: NOW, coords: { latitude: 6.58, longitude: 3.98, accuracy: 1000 } };
    expect(usableLocationFix(fix, NOW)).toBe(true);
    expect(usableLocationFix({ ...fix, timestamp: NOW - 16 * 60_000 }, NOW)).toBe(false);
    expect(usableLocationFix({ ...fix, timestamp: NOW + 120_000 }, NOW)).toBe(false);
    expect(usableLocationFix({ ...fix, coords: { ...fix.coords, accuracy: null } }, NOW)).toBe(false);
    expect(usableLocationFix({ ...fix, coords: { ...fix.coords, latitude: 91 } }, NOW)).toBe(false);
  });
});

describe("weather guidance is not a safety guarantee", () => {
  it("doesn't promise a good day from missing fields or an old forecast", () => {
    const out = parseForecast({ current: { temperature_2m: 29 } }, null, EPE_TOWN, NOW);
    expect(weatherAdvice(out, NOW).join()).toMatch(/saved or undated/);
    expect(weatherAdvice(parseForecast({ current: { temperature_2m: 29, time: "2026-11-26T14:00" } }, null, EPE_TOWN, NOW), NOW).join())
      .toMatch(/approximate/);
  });
  it("requires a contiguous three-hour window and states low rain probability rather than certainty of dry weather", () => {
    const out = parseForecast(fixture(), null, EPE_TOWN, NOW);
    expect(tripWeatherLine("Poka", out.hours, NOW)).toMatch(/Rain likely/);
    expect(tripWeatherLine("Poka", out.hours.map((h) => ({ ...h, rainChance: 5 })), NOW)).toMatch(/low rain chance \(5%\)/);
    expect(tripWeatherLine("Poka", out.hours.slice(1), NOW)).toBeNull();
    expect(tripWeatherLine("Poka", out.hours.map((h) => ({ ...h, rainChance: null })), NOW)).toBeNull();
    expect(tripWeatherLine("Poka", out.hours, NOW + 24 * 3600_000)).toBeNull();
  });
});
