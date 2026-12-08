/**
 * Full forecast for the Weather page — Open-Meteo forecast + air-quality
 * APIs (free, no key, no tracking), called straight from the phone so the
 * EPE LAWA server is never involved. Cached 30 minutes and kept offline.
 */
import { fetch as expoFetch } from "expo/fetch";

/** `area`: which council the town is in, shown under the town list. */
export type WeatherPlace = { id: string; name: string; latitude: number; longitude: number; area?: string };

const EREDO = "Eredo LCDA, Epe LGA";
const EPE = "Epe LGA, Epe Division";
const IBEJU = "Ibeju-Lekki LGA, Epe Division";

/**
 * Towns across Epe Division (plus "my location", added at runtime), north to south.
 * Positions from OpenStreetMap and Wikipedia; Eredo LCDA towns from the LCDA's own list.
 */
export const WEATHER_PLACES: WeatherPlace[] = [
  { id: "epe", name: "Epe town", latitude: 6.5841, longitude: 3.9834, area: EPE },
  { id: "iraye", name: "Iraye", latitude: 6.6005, longitude: 3.9945, area: EREDO },
  { id: "odomola", name: "Odomola", latitude: 6.6071, longitude: 3.9855, area: EREDO },
  { id: "poka", name: "Poka", latitude: 6.6214, longitude: 3.9835, area: EREDO },
  { id: "noforija", name: "Noforija", latitude: 6.6292, longitude: 3.9836, area: EREDO },
  { id: "eredo", name: "Eredo", latitude: 6.6424, longitude: 3.9898, area: EREDO },
  { id: "odoragunsin", name: "Odoragunsin", latitude: 6.6579, longitude: 3.9903, area: EREDO },
  { id: "ejinrin", name: "Ejinrin", latitude: 6.6143, longitude: 3.8904, area: EPE },
  { id: "itoikin", name: "Itoikin", latitude: 6.6522, longitude: 3.8336, area: EPE },
  { id: "orugbo", name: "Orugbo", latitude: 6.6263, longitude: 3.773, area: EPE },
  { id: "agbowa", name: "Agbowa", latitude: 6.6433, longitude: 3.7123, area: EPE },
  { id: "ibeju-lekki", name: "Ibeju-Lekki", latitude: 6.4333, longitude: 3.9333, area: IBEJU },
  { id: "lakowe", name: "Lakowe", latitude: 6.4673, longitude: 3.7318, area: IBEJU },
  { id: "awoyaya", name: "Awoyaya", latitude: 6.4697, longitude: 3.7046, area: IBEJU },
  { id: "eleko", name: "Eleko", latitude: 6.4752, longitude: 3.8457, area: IBEJU },
  { id: "ibeju", name: "Ibeju", latitude: 6.4849, longitude: 3.8883, area: IBEJU },
  { id: "orimedu", name: "Orimedu", latitude: 6.4378, longitude: 3.9027, area: IBEJU },
  { id: "akodo", name: "Akodo", latitude: 6.4355, longitude: 3.9303, area: IBEJU },
  { id: "siriwon", name: "Siriwon", latitude: 6.4231, longitude: 4.1181, area: IBEJU },
  { id: "lekki", name: "Lekki", latitude: 6.4698, longitude: 3.5852, area: "Eti-Osa LGA, outside Epe Division" },
  { id: "ikorodu", name: "Ikorodu", latitude: 6.6194, longitude: 3.5105, area: "Ikorodu LGA, outside Epe Division" },
];

export type HourPoint = { time: string; temperature: number; rainChance: number; code: number; isDay: boolean };
export type DayPoint = { date: string; high: number; low: number; rainChance: number; rainMm: number; code: number; sunrise: string | null; sunset: string | null; uvMax: number | null };
export type Forecast = {
  place: WeatherPlace;
  current: { temperature: number; feelsLike: number; humidity: number; wind: number; windDirection: number; gusts: number; pressure: number; visibilityKm: number | null; cloudCover: number; code: number; isDay: boolean; uv: number | null };
  hours: HourPoint[];
  days: DayPoint[];
  air: { aqi: number | null; pm25: number | null } | null;
  fetchedAt: number;
};

const n = (v: unknown, fallback = 0): number => (typeof v === "number" && Number.isFinite(v) ? v : fallback);
const nn = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

async function getJson(url: string): Promise<Record<string, unknown>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await expoFetch(url, { signal: controller.signal, credentials: "omit" });
    if (!response.ok) throw new Error(`weather_${response.status}`);
    return (await response.json()) as Record<string, unknown>;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchForecast(place: WeatherPlace): Promise<Forecast> {
  const lat = place.latitude.toFixed(3);
  const lon = place.longitude.toFixed(3);
  const forecastUrl =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    "&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,is_day,wind_speed_10m,wind_direction_10m,wind_gusts_10m,surface_pressure,cloud_cover,visibility,uv_index" +
    "&hourly=temperature_2m,precipitation_probability,weather_code,is_day" +
    "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,sunrise,sunset,uv_index_max" +
    "&timezone=Africa%2FLagos&forecast_days=7&forecast_hours=24";
  const airUrl = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lon}&current=us_aqi,pm2_5&timezone=Africa%2FLagos`;
  const [data, air] = await Promise.all([getJson(forecastUrl), getJson(airUrl).catch(() => null)]);
  const c = (data.current ?? {}) as Record<string, unknown>;
  const h = (data.hourly ?? {}) as Record<string, unknown>;
  const d = (data.daily ?? {}) as Record<string, unknown>;
  if (nn(c.temperature_2m) === null) throw new Error("weather_shape");
  const hourTimes = arr(h.time);
  const dayTimes = arr(d.time);
  const visibility = nn(c.visibility);
  const airCurrent = (air?.current ?? null) as Record<string, unknown> | null;
  return {
    place,
    current: {
      temperature: n(c.temperature_2m),
      feelsLike: n(c.apparent_temperature, n(c.temperature_2m)),
      humidity: n(c.relative_humidity_2m),
      wind: n(c.wind_speed_10m),
      windDirection: n(c.wind_direction_10m),
      gusts: n(c.wind_gusts_10m),
      pressure: n(c.surface_pressure),
      visibilityKm: visibility === null ? null : visibility / 1000,
      cloudCover: n(c.cloud_cover),
      code: n(c.weather_code),
      isDay: c.is_day !== 0,
      uv: nn(c.uv_index),
    },
    hours: hourTimes.map((time, i) => ({
      time: String(time),
      temperature: n(arr(h.temperature_2m)[i]),
      rainChance: n(arr(h.precipitation_probability)[i]),
      code: n(arr(h.weather_code)[i]),
      isDay: arr(h.is_day)[i] !== 0,
    })),
    days: dayTimes.map((date, i) => ({
      date: String(date),
      high: n(arr(d.temperature_2m_max)[i]),
      low: n(arr(d.temperature_2m_min)[i]),
      rainChance: n(arr(d.precipitation_probability_max)[i]),
      rainMm: n(arr(d.precipitation_sum)[i]),
      code: n(arr(d.weather_code)[i]),
      sunrise: typeof arr(d.sunrise)[i] === "string" ? String(arr(d.sunrise)[i]) : null,
      sunset: typeof arr(d.sunset)[i] === "string" ? String(arr(d.sunset)[i]) : null,
      uvMax: nn(arr(d.uv_index_max)[i]),
    })),
    air: airCurrent ? { aqi: nn(airCurrent.us_aqi), pm25: nn(airCurrent.pm2_5) } : null,
    fetchedAt: Date.now(),
  };
}

/** Plain-language advice for the day (umbrella, heat, UV, flooding, air). */
export function weatherAdvice(f: Forecast): string[] {
  const tips: string[] = [];
  const today = f.days[0];
  const nextRain = f.hours.find((hour) => hour.rainChance >= 60);
  if (nextRain) tips.push(`Rain likely from about ${hourLabel(nextRain.time)} — take an umbrella.`);
  else if ((today?.rainChance ?? 0) >= 40) tips.push("Some chance of rain today. A light umbrella is a good idea.");
  if ((today?.rainMm ?? 0) >= 20) tips.push("Heavy rain expected. Low-lying roads in Epe can flood — allow extra travel time.");
  if (f.current.feelsLike >= 35) tips.push("It feels very hot. Drink water and rest in the shade.");
  if ((today?.uvMax ?? 0) >= 8) tips.push("UV is very high around midday. Cover up outdoors.");
  if (f.current.gusts >= 45) tips.push("Strong gusts on the lagoon. Boat travel may be rough.");
  if ((f.air?.aqi ?? 0) > 100) tips.push("Air quality is poor for sensitive groups today.");
  if (!tips.length) tips.push("A good day to be out and about in Epe.");
  return tips;
}

export function hourLabel(iso: string): string {
  const hour = Number(iso.slice(11, 13));
  if (!Number.isFinite(hour)) return iso;
  const suffix = hour >= 12 ? "pm" : "am";
  const twelve = hour % 12 === 0 ? 12 : hour % 12;
  return `${twelve}${suffix}`;
}

export function dayLabel(date: string, index: number): string {
  if (index === 0) return "Today";
  if (index === 1) return "Tomorrow";
  const parsed = new Date(`${date}T12:00:00+01:00`);
  return Number.isNaN(parsed.getTime()) ? date : parsed.toLocaleDateString("en-GB", { weekday: "short", day: "numeric" });
}

export function aqiLabel(aqi: number | null): string {
  if (aqi === null) return "—";
  if (aqi <= 50) return "Good";
  if (aqi <= 100) return "Moderate";
  if (aqi <= 150) return "Unhealthy for some";
  if (aqi <= 200) return "Unhealthy";
  return "Very unhealthy";
}

export function compass(degrees: number): string {
  const points = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  return points[Math.round(((degrees % 360) + 360) % 360 / 45) % 8]!;
}
