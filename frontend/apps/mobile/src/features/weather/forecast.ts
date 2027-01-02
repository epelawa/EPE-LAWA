/**
 * Full forecast for the Weather page — Open-Meteo forecast + air-quality
 * APIs (free, no key, no tracking), called straight from the phone so the
 * EPE LAWA server is never involved. Cached 30 minutes and kept offline.
 */
import { fetch as expoFetch } from "expo/fetch";
import { parseForecast, weatherCoordinates, type Forecast, type WeatherPlace } from "./core";
export type { Forecast, HourPoint, DayPoint, WeatherPlace } from "./core";

export { WEATHER_PLACES } from "./places";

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
