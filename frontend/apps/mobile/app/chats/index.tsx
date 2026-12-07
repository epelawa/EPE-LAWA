import { Redirect, type Href } from "expo-router";

/** `/chats` (old links, push taps without an id) lands on the Square chat hub. */
export default function ChatsIndex() {
  return <Redirect href={"/(tabs)/square" as Href} />;
}

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
