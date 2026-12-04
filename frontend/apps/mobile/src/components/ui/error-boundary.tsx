import { Component, type ErrorInfo, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors, spacing } from "../../theme";
import { AppText } from "./text";
import { Button } from "./button";
import { reportError } from "../../lib/crash-guard";

type Props = { children: ReactNode };
type State = { error: Error | null };

/** App-wide boundary: a crashed screen shows a clear, restartable state, never a white screen. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    reportError(error, "app");
    if (__DEV__) console.warn("EPE LAWA crashed:", error.message, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <View style={styles.wrap}>
        <View style={styles.icon}>
          <Ionicons name="refresh-circle-outline" size={40} color={colors.royalSteel} />
        </View>
        <AppText variant="headline" style={styles.center}>
          EPE LAWA hit a problem
        </AppText>
        <AppText variant="body" tone="muted" style={styles.center}>
          The app recovered as much as it could. Restart this screen to continue.
        </AppText>
        <Button label="Try again" icon="refresh" onPress={() => this.setState({ error: null })} />
      </View>
    );
  }
}

const styles = StyleSheet.create({
  wrap: { flex: 1, justifyContent: "center", alignItems: "center", gap: spacing.lg, padding: spacing.xl, backgroundColor: colors.cloud },
  icon: { width: 72, height: 72, borderRadius: 36, alignItems: "center", justifyContent: "center", backgroundColor: colors.mist },
  center: { textAlign: "center" },
});
