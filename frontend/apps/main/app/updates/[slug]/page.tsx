import type { Metadata } from "next";
import { EmptyPanel, Notice, PageFrame } from "../../../components/design-system";
import { getManagedContentBySlug, ManagedContentDetail } from "../../../modules/managed-content";

export const revalidate = 300;

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const result = await getManagedContentBySlug(slug, "update");
  return { title: result.item?.title ?? "Update", description: result.item?.subtitle ?? "EPE LAWA update", alternates: { canonical: `/updates/${slug}` } };
}

export default async function UpdateDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const result = await getManagedContentBySlug(slug, "update");
  if (result.state === "error") return <PageFrame><Notice tone="danger" role="alert">This update is unavailable right now.</Notice></PageFrame>;
  if (!result.item) return <PageFrame><EmptyPanel title="Update not found" description="It may be a draft, scheduled, expired, or no longer published." /></PageFrame>;
  return <PageFrame><ManagedContentDetail row={result.item} /></PageFrame>;
}
