/**
 * Weather — a full forecast for Epe Division: now, the next 24 hours, 7 days,
 * sunrise/sunset, UV, wind, air quality and plain-language advice
 * (umbrella, heat, flooding, lagoon gusts). Pick a town or use your location.
 * Data comes straight from Open-Meteo (free, no key), cached 30 minutes and
 * available offline — the EPE LAWA server is never touched.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshControl, StyleSheet, View } from "react-native";
import { ScrollView } from "../src/components/ui/scroll";
import { useQuery } from "@tanstack/react-query";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import * as Location from "expo-location";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, radius, spacing } from "../src/theme";
import { AppText } from "../src/components/ui/text";
import { Chip } from "../src/components/ui/chip";
import { DetailHeader, DETAIL_BAR_HEIGHT } from "../src/components/ui/detail-header";
import { EmptyState, Skeleton } from "../src/components/ui/state-views";
import { describeWeather } from "../src/features/weather/queries";
import { aqiLabel, compass, dayLabel, fetchForecast, hourLabel, weatherAdvice, WEATHER_PLACES, type Forecast, type WeatherPlace } from "../src/features/weather/forecast";
import { formatMeasurement as value, lagosDate, usableLocationFix, forecastQueryKey, weatherFreshness } from "../src/features/weather/core";
import { useWeatherClock } from "../src/features/weather/use-weather-clock";
import { withTimeout } from "../src/lib/with-timeout";
import { haptic } from "../src/lib/haptics";

type Icon = keyof typeof Ionicons.glyphMap;

export default function WeatherScreen() {
  const insets = useSafeAreaInsets();
  const [place, setPlace] = useState<WeatherPlace>(WEATHER_PLACES[0]!);
  const [locating, setLocating] = useState(false);
  const [note, setNote] = useState("");
  const locationAttempt = useRef(0);
  const locationBusy = useRef(false);
  useEffect(() => () => { locationAttempt.current += 1; locationBusy.current = false; }, []);

  const forecast = useQuery({
    queryKey: forecastQueryKey(place),
    queryFn: () => fetchForecast(place),
    staleTime: 30 * 60_000,
    gcTime: 24 * 60 * 60_000,
    retry: 1,
  });

  const useMyLocation = useCallback(async () => {
    if (locationBusy.current) return;
    const attempt = ++locationAttempt.current;
    locationBusy.current = true;
    setLocating(true);
    setNote("");
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (attempt !== locationAttempt.current) return;
      if (status !== "granted") {
        setNote("Location is off for EPE LAWA. Pick a town instead.");
        return;
      }
      const fix = await withTimeout<Location.LocationObject | null>(
        Location.getCurrentPositionAsync({ accuracy: Location.LocationAccuracy.Low }), 8000, null,
      );
      if (attempt !== locationAttempt.current) return;
      const position = usableLocationFix(fix) ? fix : await withTimeout<Location.LocationObject | null>(
        Location.getLastKnownPositionAsync({ maxAge: 15 * 60_000, requiredAccuracy: 10_000 }), 2500, null,
      );
      if (attempt !== locationAttempt.current) return;
      if (!position || !usableLocationFix(position)) {
        setNote("We couldn’t get a recent approximate location. Pick a town instead.");
        return;
      }
      haptic.select();
      // Rounded to ~1 km. Never store this query in the offline disk snapshot.
      setPlace({ id: "me", name: "Approximate location", latitude: Math.round(position.coords.latitude * 100) / 100, longitude: Math.round(position.coords.longitude * 100) / 100 });
    } catch {
      if (attempt === locationAttempt.current) setNote("Location services are unavailable. Pick a town instead.");
    } finally {
      if (attempt === locationAttempt.current) {
        locationBusy.current = false;
        setLocating(false);
      }
    }
  }, []);

  const data = forecast.data;

  return (
    <View style={styles.screen}>
      <DetailHeader title="Weather" />
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + DETAIL_BAR_HEIGHT, paddingBottom: insets.bottom + spacing.xxl }}
        refreshControl={<RefreshControl refreshing={forecast.isRefetching} onRefresh={() => void forecast.refetch()} tintColor={colors.royalSteel} />}
      >
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.places}>
          <Chip label={locating ? "Locating…" : "My location"} icon="locate" selected={place.id === "me"} onPress={() => void useMyLocation()} />
          {WEATHER_PLACES.map((p) => (
            <Chip key={p.id} label={p.name} selected={place.id === p.id} onPress={() => {
                locationAttempt.current += 1;
                locationBusy.current = false;
                setLocating(false);
                setNote("");
                haptic.select();
                setPlace(p);
              }} />
          ))}
        </ScrollView>
        <AppText variant="caption" tone="muted" style={styles.note}>
          Model estimates, not a local station reading. My location sends an approximate point directly to Open-Meteo for this forecast; Home always shows Epe town.
        </AppText>
        {note ? (
          <AppText variant="caption" tone="muted" style={styles.note}>
            {note}
          </AppText>
        ) : place.area ? (
          <View style={styles.placeLine}>
            <Ionicons name="location-outline" size={13} color={colors.inkMuted} />
            <AppText variant="caption" tone="muted">{place.name} · {place.area}</AppText>
          </View>
        ) : null}

        {data ? (
          <>
            {forecast.isError ? <AppText variant="small" tone="danger" accessibilityRole="alert" style={styles.note}>Refresh failed. Showing the saved forecast below; pull down to try again.</AppText> : null}
            <ForecastView data={data} />
          </>
        ) : forecast.isError ? (
          <EmptyState
            icon="cloud-offline-outline"
            title="The sky is hiding from us"
            note="We couldn’t reach the weather service. Check your connection and pull down to try again — your last forecast shows here once loaded."
            actionLabel="Try again"
            onAction={() => void forecast.refetch()}
          />
        ) : (
          <View style={styles.pad}>
            <Skeleton height={210} round={radius.xl} />
            <Skeleton height={110} round={radius.lg} />
            <Skeleton height={300} round={radius.lg} />
          </View>
        )}
      </ScrollView>
    </View>
  );
}

function ForecastView({ data }: { data: Forecast }) {
  const clock = useWeatherClock();
  const now = data.current;
  const sky = describeWeather(now.code, now.isDay);
  const today = data.days.find((day) => day.date === lagosDate(clock));
  const advice = weatherAdvice(data, clock);
  const freshness = weatherFreshness(data.currentAt, data.fetchedAt, clock);
  const days = data.days.filter((day) => day.date >= lagosDate(clock));
  const air = data.air?.currentAt != null && clock - data.air.currentAt <= 3 * 3600_000 ? data.air : null;
  const temps = days.flatMap((day) => [day.low, day.high]).filter((t): t is number => t !== null);
  const range = temps.length ? { min: Math.min(...temps), max: Math.max(...temps) } : { min: 0, max: 1 };
  const compact = (n: number | null, unit: string) => n === null ? "—" : value(n, unit);

  return (
    <View style={styles.pad}>
      <LinearGradient colors={now.isDay ? ["#1D4ED8", "#3B82F6", "#60A5FA"] : ["#0B1023", "#1E293B", "#334155"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.hero}>
        <View style={styles.heroTop}>
          <View style={styles.flex}>
            <AppText variant="label" tone="inverseMuted">
              {data.place.name}
            </AppText>
            <AppText style={styles.bigTemp} tone="inverse" accessibilityLabel={`${Math.round(now.temperature)} degrees`}>
              {Math.round(now.temperature)}°
            </AppText>
            <AppText variant="subtitle" tone="inverse">
              {sky.label}
            </AppText>
            <AppText variant="small" tone="inverseMuted">
              Feels like {value(now.feelsLike, "°")}{today ? `  ·  H ${value(today.high, "°")}  L ${value(today.low, "°")}` : ""}
            </AppText>
          </View>
          <Ionicons name={sky.icon as Icon} size={86} color={now.isDay ? "#FDE68A" : "#CBD5E1"} />
        </View>
        <AppText variant="caption" tone="inverseMuted">
          {freshness.label} · Open-Meteo
        </AppText>
      </LinearGradient>

      <View style={styles.card}>
        {advice.map((tip) => (
          <View key={tip} style={styles.tip}>
            <Ionicons name="information-circle" size={18} color={colors.royalSteel} />
            <AppText variant="small" style={styles.flex}>
              {tip}
            </AppText>
          </View>
        ))}
      </View>

      <AppText variant="label" tone="accent" style={styles.section}>
        Hourly forecast · WAT
      </AppText>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.hours}>
        {!data.hours.length ? <AppText variant="small" tone="muted">Hourly forecast unavailable.</AppText> : null}
        {data.hours.map((hour) => {
          const s = describeWeather(hour.code, hour.isDay);
          return (
            <View key={hour.time} style={styles.hour} accessible accessibilityLabel={`${hour.time.slice(0, 10)} ${hourLabel(hour.time)} WAT: ${value(hour.temperature, " degrees")}, ${s.label}, rain chance ${value(hour.rainChance, "%")}`}>
              <AppText variant="caption">
                {hourLabel(hour.time)} WAT
              </AppText>
              <Ionicons name={s.icon as Icon} size={22} color={hour.isDay ? colors.warning : colors.royalSteel} />
              <AppText variant="subtitle">
                {compact(hour.temperature, "°")}
              </AppText>
              <AppText variant="caption" style={styles.rainSmall}>
                {compact(hour.rainChance, "%")}
              </AppText>
            </View>
          );
        })}
      </ScrollView>

      <AppText variant="label" tone="accent" style={styles.section}>
        Forecast · up to 7 days
      </AppText>
      <View style={styles.card}>
        {!days.length ? <AppText variant="small" tone="muted">Daily forecast unavailable.</AppText> : null}
        {days.map((day, index) => {
          const s = describeWeather(day.code, true);
          const span = Math.max(1, range.max - range.min);
          return (
            <View key={day.date} style={[styles.day, index > 0 && styles.dayRule]} accessible accessibilityLabel={`${dayLabel(day.date, index, clock)}: ${s.label}, high ${value(day.high)}, low ${value(day.low)}, rain chance ${value(day.rainChance, "%")}`}>
              <AppText variant="body" style={styles.dayName}>
                {dayLabel(day.date, index, clock)}
              </AppText>
              <Ionicons name={s.icon as Icon} size={20} color={colors.royalSteel} />
              <AppText variant="caption" style={styles.dayRain}>
                {compact(day.rainChance, "%")}
              </AppText>
              <AppText variant="small" tone="muted" style={styles.dayLow}>
                {compact(day.low, "°")}
              </AppText>
              <View style={styles.track}>
                {day.low !== null && day.high !== null ? <LinearGradient
                  colors={["#60A5FA", "#F59E0B"]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={[styles.bar, { left: `${((day.low - range.min) / span) * 100}%`, width: `${Math.max(1, ((day.high - day.low) / span) * 100)}%` }]}
                /> : null}
              </View>
              <AppText variant="small" style={styles.dayHigh}>
                {compact(day.high, "°")}
              </AppText>
            </View>
          );
        })}
      </View>

      <AppText variant="label" tone="accent" style={styles.section}>
        Details
      </AppText>
      <View style={styles.grid}>
        <Tile icon="water-outline" label="Humidity" value={value(now.humidity, "%")} />
        <Tile icon="navigate-outline" label="Wind" value={`${value(now.wind, " km/h")} ${compass(now.windDirection)}`} note={`Gusts ${value(now.gusts, " km/h")}`} />
        <Tile icon="sunny-outline" label="UV index" value={now.uv === null ? "—" : String(Math.round(now.uv))} note={today?.uvMax != null ? `Peak ${Math.round(today.uvMax)} today` : undefined} />
        <Tile icon="leaf-outline" label="Air quality" value={aqiLabel(air?.aqi ?? null)} note={air?.aqi != null ? `AQI ${Math.round(air.aqi)}` : undefined} />
        <Tile icon="partly-sunny-outline" label="Sunrise" value={today?.sunrise ? today.sunrise.slice(11, 16) : "—"} note={today?.sunset ? `Sunset ${today.sunset.slice(11, 16)}` : undefined} />
        <Tile icon="umbrella-outline" label="Rain today" value={value(today?.rainMm, " mm", 1)} note={today ? `${value(today.rainChance, "%")} chance` : undefined} />
        <Tile icon="speedometer-outline" label="Pressure" value={value(now.pressure, " hPa")} />
        <Tile icon="eye-outline" label="Visibility" value={now.visibilityKm === null ? "—" : `${Math.round(now.visibilityKm)} km`} note={`Cloud ${value(now.cloudCover, "%")}`} />
      </View>
    </View>
  );
}

function Tile({ icon, label, value, note }: { icon: Icon; label: string; value: string; note?: string }) {
  return (
    <View style={styles.tile} accessible accessibilityLabel={`${label}: ${value}${note ? `, ${note}` : ""}`}>
      <View style={styles.tileHead}>
        <Ionicons name={icon} size={15} color={colors.royalSteel} />
        <AppText variant="caption" tone="muted">
          {label}
        </AppText>
      </View>
      <AppText variant="subtitle" numberOfLines={1}>
        {value}
      </AppText>
      {note ? (
        <AppText variant="caption" tone="muted" numberOfLines={1}>
          {note}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cloud },
  flex: { flex: 1 },
  pad: { paddingHorizontal: spacing.lg, gap: spacing.md },
  places: { gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  note: { paddingHorizontal: spacing.lg, marginTop: -spacing.xs, marginBottom: spacing.sm },
  placeLine: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: spacing.lg, marginTop: -spacing.xs, marginBottom: spacing.sm },
  hero: { borderRadius: radius.xl, padding: spacing.lg, gap: spacing.md },
  heroTop: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  bigTemp: { fontSize: 72, lineHeight: 80, fontWeight: "800", letterSpacing: -2 },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  tip: { flexDirection: "row", gap: spacing.sm, alignItems: "flex-start" },
  section: { marginTop: spacing.sm },
  hours: { gap: spacing.sm, paddingRight: spacing.lg },
  hour: { width: 64, alignItems: "center", gap: 6, paddingVertical: spacing.md, borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  rainSmall: { color: colors.royalSteel, fontWeight: "700" },
  day: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingVertical: spacing.sm },
  dayRule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  dayName: { width: 78 },
  dayRain: { width: 32, color: colors.royalSteel, fontWeight: "700" },
  dayLow: { width: 30, textAlign: "right" },
  dayHigh: { width: 30, fontWeight: "700" },
  track: { flex: 1, height: 6, borderRadius: 3, backgroundColor: colors.mist, overflow: "hidden" },
  bar: { position: "absolute", top: 0, bottom: 0, borderRadius: 3 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  tile: { width: "48.5%", flexGrow: 1, backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, gap: 4, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  tileHead: { flexDirection: "row", alignItems: "center", gap: 6 },
});

export { RouteErrorBoundary as ErrorBoundary } from "../src/components/ui/route-error";
