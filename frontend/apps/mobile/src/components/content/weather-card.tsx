import { Pressable, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, spacing } from "../../theme";
import { AppText } from "../ui/text";
import { formatMeasurement, lagosDate, weatherFreshness } from "../../features/weather/core";
import { useWeatherClock } from "../../features/weather/use-weather-clock";
import { describeWeather, fetchEpeWeather } from "../../features/weather/queries";

export const WEATHER_QUERY_KEY = ["weather", "epe-v2"] as const;

/**
 * "Model conditions for Epe town" — temperature, sky, feels-like and today's rain
 * chance. Quiet on purpose: while loading, offline or on error it renders
 * nothing rather than a broken card.
 */
export function WeatherCard() {
  const weather = useQuery({ queryKey: WEATHER_QUERY_KEY, queryFn: fetchEpeWeather, staleTime: 15 * 60_000, retry: 1 });
  const now = useWeatherClock();
  const data = weather.data;
  if (!data) return null;
  const sky = describeWeather(data.code, data.isDay);
  const freshness = weatherFreshness(data.currentAt, data.fetchedAt, now);
  const isToday = data.forecastDate === lagosDate(now);
  const rainy = (data.rainChance ?? 0) >= 50;
  return (
    <Pressable onPress={() => router.push("/weather")} accessibilityRole="button" accessibilityHint="Opens the full forecast" style={({ pressed }) => [styles.card, pressed && { opacity: 0.85 }]} accessibilityLabel={`Weather in Epe town: ${Math.round(data.temperature)} degrees, ${sky.label}. Feels like ${formatMeasurement(data.feelsLike, " degrees")}. ${freshness.label}.${isToday && data.rainChance !== null ? ` ${data.rainChance}% chance of rain today.` : ""}`}>
      <View style={styles.icon}>
        <Ionicons name={sky.icon as keyof typeof Ionicons.glyphMap} size={28} color={data.isDay ? colors.warning : colors.royalSteel} />
      </View>
      <View style={styles.flex}>
        <AppText variant="label" tone="accent">
          {freshness.old ? "Saved weather · Epe town" : "Weather · Epe town"}
        </AppText>
        <AppText variant="subtitle">
          {Math.round(data.temperature)}°C · {sky.label}
        </AppText>
        <AppText variant="caption" numberOfLines={1}>
          {[data.feelsLike !== null ? `Feels ${Math.round(data.feelsLike)}°` : null, isToday && data.high !== null && data.low !== null ? `H ${Math.round(data.high)}° L ${Math.round(data.low)}°` : null, data.humidity !== null ? `Humidity ${Math.round(data.humidity)}%` : null].filter(Boolean).join("  ·  ")}
        </AppText>
        <AppText variant="caption" tone="muted">{freshness.label} · Open-Meteo</AppText>
      </View>
      {isToday && data.rainChance !== null ? (
        <View style={[styles.rain, rainy && styles.rainHigh]}>
          <Ionicons name="umbrella" size={14} color={rainy ? colors.white : colors.royalSteel} />
          <AppText variant="caption" style={[styles.rainText, rainy && styles.rainTextHigh]}>
            {data.rainChance}%
          </AppText>
        </View>
      ) : null}
      <Ionicons name="chevron-forward" size={16} color={colors.silver} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: { flexDirection: "row", alignItems: "center", gap: spacing.md, backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  icon: { width: 52, height: 52, borderRadius: 26, backgroundColor: colors.mist, alignItems: "center", justifyContent: "center" },
  rain: { alignItems: "center", gap: 2, paddingHorizontal: spacing.sm, paddingVertical: 6, borderRadius: radius.md, backgroundColor: colors.mist },
  rainHigh: { backgroundColor: colors.accentFill },
  rainText: { fontWeight: "700", color: colors.royalSteel },
  rainTextHigh: { color: colors.white },
});
