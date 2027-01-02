import { ManagedContentScreen } from "../src/features/managed-content/screen";

export default function AnnouncementsScreen() {
  return <ManagedContentScreen kind="announcement" title="Announcements" description="Current news and important information from EPE LAWA." />;
}

export { RouteErrorBoundary as ErrorBoundary } from "../src/components/ui/route-error";
