import { Redirect } from "expo-router";

/** Compatibility for old bookmarks; recorded Live media is no longer offered. */
export default function RetiredRecordings() { return <Redirect href="/live" />; }

export { RouteErrorBoundary as ErrorBoundary } from "../src/components/ui/route-error";
