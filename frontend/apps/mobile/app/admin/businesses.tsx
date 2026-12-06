/**
 * Admin mode → Businesses. Three queues in one place: new directory listings
 * (publish / reject), ownership claims (approve / reject) and star reviews
 * (approve / hide), plus the whole directory: search any listing to edit it, or
 * add one. Editing opens the business editor (admin/business).
 */
import { useMemo, useState } from "react";
import { useRouter } from "expo-router";
import { Button } from "../../src/components/ui/button";
import { SearchBar } from "../../src/components/ui/search-bar";
import { RowLink } from "../../src/features/admin/form";
import { Linking, View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "../../src/lib/supabase";
import { AppText } from "../../src/components/ui/text";
import { showToast } from "../../src/components/ui/dialog";
import { haptic } from "../../src/lib/haptics";
import { staffRows, staffRpc } from "../../src/features/admin/api";
import { ADMIN_KEY } from "../../src/features/admin/queries";
import { Actions, AdminGate, AdminScreen, Card, Empty, Failed, Loading, Meta, Pill, ReasonAction, Section, Segmented, ToggleRow, adminStyles, when } from "../../src/features/admin/ui";

type Listing = { id: string; name: string; description: string | null; area: string | null; address: string | null; landmark: string | null; phone: string | null; whatsapp: string | null; email: string | null; website: string | null; status: string; created_at: string; category: { label: string } | null };
type Claim = { id: string; message: string | null; created_at: string; businesses: { name: string } | null };
type Review = { id: string; business_id: string; rating: number; body: string | null; created_at: string };
type Tab = "listings" | "claims" | "reviews" | "directory";
type DirectoryRow = { id: string; name: string; area: string | null; status: string };

export default function AdminBusinesses() {
  return (
    <AdminGate capability="business.review">
      <Businesses />
    </AdminGate>
  );
}

function Businesses() {
  const [tab, setTab] = useState<Tab>("listings");
  const client = useQueryClient();
  const db = supabase();
  const listings = useQuery({
    queryKey: ["admin", "biz-listings"],
    queryFn: () => staffRows<Listing>(db.from("businesses").select("id,name,description,area,address,landmark,phone,whatsapp,email,website,status,created_at,category:business_categories(label)").in("status", ["submitted", "reviewing"]).is("deleted_at", null).order("created_at").limit(100) as never),
  });
  const claims = useQuery({
    queryKey: ["admin", "biz-claims"],
    queryFn: () => staffRows<Claim>(db.from("business_claims").select("id,message,created_at,businesses(name)").eq("status", "open").order("created_at", { ascending: false }).limit(50) as never),
  });
  const reviews = useQuery({
    queryKey: ["admin", "biz-reviews"],
    queryFn: async () => {
      const rows = await staffRows<Review>(db.from("business_reviews").select("id,business_id,rating,body,created_at").eq("state", "pending").is("deleted_at", null).order("created_at").limit(100) as never);
      const ids = [...new Set(rows.map((row) => row.business_id))];
      const names = ids.length ? await staffRows<{ id: string; name: string }>(db.from("businesses").select("id,name").in("id", ids).limit(100) as never) : [];
      const byId = new Map(names.map((b) => [b.id, b.name]));
      return rows.map((row) => ({ ...row, businessName: byId.get(row.business_id) ?? "Business" }));
    },
  });
  const router = useRouter();
  const [search, setSearch] = useState("");
  const directory = useQuery({
    queryKey: ["admin", "biz-directory"],
    enabled: tab === "directory",
    queryFn: () => staffRows<DirectoryRow>(db.from("businesses").select("id,name,area,status").is("deleted_at", null).order("name").limit(1000) as never),
  });
  const found = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return (directory.data ?? []).filter((row) => !needle || row.name.toLowerCase().includes(needle) || (row.area ?? "").toLowerCase().includes(needle)).slice(0, 200);
  }, [directory.data, search]);
  const done = async (message: string, refetch: () => Promise<unknown>) => {
    haptic.success();
    showToast(message, { icon: "checkmark-circle-outline" });
    await Promise.all([refetch(), client.invalidateQueries({ queryKey: ADMIN_KEY })]);
  };
  const counts = { listings: listings.data?.length ?? 0, claims: claims.data?.length ?? 0, reviews: reviews.data?.length ?? 0 };

  return (
    <AdminScreen title="Businesses" subtitle="Directory listings, claims and reviews" onRefresh={() => Promise.all([listings.refetch(), claims.refetch(), reviews.refetch(), tab === "directory" ? directory.refetch() : null])}>
      <Segmented value={tab} onChange={setTab} options={[{ value: "listings", label: "Listings", count: counts.listings }, { value: "claims", label: "Claims", count: counts.claims }, { value: "reviews", label: "Reviews", count: counts.reviews }, { value: "directory", label: "All" }]} />

      {tab === "directory" ? (
        <Section title="Directory" note="Tap a listing to edit its details, logo, hours, badge or featuring." action={<Button label="Add" size="sm" icon="add" onPress={() => router.push("/admin/business" as never)} />}>
          <SearchBar value={search} onChangeText={setSearch} placeholder="Search by name or area" />
          {directory.isLoading ? <Loading /> : directory.error ? <Failed error={directory.error} onRetry={() => void directory.refetch()} /> : (
            <Card>
              {!found.length ? <Empty title="No listing matches" /> : null}
              {found.map((row) => (
                <RowLink key={row.id} title={row.name} note={row.area ?? undefined} right={<Pill label={row.status === "published" ? "Published" : row.status === "rejected" ? "Rejected" : "Waiting"} tone={row.status === "published" ? "success" : row.status === "rejected" ? "danger" : "warning"} />} onPress={() => router.push(`/admin/business?id=${row.id}` as never)} />
              ))}
            </Card>
          )}
        </Section>
      ) : null}

      {tab === "listings" ? (
        listings.isLoading ? <Loading /> : listings.error ? <Failed error={listings.error} onRetry={() => void listings.refetch()} /> : (
          <Section title="New listings" note="Check the details are real before publishing. Your note is kept in the audit record." count={counts.listings}>
            {!counts.listings ? <Empty title="No listings waiting" /> : null}
            {listings.data?.map((biz) => <ListingCard key={biz.id} biz={biz} onDone={(m) => done(m, listings.refetch)} />)}
          </Section>
        )
      ) : null}

      {tab === "claims" ? (
        claims.isLoading ? <Loading /> : claims.error ? <Failed error={claims.error} onRetry={() => void claims.refetch()} /> : (
          <Section title="Ownership claims" note="People asking to manage a listing." count={counts.claims}>
            {!counts.claims ? <Empty title="No claims waiting" /> : null}
            {claims.data?.map((claim) => (
              <Card key={claim.id}>
                <AppText variant="subtitle">{claim.businesses?.name ?? "Business"}</AppText>
                {claim.message ? <View style={adminStyles.quote}><AppText variant="body">{claim.message}</AppText></View> : null}
                <Meta>Claimed {when(claim.created_at)}</Meta>
                <Actions>
                  <ReasonAction label="Approve" variant="primary" icon="checkmark-circle-outline" minLength={0} placeholder="Optional note" onSubmit={async (note) => { await staffRpc("staff_decide_business_claim", { p_claim_id: claim.id, p_status: "approved", p_note: note }); await done("Claim approved", claims.refetch); }} />
                  <ReasonAction label="Reject" variant="danger" icon="close-circle-outline" minLength={2} onSubmit={async (note) => { await staffRpc("staff_decide_business_claim", { p_claim_id: claim.id, p_status: "rejected", p_note: note }); await done("Claim rejected", claims.refetch); }} />
                </Actions>
              </Card>
            ))}
          </Section>
        )
      ) : null}

      {tab === "reviews" ? (
        reviews.isLoading ? <Loading /> : reviews.error ? <Failed error={reviews.error} onRetry={() => void reviews.refetch()} /> : (
          <Section title="Reviews to check" note="Approved reviews appear on the business page." count={counts.reviews}>
            {!counts.reviews ? <Empty title="No reviews waiting" /> : null}
            {reviews.data?.map((review) => (
              <Card key={review.id}>
                <View style={adminStyles.row}>
                  <Pill label={`${"★".repeat(Math.max(0, Math.min(5, review.rating)))}${"☆".repeat(Math.max(0, 5 - review.rating))}`} tone="warning" />
                  <Meta>{when(review.created_at)}</Meta>
                </View>
                <AppText variant="subtitle">{review.businessName}</AppText>
                {review.body ? <View style={adminStyles.quote}><AppText variant="body">{review.body}</AppText></View> : <Meta>Stars only, no text.</Meta>}
                <Actions>
                  <ReasonAction label="Approve" variant="primary" icon="checkmark-circle-outline" placeholder="Fair, first-hand review" onSubmit={async (reason) => { await staffRpc("business_review_moderate", { p_review_id: review.id, p_decision: "approve", p_reason: reason }); await done("Review approved", reviews.refetch); }} />
                  <ReasonAction label="Hide" variant="danger" icon="eye-off-outline" placeholder="Not first-hand / abusive / spam…" onSubmit={async (reason) => { await staffRpc("business_review_moderate", { p_review_id: review.id, p_decision: "hide", p_reason: reason }); await done("Review hidden", reviews.refetch); }} />
                </Actions>
              </Card>
            ))}
          </Section>
        )
      ) : null}
    </AdminScreen>
  );
}

function ListingCard({ biz, onDone }: { biz: Listing; onDone: (message: string) => Promise<void> }) {
  const router = useRouter();
  const [verify, setVerify] = useState(false);
  const decide = async (status: "published" | "rejected" | "reviewing", note: string) => {
    await staffRpc("business_review_decide", { p_business_id: biz.id, p_status: status, p_note: note, p_evidence: null, p_verify: status === "published" && verify });
    await onDone(status === "published" ? "Listing published" : status === "rejected" ? "Listing rejected" : "Marked as reviewing");
  };
  const place = [biz.address, biz.landmark ? `near ${biz.landmark}` : null, biz.area].filter(Boolean).join(", ");
  return (
    <Card tone={biz.status === "reviewing" ? "info" : undefined}>
      <View style={adminStyles.wrap}>
        <Pill label={biz.status === "reviewing" ? "Reviewing" : "New"} tone={biz.status === "reviewing" ? "info" : "warning"} />
        {biz.category?.label ? <Pill label={biz.category.label} /> : null}
      </View>
      <AppText variant="subtitle">{biz.name}</AppText>
      {biz.description ? <AppText variant="small" tone="muted" numberOfLines={5}>{biz.description}</AppText> : null}
      {place ? <Meta>📍 {place}</Meta> : null}
      <View style={adminStyles.wrap}>
        {biz.phone ? <AppText variant="small" tone="accent" onPress={() => void Linking.openURL(`tel:${biz.phone}`)}>Call {biz.phone}</AppText> : null}
        {biz.email ? <AppText variant="small" tone="accent" onPress={() => void Linking.openURL(`mailto:${biz.email}`)}>{biz.email}</AppText> : null}
        {biz.website ? <AppText variant="small" tone="accent" onPress={() => void Linking.openURL(biz.website as string)}>Website</AppText> : null}
      </View>
      <Meta>Submitted {when(biz.created_at)}</Meta>
      <ToggleRow label="Also mark as verified" note="Only if you confirmed it is a real, operating business" value={verify} onChange={setVerify} />
      <Actions>
        <ReasonAction label="Publish" variant="primary" icon="checkmark-circle-outline" placeholder="Called the owner and confirmed…" onSubmit={(note) => decide("published", note)} />
        <ReasonAction label="Reject" variant="danger" icon="close-circle-outline" placeholder="Shown to the owner, who can fix and resend: e.g. add a phone number" onSubmit={(note) => decide("rejected", note)} />
        <Button label="Edit details" size="sm" variant="ghost" icon="create-outline" onPress={() => router.push(`/admin/business?id=${biz.id}` as never)} />
        {biz.status === "submitted" ? <ReasonAction label="Mark reviewing" icon="time-outline" placeholder="Waiting for the owner to reply" onSubmit={(note) => decide("reviewing", note)} /> : null}
      </Actions>
    </Card>
  );
}

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
