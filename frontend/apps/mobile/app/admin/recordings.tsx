import { Redirect } from "expo-router";
import { AdminGate } from "../../src/features/admin/ui";

/** Compatibility for old bookmarks; recorded Live media is no longer offered. */
export default function RetiredRecordings() { return <AdminGate><Redirect href="/admin/live" /></AdminGate>; }

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
