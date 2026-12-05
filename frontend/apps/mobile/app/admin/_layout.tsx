import { Stack } from "expo-router";
import { colors } from "../../src/theme";

/** Admin mode: its own stack, so Back inside admin stays in admin and "Member app" leaves it. */
export default function AdminLayout() {
  return <Stack screenOptions={{ headerShown: false, animation: "ios_from_right", contentStyle: { backgroundColor: colors.cloud } }} />;
}

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
