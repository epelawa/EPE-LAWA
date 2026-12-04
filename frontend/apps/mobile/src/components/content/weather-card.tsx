import { Pressable, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, spacing } from "../../theme";
import { AppText } from "../ui/text";
import { describeWeather, fetchEpeWeather } from "../../features/weather/queries";

export const WEATHER_QUERY_KEY = ["weather", "epe"] as const;

/**
 * "Weather in Epe right now" — temperature, sky, feels-like and today's rain
 * chance. Quiet on purpose: while loading, offline or on error it renders
 * nothing rather than a broken card.
 */
export function WeatherCard() {
  const weather = useQuery({ queryKey: WEATHER_QUERY_KEY, queryFn: fetchEpeWeather, staleTime: 15 * 60_000, retry: 1 });
  const data = weather.data;
  if (!data) return null;
  const sky = describeWeather(data.code, data.isDay);
  const rainy = (data.rainChance ?? 0) >= 50;
  return (
    <Pressable onPress={() => router.push("/weather")} accessibilityRole="button" accessibilityHint="Opens the full forecast" style={({ pressed }) => [styles.card, pressed && { opacity: 0.85 }]} accessibilityLabel={`Weather in Epe: ${Math.round(data.temperature)} degrees, ${sky.label}. Feels like ${Math.round(data.feelsLike)}.${data.rainChance !== null ? ` ${data.rainChance}% chance of rain today.` : ""}`}>
      <View style={styles.icon}>
        <Ionicons name={sky.icon as keyof typeof Ionicons.glyphMap} size={28} color={data.isDay ? colors.warning : colors.royalSteel} />
      </View>
      <View style={styles.flex}>
        <AppText variant="overline" tone="accent">
          Weather in Epe
        </AppText>
        <AppText variant="subtitle">
          {Math.round(data.temperature)}°C · {sky.label}
        </AppText>
        <AppText variant="caption" numberOfLines={1}>
          {[`Feels ${Math.round(data.feelsLike)}°`, data.high !== null && data.low !== null ? `H ${Math.round(data.high)}° L ${Math.round(data.low)}°` : null, `Humidity ${Math.round(data.humidity)}%`].filter(Boolean).join("  ·  ")}
        </AppText>
      </View>
      {data.rainChance !== null ? (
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
  card: { flexDirection: "row", alignItems: "center", gap: spacing.md, backgroundColor: colors.white, borderRadius: radius.lg, padding: spacing.md, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  icon: { width: 52, height: 52, borderRadius: 26, backgroundColor: colors.mist, alignItems: "center", justifyContent: "center" },
  rain: { alignItems: "center", gap: 2, paddingHorizontal: spacing.sm, paddingVertical: 6, borderRadius: radius.md, backgroundColor: colors.mist },
  rainHigh: { backgroundColor: colors.royalSteel },
  rainText: { fontWeight: "700", color: colors.royalSteel },
  rainTextHigh: { color: colors.white },
});
