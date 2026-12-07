import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import { AppText } from "../../../components/ui/text";
import { Button } from "../../../components/ui/button";
import { Sheet } from "../../../components/ui/sheet";
import { colors, radius, spacing } from "../../../theme";

export function QrScanner({ visible, onClose, onCode }: { visible: boolean; onClose: () => void; onCode: (code: string) => void }) {
  const [permission, request] = useCameraPermissions();
  const [done, setDone] = useState(false);
  useEffect(() => { if (visible) { setDone(false); if (!permission?.granted) void request(); } }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Sheet visible={visible} onClose={onClose} title="Scan a QR code" subtitle="Point the camera at an Epe Lawa profile, group or safety code">
      {permission?.granted ? (
        <View style={styles.camera}>
          <CameraView style={StyleSheet.absoluteFill} facing="back" barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
            onBarcodeScanned={({ data }) => { if (!done) { setDone(true); onCode(data); } }} />
        </View>
      ) : (
        <View style={styles.pad}>
          <AppText variant="body" tone="soft">Allow camera access to scan codes.</AppText>
          <Button label="Allow camera" onPress={() => void request()} />
        </View>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  camera: { height: 320, borderRadius: radius.lg, overflow: "hidden", marginBottom: spacing.md, backgroundColor: colors.midnight },
  pad: { padding: spacing.lg, gap: spacing.md },
});
