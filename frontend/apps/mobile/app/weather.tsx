/**
 * Weather — a full forecast for Epe Division: now, the next 24 hours, 7 days,
 * sunrise/sunset, UV, wind, air quality and plain-language advice
 * (umbrella, heat, flooding, lagoon gusts). Pick a town or use your location.
 * Data comes straight from Open-Meteo (free, no key), cached 30 minutes and
 * available offline — the EPE LAWA server is never touched.
 */
import { useCallback, useState } from "react";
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
import { haptic } from "../src/lib/haptics";

type Icon = keyof typeof Ionicons.glyphMap;

export default function WeatherScreen() {
  const insets = useSafeAreaInsets();
  const [place, setPlace] = useState<WeatherPlace>(WEATHER_PLACES[0]!);
  const [locating, setLocating] = useState(false);
  const [note, setNote] = useState("");

  const forecast = useQuery({
    queryKey: ["weather", "forecast", place.id, place.latitude.toFixed(2), place.longitude.toFixed(2)],
    queryFn: () => fetchForecast(place),
    staleTime: 30 * 60_000,
    gcTime: 24 * 60 * 60_000,
    retry: 1,
  });

  const useMyLocation = useCallback(async () => {
    setNote("");
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") {
        setNote("Location is off for EPE LAWA. Pick a town instead.");
        return;
      }
      setLocating(true);
      const fix = await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.LocationAccuracy.Low }),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 8000)),
      ]);
      const position = fix ?? (await Location.getLastKnownPositionAsync().catch(() => null));
      if (!position) {
        setNote("We couldn’t find your location. Pick a town instead.");
        return;
      }
      haptic.select();
      // Rounded to ~1 km — enough for weather, never a precise fix.
      setPlace({ id: "me", name: "Your location", latitude: Math.round(position.coords.latitude * 100) / 100, longitude: Math.round(position.coords.longitude * 100) / 100 });
    } catch {
      setNote("Location services are unavailable. Pick a town instead.");
    } finally {
      setLocating(false);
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
                haptic.select();
                setPlace(p);
              }} />
          ))}
        </ScrollView>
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
          <ForecastView data={data} />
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
  const now = data.current;
  const sky = describeWeather(now.code, now.isDay);
  const today = data.days[0];
  const advice = weatherAdvice(data);
  const updated = new Date(data.fetchedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  const range = data.days.length ? { min: Math.min(...data.days.map((d) => d.low)), max: Math.max(...data.days.map((d) => d.high)) } : { min: 0, max: 1 };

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
              Feels like {Math.round(now.feelsLike)}°{today ? `  ·  H ${Math.round(today.high)}°  L ${Math.round(today.low)}°` : ""}
            </AppText>
          </View>
          <Ionicons name={sky.icon as Icon} size={86} color={now.isDay ? "#FDE68A" : "#CBD5E1"} />
        </View>
        <AppText variant="caption" tone="inverseMuted">
          Updated {updated} · Open-Meteo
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
        Next 24 hours
      </AppText>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.hours}>
        {data.hours.map((hour, index) => {
          const s = describeWeather(hour.code, hour.isDay);
          return (
            <View key={hour.time} style={[styles.hour, index === 0 && styles.hourNow]} accessible accessibilityLabel={`${index === 0 ? "Now" : hourLabel(hour.time)}: ${Math.round(hour.temperature)} degrees, ${s.label}, ${hour.rainChance}% rain`}>
              <AppText variant="caption" style={index === 0 ? styles.hourNowText : undefined}>
                {index === 0 ? "Now" : hourLabel(hour.time)}
              </AppText>
              <Ionicons name={s.icon as Icon} size={22} color={index === 0 ? colors.white : hour.isDay ? colors.warning : colors.royalSteel} />
              <AppText variant="subtitle" style={index === 0 ? styles.hourNowText : undefined}>
                {Math.round(hour.temperature)}°
              </AppText>
              <AppText variant="caption" style={[styles.rainSmall, index === 0 && styles.hourNowText, hour.rainChance < 20 && styles.hidden]}>
                {hour.rainChance}%
              </AppText>
            </View>
          );
        })}
      </ScrollView>

      <AppText variant="label" tone="accent" style={styles.section}>
        7-day forecast
      </AppText>
      <View style={styles.card}>
        {data.days.map((day, index) => {
          const s = describeWeather(day.code, true);
          const span = Math.max(1, range.max - range.min);
          return (
            <View key={day.date} style={[styles.day, index > 0 && styles.dayRule]} accessible accessibilityLabel={`${dayLabel(day.date, index)}: ${s.label}, high ${Math.round(day.high)}, low ${Math.round(day.low)}, ${day.rainChance}% rain`}>
              <AppText variant="body" style={styles.dayName}>
                {dayLabel(day.date, index)}
              </AppText>
              <Ionicons name={s.icon as Icon} size={20} color={colors.royalSteel} />
              <AppText variant="caption" style={[styles.dayRain, day.rainChance < 20 && styles.hidden]}>
                {day.rainChance}%
              </AppText>
              <AppText variant="small" tone="muted" style={styles.dayLow}>
                {Math.round(day.low)}°
              </AppText>
              <View style={styles.track}>
                <LinearGradient
                  colors={["#60A5FA", "#F59E0B"]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={[styles.bar, { left: `${((day.low - range.min) / span) * 100}%`, width: `${Math.max(8, ((day.high - day.low) / span) * 100)}%` }]}
                />
              </View>
              <AppText variant="small" style={styles.dayHigh}>
                {Math.round(day.high)}°
              </AppText>
            </View>
          );
        })}
      </View>

      <AppText variant="label" tone="accent" style={styles.section}>
        Details
      </AppText>
      <View style={styles.grid}>
        <Tile icon="water-outline" label="Humidity" value={`${Math.round(now.humidity)}%`} />
        <Tile icon="navigate-outline" label="Wind" value={`${Math.round(now.wind)} km/h ${compass(now.windDirection)}`} note={`Gusts ${Math.round(now.gusts)} km/h`} />
        <Tile icon="sunny-outline" label="UV index" value={now.uv === null ? "—" : String(Math.round(now.uv))} note={today?.uvMax ? `Peak ${Math.round(today.uvMax)} today` : undefined} />
        <Tile icon="leaf-outline" label="Air quality" value={aqiLabel(data.air?.aqi ?? null)} note={data.air?.aqi != null ? `AQI ${Math.round(data.air.aqi)}` : undefined} />
        <Tile icon="partly-sunny-outline" label="Sunrise" value={today?.sunrise ? today.sunrise.slice(11, 16) : "—"} note={today?.sunset ? `Sunset ${today.sunset.slice(11, 16)}` : undefined} />
        <Tile icon="umbrella-outline" label="Rain today" value={today ? `${today.rainMm.toFixed(1)} mm` : "—"} note={today ? `${today.rainChance}% chance` : undefined} />
        <Tile icon="speedometer-outline" label="Pressure" value={`${Math.round(now.pressure)} hPa`} />
        <Tile icon="eye-outline" label="Visibility" value={now.visibilityKm === null ? "—" : `${Math.round(now.visibilityKm)} km`} note={`Cloud ${Math.round(now.cloudCover)}%`} />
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
  hourNow: { backgroundColor: colors.accentFill, borderColor: colors.accentFill },
  hourNowText: { color: colors.white },
  rainSmall: { color: colors.royalSteel, fontWeight: "700" },
  hidden: { opacity: 0 },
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
