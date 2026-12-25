/** Current model conditions for Epe town, requested directly; no device GPS is used. */
import { fetch as expoFetch } from "expo/fetch";
import { EPE_TOWN, parseEpeWeather, weatherCoordinates, type EpeWeather } from "./core";
export { describeWeather } from "./core";
export type { EpeWeather } from "./core";

const URL_ = `https://api.open-meteo.com/v1/forecast?${weatherCoordinates(EPE_TOWN)}&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,is_day,wind_speed_10m&daily=precipitation_probability_max,temperature_2m_max,temperature_2m_min&timezone=Africa%2FLagos&temperature_unit=celsius&wind_speed_unit=kmh&precipitation_unit=mm&timeformat=iso8601&forecast_days=1`;

export async function fetchEpeWeather(): Promise<EpeWeather> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await expoFetch(URL_, { signal: controller.signal, credentials: "omit" });
    if (!response.ok) throw new Error(`weather_${response.status}`);
    return parseEpeWeather(await response.json());
  } finally {
    clearTimeout(timer);
  }
}
