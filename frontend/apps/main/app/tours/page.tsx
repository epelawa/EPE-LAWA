import type { Metadata } from "next";
import { EmptyPanel, Notice, PageFrame, PageIntro } from "../../components/design-system";
import { getManagedContent, ManagedContentCard } from "../../modules/managed-content";

export const metadata: Metadata = { title: "Guided tours", description: "Guided EPE LAWA tours and feature walkthroughs.", alternates: { canonical: "/tours" } };
export const revalidate = 300;

export default async function ToursPage() {
  const result = await getManagedContent("tour");
  return (
    <PageFrame className="ui-stack">
      <PageIntro title="Guided tours" description="Published walkthroughs for EPE LAWA features." />
      {result.state === "error" ? <Notice tone="danger" role="alert">Tours are unavailable right now.</Notice>
        : result.items.length === 0 ? <EmptyPanel title="No published tours" description="There are no published tours right now." />
        : <div className="ui-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 16 }}>{result.items.map((row) => <ManagedContentCard key={row.id} row={row} />)}</div>}
    </PageFrame>
  );
}
