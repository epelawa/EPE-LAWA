import { EPE_TOWN, type WeatherPlace } from "./core";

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
