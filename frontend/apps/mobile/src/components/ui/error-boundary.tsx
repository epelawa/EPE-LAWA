import { Component, type ErrorInfo, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors, spacing } from "../../theme";
import { AppText } from "./text";
import { Button } from "./button";
import { reportError } from "../../lib/crash-guard";
import { recoverAndReload } from "../../lib/recovery";

type Props = { children: ReactNode };
type State = { error: Error | null; busy: boolean; gaveUp: boolean };

/** App-wide boundary: a crashed screen shows a clear, restartable state, never a white screen. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, busy: false, gaveUp: false };

  static getDerivedStateFromError(error: Error): State {
    return { error } as Partial<State> as State;
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    reportError(error, "app");
    if (__DEV__) console.warn("EPE LAWA crashed:", error.message, info.componentStack);
  }

  private async retry() {
    this.setState({ busy: true });
    const result = await recoverAndReload("app");
    // No reload (it already happened twice in a few minutes): re-render once instead of looping.
    if (result === "gave-up") this.setState({ error: null, busy: false, gaveUp: true });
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
          {this.state.gaveUp
            ? "Still having trouble. Close EPE LAWA and open it again — you stay signed in and keep your downloads."
            : "Retry refreshes the app and clears its temporary files. You stay signed in, and downloads and saved stories are kept."}
        </AppText>
        <Button label="Retry" icon="refresh" loading={this.state.busy} onPress={() => void this.retry()} />
      </View>
    );
  }
}

const styles = StyleSheet.create({
  wrap: { flex: 1, justifyContent: "center", alignItems: "center", gap: spacing.lg, padding: spacing.xl, backgroundColor: colors.cloud },
  icon: { width: 72, height: 72, borderRadius: 36, alignItems: "center", justifyContent: "center", backgroundColor: colors.mist },
  center: { textAlign: "center" },
});
