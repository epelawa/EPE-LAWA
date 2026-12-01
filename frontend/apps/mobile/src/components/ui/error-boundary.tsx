import { Component, type ErrorInfo, type ReactNode } from "react";
import { View } from "react-native";
import { Screen } from "./screen";
import { AppText } from "./text";
import { Button } from "./button";

type Props = { children: ReactNode };
type State = { error: Error | null };

/** App-wide boundary: a crashed screen shows a clear, restartable state, never a white screen. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    if (__DEV__) console.warn("EPE LAWA crashed:", error.message, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <Screen>
        <View style={{ flex: 1, justifyContent: "center", gap: 16 }}>
          <AppText variant="headline">EPE LAWA hit a problem</AppText>
          <AppText variant="body">The app recovered as much as it could. Restart this screen to continue.</AppText>
          <Button label="Try again" onPress={() => this.setState({ error: null })} />
        </View>
      </Screen>
    );
  }
}
