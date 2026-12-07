import { AccountView } from "../../account";

/** "Me": profile and settings, the last section of the bottom bar (swipe or tap to reach it). */
export default function MeTab() {
  return <AccountView asTab />;
}

export { RouteErrorBoundary as ErrorBoundary } from "../../../src/components/ui/route-error";
