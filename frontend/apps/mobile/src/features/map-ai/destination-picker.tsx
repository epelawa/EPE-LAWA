/**
 * "To" for Map AI (owner brief, turn 101: "My location" plus a destination
 * picker). The person chooses where they are going from: places in the latest
 * answer (with their pins), published directory listings, towns in Epe
 * Division, or simply what they typed. The choice stays for this conversation
 * and every question is answered about it.
 * Turn 132: saved places (starred from a pin) and recent destinations, kept on this phone.
 */
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import { AppText } from "../../components/ui/text";
import { SearchBar } from "../../components/ui/search-bar";
import { Sheet } from "../../components/ui/sheet";
import { ScrollView } from "../../components/ui/scroll";
import { colors, spacing } from "../../theme";
import { haptic } from "../../lib/haptics";
import { searchBusinesses } from "../discover/queries";
import { searchAreas } from "./areas";
import type { MapPin } from "./map-html";
import type { DestinationContext } from "./location";
import { useMapPlaces } from "./places";
import type { PlaceRef } from "./map-tools";

type Props = {
  visible: boolean;
  onClose: () => void;
  /** Pins from the latest answer: picking one keeps its point. */
  pins: MapPin[];
  current: DestinationContext | null;
  onPick: (destination: DestinationContext | null) => void;
};

const EPE_DIVISION = "Epe Division, Lagos";

export function DestinationPicker({ visible, onClose, pins, current, onPick }: Props) {
  const [query, setQuery] = useState("");
  const typed = query.replace(/\s+/g, " ").trim().slice(0, 80);
  const towns = searchAreas(typed, 20).filter((area) => area.context === EPE_DIVISION).slice(0, 6);
  const listings = useQuery({
    queryKey: ["map-ai", "destination", typed.toLowerCase()],
    queryFn: () => searchBusinesses(typed, "", 0),
    enabled: visible && typed.length >= 2,
    staleTime: 5 * 60 * 1000,
  });
  const saved = useMapPlaces((s) => s.saved);
  const recent = useMapPlaces((s) => s.recent);
  const remember = useMapPlaces((s) => s.remember);
  const clearRecent = useMapPlaces((s) => s.clearRecent);
  useEffect(() => { if (visible) void useMapPlaces.getState().load(); }, [visible]);
  const pick = (destination: DestinationContext | null) => {
    haptic.select();
    setQuery("");
    if (destination) remember({ label: destination.label, latitude: destination.latitude, longitude: destination.longitude });
    onPick(destination);
  };
  const fromRef = (place: PlaceRef): DestinationContext => (typeof place.latitude === "number" && typeof place.longitude === "number"
    ? { kind: "place", label: place.label, latitude: place.latitude, longitude: place.longitude }
    : { kind: "place", label: place.label });
  const needle = typed.toLowerCase();
  const savedShown = saved.filter((p) => !needle || p.label.toLowerCase().includes(needle)).slice(0, 6);
  const savedLabels = new Set(saved.map((p) => p.label.toLowerCase()));
  const recentShown = recent.filter((p) => !savedLabels.has(p.label.toLowerCase()) && (!needle || p.label.toLowerCase().includes(needle))).slice(0, 5);
  const matchingPins = typed ? pins.filter((pin) => pin.name.toLowerCase().includes(typed.toLowerCase())) : pins;
  return (
    <Sheet visible={visible} onClose={onClose} title="Where are you going?" subtitle="Map AI answers about this place until you change it.">
      <View style={styles.body}>
        <SearchBar value={query} onChangeText={setQuery} placeholder="Search a place, business or town" autoFocus />
        <ScrollView style={styles.list} keyboardShouldPersistTaps="handled">
          {typed.length >= 2 ? (
            <Row icon="navigate-outline" title={`Go to “${typed}”`} note="Use exactly what you typed" onPress={() => pick({ kind: "place", label: typed })} />
          ) : null}
          {current ? (
            <Row icon="close-circle-outline" title="Clear destination" note={`Now: ${current.label}`} onPress={() => pick(null)} />
          ) : null}
          {savedShown.length ? <AppText variant="label" tone="accent" style={styles.heading}>Saved places</AppText> : null}
          {savedShown.map((place) => (
            <Row key={`saved-${place.label}`} icon="star" title={place.label} note="Saved on this phone" onPress={() => pick(fromRef(place))} />
          ))}
          {recentShown.length ? (
            <View style={styles.headingRow}>
              <AppText variant="label" tone="accent" style={styles.flex}>Recent</AppText>
              <Pressable onPress={() => { haptic.select(); clearRecent(); }} hitSlop={10} accessibilityRole="button" accessibilityLabel="Clear recent destinations">
                <AppText variant="caption" tone="accent">Clear</AppText>
              </Pressable>
            </View>
          ) : null}
          {recentShown.map((place) => (
            <Row key={`recent-${place.label}`} icon="time-outline" title={place.label} note="Recent destination" onPress={() => pick(fromRef(place))} />
          ))}
          {matchingPins.length ? <AppText variant="label" tone="accent" style={styles.heading}>In the latest answer</AppText> : null}
          {matchingPins.slice(0, 6).map((pin) => (
            <Row key={`pin-${pin.lat}-${pin.lng}`} icon="location" title={pin.name} note={pin.verified ? "Verified pin" : "Pinned on the map"} onPress={() => pick({ kind: "place", label: pin.name, latitude: pin.lat, longitude: pin.lng })} />
          ))}
          {(listings.data ?? []).length ? <AppText variant="label" tone="accent" style={styles.heading}>Businesses</AppText> : null}
          {(listings.data ?? []).slice(0, 6).map((business) => (
            <Row
              key={business.id}
              icon="storefront-outline"
              title={business.name}
              note={[business.category_label, business.area].filter(Boolean).join(" · ")}
              onPress={() => pick({ kind: "place", label: [business.name, business.area].filter(Boolean).join(", ").slice(0, 80) })}
            />
          ))}
          {towns.length ? <AppText variant="label" tone="accent" style={styles.heading}>Towns in Epe Division</AppText> : null}
          {towns.map((area) => (
            <Row key={`town-${area.name}`} icon="business-outline" title={area.name} note={area.context} onPress={() => pick({ kind: "area", label: area.name })} />
          ))}
        </ScrollView>
      </View>
    </Sheet>
  );
}

function Row({ icon, title, note, onPress }: { icon: keyof typeof Ionicons.glyphMap; title: string; note?: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={note ? `${title}. ${note}` : title} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      <Ionicons name={icon} size={18} color={colors.royalSteel} />
      <View style={styles.flex}>
        <AppText variant="body" numberOfLines={1}>{title}</AppText>
        {note ? <AppText variant="caption" numberOfLines={1}>{note}</AppText> : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  body: { gap: spacing.md, flexShrink: 1 },
  list: { flexGrow: 0 },
  heading: { marginTop: spacing.md },
  headingRow: { flexDirection: "row", alignItems: "center", marginTop: spacing.md, minHeight: 24 },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 48, paddingVertical: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.hairline },
  pressed: { opacity: 0.7 },
  flex: { flex: 1, minWidth: 0 },
});
