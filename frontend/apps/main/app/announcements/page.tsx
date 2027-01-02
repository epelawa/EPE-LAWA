import type { Metadata } from "next";
import { EmptyPanel, Notice, PageFrame, PageIntro } from "../../components/design-system";
import { getManagedContent, ManagedContentCard } from "../../modules/managed-content";

export const metadata: Metadata = { title: "Announcements", description: "Current EPE LAWA announcements.", alternates: { canonical: "/announcements" } };
export const revalidate = 300;

export default async function AnnouncementsPage() {
  const result = await getManagedContent("announcement");
  return (
    <PageFrame className="ui-stack">
      <PageIntro title="Announcements" description="Current news and important information from EPE LAWA." />
      {result.state === "error" ? <Notice tone="danger" role="alert">Announcements are unavailable right now.</Notice>
        : result.items.length === 0 ? <EmptyPanel title="No current announcements" description="There are no published announcements right now." />
        : <div className="ui-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 16 }}>{result.items.map((row) => <ManagedContentCard key={row.id} row={row} />)}</div>}
    </PageFrame>
  );
}
