import { LoadingPlaceholder } from "@epelawa/ui";

export default function ManagedContentLoading() {
  return <div className="ep-container ui-page" aria-busy="true"><LoadingPlaceholder message="Loading content…" /></div>;
}
