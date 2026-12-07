import { useMemo } from "react";
import { View } from "react-native";
import qrcode from "qrcode-generator";
import { colors } from "../../theme";

/** QR code drawn with plain Views (no native SVG module), with a quiet zone. */
export function QrCode({ value, size = 220, label }: { value: string; size?: number; label: string }) {
  const matrix = useMemo(() => {
    const qr = qrcode(0, "M");
    qr.addData(value);
    qr.make();
    const count = qr.getModuleCount();
    return Array.from({ length: count }, (_, r) => Array.from({ length: count }, (_, c) => qr.isDark(r, c)));
  }, [value]);
  const quiet = 4;
  const cells = matrix.length + quiet * 2;
  const cell = Math.floor(size / cells);
  const side = cell * cells;
  return (
    <View style={{ width: side, height: side, backgroundColor: colors.white, padding: cell * quiet }} accessible accessibilityRole="image" accessibilityLabel={label}>
      {matrix.map((row, r) => (
        <View key={r} style={{ flexDirection: "row", height: cell }}>
          {row.map((dark, c) => <View key={c} style={{ width: cell, height: cell, backgroundColor: dark ? colors.midnight : colors.white }} />)}
        </View>
      ))}
    </View>
  );
}
