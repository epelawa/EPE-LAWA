/**
 * Current weather for Epe town from Open-Meteo (free, no key, no tracking).
 * Fetched straight from the phone; on any failure the Home card simply hides.
 */
import { fetch as expoFetch } from "expo/fetch";

/** Epe town centre. */
const EPE = { latitude: 6.5841, longitude: 3.9834 };
const URL_ = `https://api.open-meteo.com/v1/forecast?latitude=${EPE.latitude}&longitude=${EPE.longitude}&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,is_day,wind_speed_10m&daily=precipitation_probability_max,temperature_2m_max,temperature_2m_min&timezone=Africa%2FLagos&forecast_days=1`;

export type EpeWeather = {
  temperature: number;
  feelsLike: number;
  humidity: number;
  wind: number;
  code: number;
  isDay: boolean;
  rainChance: number | null;
  high: number | null;
  low: number | null;
};

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const first = (v: unknown): number | null => (Array.isArray(v) ? num(v[0]) : null);

export async function fetchEpeWeather(): Promise<EpeWeather> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await expoFetch(URL_, { signal: controller.signal, credentials: "omit" });
    if (!response.ok) throw new Error(`weather_${response.status}`);
    const data = (await response.json()) as { current?: Record<string, unknown>; daily?: Record<string, unknown> };
    const c = data.current ?? {};
    const temperature = num(c.temperature_2m);
    const code = num(c.weather_code);
    if (temperature === null || code === null) throw new Error("weather_shape");
    return {
      temperature,
      feelsLike: num(c.apparent_temperature) ?? temperature,
      humidity: num(c.relative_humidity_2m) ?? 0,
      wind: num(c.wind_speed_10m) ?? 0,
      code,
      isDay: c.is_day !== 0,
      rainChance: first(data.daily?.precipitation_probability_max),
      high: first(data.daily?.temperature_2m_max),
      low: first(data.daily?.temperature_2m_min),
    };
  } finally {
    clearTimeout(timer);
  }
}

/** WMO weather code → short label + Ionicons glyph. */
export function describeWeather(code: number, isDay: boolean): { label: string; icon: string } {
  if (code === 0) return { label: isDay ? "Clear and sunny" : "Clear night", icon: isDay ? "sunny" : "moon" };
  if (code <= 2) return { label: "Partly cloudy", icon: isDay ? "partly-sunny" : "cloudy-night" };
  if (code === 3) return { label: "Overcast", icon: "cloudy" };
  if (code === 45 || code === 48) return { label: "Foggy", icon: "cloudy" };
  if (code >= 51 && code <= 57) return { label: "Light drizzle", icon: "rainy" };
  if (code >= 61 && code <= 67) return { label: "Rain", icon: "rainy" };
  if (code >= 80 && code <= 82) return { label: "Rain showers", icon: "rainy" };
  if (code >= 95) return { label: "Thunderstorms", icon: "thunderstorm" };
  return { label: "Cloudy", icon: "cloud" };
}
