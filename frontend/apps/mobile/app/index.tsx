import { Redirect } from "expo-router";

/**
 * Root route. The Android cold start (and every `epelawa://` link without a
 * path) lands here; forward it to the Home tab so guests never see an
 * "Unmatched route" screen.
 */
export default function RootIndex() {
  return <Redirect href="/(tabs)/home" />;
}

export { RouteErrorBoundary as ErrorBoundary } from "../src/components/ui/route-error";
