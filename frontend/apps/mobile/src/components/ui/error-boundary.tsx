import { Component, type ErrorInfo, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors, spacing } from "../../theme";
import { AppText } from "./text";
import { Button } from "./button";
import { reportError } from "../../lib/crash-guard";
import { RECOVERY_COPY, recoverPublicReads } from "../../lib/recovery";

type Props = { children: ReactNode };
type State = { error: Error | null; busy: boolean; gaveUp: boolean; notice: string | null };

/** App-wide boundary: a crashed screen shows a clear, restartable state, never a white screen. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, busy: false, gaveUp: false, notice: null };

  static getDerivedStateFromError(error: Error): State {
    return { error } as Partial<State> as State;
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    reportError(error, "app");
    if (__DEV__) console.warn("EPE LAWA crashed:", error.message, info.componentStack);
  }

  private async retry() {
    this.setState({ busy: true, notice: null });
    const result = await recoverPublicReads();
    if (result === "recovered") this.setState({ error: null, busy: false });
    else if (result === "gave-up") this.setState({ busy: false, gaveUp: true });
    else this.setState({ busy: false, notice: RECOVERY_COPY[result] });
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
            ? "Still having trouble. Try this screen later. Your account and saved work have not been reset."
            : "Retry refreshes public reads without restarting the app. You stay signed in, and your downloads and saved work are kept."}
        </AppText>
        {this.state.notice ? <AppText variant="body" tone="muted" style={styles.center}>{this.state.notice}</AppText> : null}
        {this.state.gaveUp
          ? <Button label="Try screen again" variant="secondary" onPress={() => this.setState({ error: null, busy: false })} />
          : <Button label="Retry" icon="refresh" loading={this.state.busy} onPress={() => void this.retry()} />}
      </View>
    );
  }
}

const styles = StyleSheet.create({
  wrap: { flex: 1, justifyContent: "center", alignItems: "center", gap: spacing.lg, padding: spacing.xl, backgroundColor: colors.cloud },
  icon: { width: 72, height: 72, borderRadius: 36, alignItems: "center", justifyContent: "center", backgroundColor: colors.mist },
  center: { textAlign: "center" },
});
