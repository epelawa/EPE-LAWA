import type { Metadata } from "next";
import { EmptyPanel, Notice, PageFrame, PageIntro } from "../../components/design-system";
import { getManagedContent, ManagedContentCard } from "../../modules/managed-content";

export const metadata: Metadata = { title: "What’s New", description: "Product updates and community news from EPE LAWA.", alternates: { canonical: "/updates" } };
export const revalidate = 300;

export default async function UpdatesPage() {
  const result = await getManagedContent("update");
  return (
    <PageFrame className="ui-stack">
      <PageIntro title="What’s New" description="Published product updates, features, and community announcements from EPE LAWA." />
      {result.state === "error" ? <Notice tone="danger" role="alert">Updates are unavailable right now. Please try again later.</Notice>
        : result.items.length === 0 ? <EmptyPanel title="No updates published" description="Check back after the next EPE LAWA release." />
        : <div className="ui-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 16 }}>{result.items.map((row) => <ManagedContentCard key={row.id} row={row} />)}</div>}
    </PageFrame>
  );
}
