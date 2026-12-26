/** Weather response validation and presentation rules. No native/network dependencies. */
export type WeatherPlace = { id: string; name: string; latitude: number; longitude: number; area?: string };
export const EPE_TOWN: WeatherPlace = { id: "epe", name: "Epe town", latitude: 6.5841, longitude: 3.9834, area: "Epe LGA, Epe Division" };
export type CurrentWeather = {
  temperature: number;
  feelsLike: number | null; humidity: number | null; wind: number | null;
  windDirection: number | null; gusts: number | null; pressure: number | null;
  visibilityKm: number | null; cloudCover: number | null; code: number | null;
  isDay: boolean | null; uv: number | null;
};
export type HourPoint = { time: string; temperature: number | null; rainChance: number | null; code: number | null; isDay: boolean | null };
export type DayPoint = { date: string; high: number | null; low: number | null; rainChance: number | null; rainMm: number | null; code: number | null; sunrise: string | null; sunset: string | null; uvMax: number | null };
export type Forecast = {
  place: WeatherPlace; current: CurrentWeather; hours: HourPoint[]; days: DayPoint[];
  air: { aqi: number | null; pm25: number | null; currentAt: number | null } | null;
  /** Model conditions time, not a claim of a local weather-station observation. */
  currentAt: number | null;
  fetchedAt: number;
};
export type EpeWeather = Pick<CurrentWeather, "temperature" | "feelsLike" | "humidity" | "wind" | "code" | "isDay"> & {
  rainChance: number | null; high: number | null; low: number | null;
  currentAt: number | null; fetchedAt: number; forecastDate: string;
};
const record = (value: unknown): Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const array = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
export const measurement = (value: unknown, min = -Infinity, max = Infinity): number | null =>
  typeof value === "number" && Number.isFinite(value) && value >= min && value <= max ? value : null;
const temperature = (value: unknown) => measurement(value, -100, 65);
const percent = (value: unknown) => measurement(value, 0, 100);
const dayFlag = (value: unknown): boolean | null => value === 1 ? true : value === 0 ? false : null;
const WMO_CODES = new Set([0, 1, 2, 3, 45, 48, 51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 71, 73, 75, 77, 80, 81, 82, 85, 86, 95, 96, 99]);
const weatherCode = (value: unknown): number | null => typeof value === "number" && WMO_CODES.has(value) ? value : null;

/** Open-Meteo local ISO timestamps are explicitly Africa/Lagos, never the phone's zone. */
export function modelTime(value: unknown): number | null {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d)?$/.test(value)) return null;
  const stamp = Date.parse(`${value}+01:00`);
  if (!Number.isFinite(stamp)) return null;
  const roundtrip = new Date(stamp + 3600_000).toISOString().slice(0, value.length);
  return roundtrip === value ? stamp : null;
}
export function lagosDate(at: number): string { return new Date(at + 3600_000).toISOString().slice(0, 10); }
export function validCoordinates(place: Pick<WeatherPlace, "latitude" | "longitude">): boolean {
  return measurement(place.latitude, -90, 90) !== null && measurement(place.longitude, -180, 180) !== null;
}
export function weatherCoordinates(place: Pick<WeatherPlace, "latitude" | "longitude">): string {
  if (!validCoordinates(place)) throw new Error("weather_location");
  return `latitude=${place.latitude.toFixed(3)}&longitude=${place.longitude.toFixed(3)}`;
}
export function forecastQueryKey(place: WeatherPlace) { return ["weather", "forecast-v2", place.id, weatherCoordinates(place)] as const; }
/** Reject old/inaccurate last-known fixes; don't silently label them as current location. */
export function usableLocationFix(fix: { timestamp: number; coords: { latitude: number; longitude: number; accuracy: number | null } } | null, now = Date.now()): boolean {
  return !!fix && validCoordinates(fix.coords) && Number.isFinite(fix.timestamp)
    && fix.timestamp <= now + 60_000 && now - fix.timestamp <= 15 * 60_000
    && measurement(fix.coords.accuracy, 0, 10_000) !== null;
}

function currentWeather(data: Record<string, unknown>): CurrentWeather {
  const c = record(data.current);
  const temp = temperature(c.temperature_2m);
  if (temp === null) throw new Error("weather_shape");
  const visibility = measurement(c.visibility, 0, 1_000_000);
  return {
    temperature: temp, feelsLike: temperature(c.apparent_temperature), humidity: percent(c.relative_humidity_2m),
    wind: measurement(c.wind_speed_10m, 0, 500), windDirection: measurement(c.wind_direction_10m, 0, 360),
    gusts: measurement(c.wind_gusts_10m, 0, 500), pressure: measurement(c.surface_pressure, 300, 1200),
    visibilityKm: visibility === null ? null : visibility / 1000, cloudCover: percent(c.cloud_cover),
    code: weatherCode(c.weather_code), isDay: dayFlag(c.is_day), uv: measurement(c.uv_index, 0, 30),
  };
}
function currentTime(data: Record<string, unknown>, now: number): number | null {
  const at = modelTime(record(data.current).time);
  return at !== null && at <= now + 15 * 60_000 ? at : null;
}
function daily(data: Record<string, unknown>, now: number): DayPoint[] {
  const d = record(data.daily);
  const seen = new Set<string>();
  const today = lagosDate(now);
  const lastDay = lagosDate(now + 6 * 86400_000);
  return array(d.time).flatMap((date, i): DayPoint[] => {
    if (typeof date !== "string" || !/^\d{4}-\d\d-\d\d$/.test(date) || modelTime(`${date}T00:00`) === null || date < today || date > lastDay || seen.has(date)) return [];
    seen.add(date);
    let high = temperature(array(d.temperature_2m_max)[i]);
    let low = temperature(array(d.temperature_2m_min)[i]);
    if (high !== null && low !== null && high < low) { high = null; low = null; }
    const sunrise = array(d.sunrise)[i]; const sunset = array(d.sunset)[i];
    return [{ date, high, low, rainChance: percent(array(d.precipitation_probability_max)[i]),
      rainMm: measurement(array(d.precipitation_sum)[i], 0, 3000), code: weatherCode(array(d.weather_code)[i]),
      sunrise: typeof sunrise === "string" && sunrise.startsWith(date) && modelTime(sunrise) !== null ? sunrise : null,
      sunset: typeof sunset === "string" && sunset.startsWith(date) && modelTime(sunset) !== null ? sunset : null,
      uvMax: measurement(array(d.uv_index_max)[i], 0, 30),
    }];
  }).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 7);
}
export function parseEpeWeather(body: unknown, now = Date.now()): EpeWeather {
  const data = record(body); const c = currentWeather(data);
  const today = daily(data, now).find((day) => day.date === lagosDate(now));
  return { temperature: c.temperature, feelsLike: c.feelsLike, humidity: c.humidity, wind: c.wind, code: c.code, isDay: c.isDay,
    rainChance: today?.rainChance ?? null, high: today?.high ?? null, low: today?.low ?? null, currentAt: currentTime(data, now), fetchedAt: now, forecastDate: lagosDate(now) };
}
export function parseForecast(body: unknown, airBody: unknown, place: WeatherPlace, now = Date.now()): Forecast {
  if (!validCoordinates(place)) throw new Error("weather_location");
  const data = record(body); const h = record(data.hourly);
  const hourStart = Math.floor(now / 3600_000) * 3600_000;
  const seen = new Set<string>();
  const hours = array(h.time).flatMap((time, i): HourPoint[] => {
    const at = modelTime(time);
    if (typeof time !== "string" || at === null || at < hourStart || at >= hourStart + 24 * 3600_000 || seen.has(time)) return [];
    seen.add(time);
    return [{ time, temperature: temperature(array(h.temperature_2m)[i]), rainChance: percent(array(h.precipitation_probability)[i]), code: weatherCode(array(h.weather_code)[i]), isDay: dayFlag(array(h.is_day)[i]) }];
  }).sort((a, b) => a.time.localeCompare(b.time));
  const ac = record(record(airBody).current);
  const airAt = modelTime(ac.time);
  // Do not present old or undated air quality as a current reading.
  const air = airAt !== null && airAt <= now + 15 * 60_000 && now - airAt <= 3 * 3600_000
    ? { aqi: measurement(ac.us_aqi, 0, 1000), pm25: measurement(ac.pm2_5, 0, 5000), currentAt: airAt } : null;
  return { place, current: currentWeather(data), hours, days: daily(data, now), air, currentAt: currentTime(data, now), fetchedAt: now };
}

export function formatMeasurement(value: number | null | undefined, unit = "", digits = 0): string {
  return typeof value === "number" && Number.isFinite(value) ? `${value.toFixed(digits)}${unit}` : "Unavailable";
}
function timeLabel(at: number): string {
  return `${new Date(at + 3600_000).toISOString().slice(0, 16).replace("T", " ")} WAT`;
}
export function weatherFreshness(currentAt: number | null | undefined, fetchedAt: number, now = Date.now()): { old: boolean; label: string } {
  const valid = typeof currentAt === "number" && Number.isFinite(currentAt) && currentAt > 0 && currentAt <= now + 15 * 60_000;
  const downloaded = Number.isFinite(fetchedAt) && fetchedAt > 0 && fetchedAt <= now + 15 * 60_000;
  const old = !valid || !downloaded || now - currentAt > 3 * 3600_000 || now - fetchedAt > 3 * 3600_000;
  return { old, label: `${old ? "Saved / older forecast · " : ""}${valid ? `Model time ${timeLabel(currentAt)}` : "Model time unavailable"} · ${downloaded ? `Downloaded ${timeLabel(fetchedAt)}` : "Download time unavailable"}` };
}

/** WMO codes include snow/hail even if a visitor selects coordinates outside Epe. */
export function describeWeather(code: number | null, isDay: boolean | null): { label: string; icon: string } {
  if (code === 0) return { label: isDay === null ? "Clear" : isDay ? "Clear and sunny" : "Clear night", icon: isDay === false ? "moon" : "sunny" };
  if (code === 1 || code === 2) return { label: "Partly cloudy", icon: isDay === false ? "cloudy-night" : "partly-sunny" };
  if (code === 3) return { label: "Overcast", icon: "cloudy" };
  if (code === 45 || code === 48) return { label: "Foggy", icon: "cloudy" };
  if (code !== null && [51, 53, 55, 56, 57].includes(code)) return { label: "Drizzle", icon: "rainy" };
  if (code !== null && [61, 63, 65, 66, 67].includes(code)) return { label: "Rain", icon: "rainy" };
  if (code !== null && [80, 81, 82].includes(code)) return { label: "Rain showers", icon: "rainy" };
  if (code !== null && [71, 73, 75, 77, 85, 86].includes(code)) return { label: "Snow", icon: "snow" };
  if (code !== null && [95, 96, 99].includes(code)) return { label: "Thunderstorms", icon: "thunderstorm" };
  return { label: "Conditions unavailable", icon: "help-circle-outline" };
}

/** Plain-language advice for the day (umbrella, heat, UV, flooding, air). */
export function weatherAdvice(f: Forecast, now = Date.now()): string[] {
  if (weatherFreshness(f.currentAt, f.fetchedAt, now).old) return ["This is a saved or undated forecast. Refresh before using it for travel decisions."];
  const tips: string[] = [];
  const today = f.days.find((day) => day.date === lagosDate(now));
  const hourStart = Math.floor(now / 3600_000) * 3600_000;
  const nextRain = f.hours.find((hour) => {
    const at = modelTime(hour.time);
    return at !== null && at >= hourStart && (hour.rainChance ?? -1) >= 60;
  });
  if (nextRain) tips.push(`Rain likely from about ${hourLabel(nextRain.time)} — take an umbrella.`);
  else if ((today?.rainChance ?? 0) >= 40) tips.push("Some chance of rain today. A light umbrella is a good idea.");
  if ((today?.rainMm ?? 0) >= 20) tips.push("Heavy rain expected. Low-lying roads in Epe can flood — allow extra travel time.");
  if (f.current.feelsLike !== null && f.current.feelsLike >= 35) tips.push("It feels very hot. Drink water and rest in the shade.");
  if ((today?.uvMax ?? 0) >= 8) tips.push("UV is very high around midday. Cover up outdoors.");
  if (f.current.gusts !== null && f.current.gusts >= 45) tips.push("Strong gusts on the lagoon. Boat travel may be rough.");
  if (f.air?.currentAt != null && now - f.air.currentAt <= 3 * 3600_000 && (f.air.aqi ?? 0) > 100) tips.push("Air quality is poor for sensitive groups today.");
  if (!tips.length) tips.push("Forecast guidance is approximate. Check local conditions before travel.");
  return tips;
}

export function hourLabel(iso: string): string {
  const hour = Number(iso.slice(11, 13));
  if (!Number.isFinite(hour)) return iso;
  const suffix = hour >= 12 ? "pm" : "am";
  const twelve = hour % 12 === 0 ? 12 : hour % 12;
  return `${twelve}${suffix}`;
}

export function dayLabel(date: string, _index: number, now = Date.now()): string {
  if (date === lagosDate(now)) return "Today";
  if (date === lagosDate(now + 86400_000)) return "Tomorrow";
  const parsed = new Date(`${date}T12:00:00+01:00`);
  return Number.isNaN(parsed.getTime()) ? date : parsed.toLocaleDateString("en-GB", { timeZone: "Africa/Lagos", weekday: "short", day: "numeric" });
}

export function aqiLabel(aqi: number | null): string {
  if (aqi === null) return "—";
  if (aqi <= 50) return "Good";
  if (aqi <= 100) return "Moderate";
  if (aqi <= 150) return "Unhealthy for some";
  if (aqi <= 200) return "Unhealthy";
  return "Very unhealthy";
}

export function compass(degrees: number | null): string {
  if (degrees === null || !Number.isFinite(degrees)) return "";
  const points = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  return points[Math.round(((degrees % 360) + 360) % 360 / 45) % 8]!;
}
