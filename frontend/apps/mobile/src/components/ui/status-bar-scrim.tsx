import { StyleSheet, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors } from "../../theme";

/**
 * One status-bar look on every screen and every phone: white clock, battery
 * and signal icons on an EPE LAWA navy band. Android draws apps edge-to-edge,
 * so the band is painted by the app itself (exactly the status-bar height)
 * rather than relying on a per-device status-bar colour.
 */
export function StatusBarScrim() {
  const insets = useSafeAreaInsets();
  return (
    <>
      <StatusBar style="light" hidden={false} animated />
      {insets.top > 0 ? <View pointerEvents="none" style={[styles.band, { height: insets.top }]} /> : null}
    </>
  );
}

const styles = StyleSheet.create({
  band: { position: "absolute", top: 0, left: 0, right: 0, backgroundColor: colors.midnight, zIndex: 1000, elevation: 1000 },
});
