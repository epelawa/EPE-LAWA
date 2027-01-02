import { ManagedContentScreen } from "../src/features/managed-content/screen";

export default function ToursScreen() {
  return <ManagedContentScreen kind="tour" title="Guided tours" description="Published walkthroughs for EPE LAWA features." />;
}

export { RouteErrorBoundary as ErrorBoundary } from "../src/components/ui/route-error";
