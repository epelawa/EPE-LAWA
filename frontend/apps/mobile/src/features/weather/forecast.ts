/**
 * Full forecast for the Weather page — Open-Meteo forecast + air-quality
 * APIs (free, no key, no tracking), called straight from the phone so the
 * EPE LAWA server is never involved. Cached 30 minutes and kept offline.
 */
import { fetch as expoFetch } from "expo/fetch";
import { EPE_TOWN, parseForecast, weatherCoordinates, type Forecast, type WeatherPlace } from "./core";
export type { Forecast, HourPoint, DayPoint, WeatherPlace } from "./core";

/** `area`: which council the town is in, shown under the town list. */

const EREDO = "Eredo LCDA, Epe LGA";
const EPE = "Epe LGA, Epe Division";
const IBEJU = "Ibeju-Lekki LGA, Epe Division";

/**
 * Towns across Epe Division (plus "my location", added at runtime), north to south.
 * Positions from OpenStreetMap and Wikipedia; Eredo LCDA towns from the LCDA's own list.
 */
export const WEATHER_PLACES: WeatherPlace[] = [
  EPE_TOWN,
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
  const coordinates = weatherCoordinates(place);
  const forecastUrl =
    `https://api.open-meteo.com/v1/forecast?${coordinates}` +
    "&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,is_day,wind_speed_10m,wind_direction_10m,wind_gusts_10m,surface_pressure,cloud_cover,visibility,uv_index" +
    "&hourly=temperature_2m,precipitation_probability,weather_code,is_day" +
    "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,sunrise,sunset,uv_index_max" +
    "&timezone=Africa%2FLagos&temperature_unit=celsius&wind_speed_unit=kmh&precipitation_unit=mm&timeformat=iso8601&forecast_days=7&forecast_hours=24";
  const airUrl = `https://air-quality-api.open-meteo.com/v1/air-quality?${coordinates}&current=us_aqi,pm2_5&timezone=Africa%2FLagos`;
  const [data, air] = await Promise.all([getJson(forecastUrl), getJson(airUrl).catch(() => null)]);
  return parseForecast(data, air, place);
}

// Keep consumers on the existing module path while pure formatting is testable without native fetch.
export { weatherAdvice, hourLabel, dayLabel, aqiLabel, compass } from "./core";
