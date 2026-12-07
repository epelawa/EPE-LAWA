/**
 * Admin mode → Who is Who. Every person record with its state, reader
 * corrections to accept or reject, and "Add a person". Tap a record to edit it.
 */
import { useMemo, useState } from "react";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "../../src/lib/supabase";
import { AppText } from "../../src/components/ui/text";
import { Button } from "../../src/components/ui/button";
import { SearchBar } from "../../src/components/ui/search-bar";
import { staffRows } from "../../src/features/admin/api";
import { Actions, AdminGate, AdminScreen, Card, Empty, Failed, Loading, Meta, Pill, Section, Segmented, adminStyles, when } from "../../src/features/admin/ui";
import { RowLink, useWebAction } from "../../src/features/admin/form";
import { View } from "react-native";

type Person = { id: string; full_name: string; community: string | null; status: string; published_at: string | null };
type Correction = { id: string; person_id: string; claim: string; evidence: string | null; created_at: string };
const PEOPLE_KEY = ["admin", "people"] as const;
const STATUS: Record<string, { label: string; tone: "success" | "warning" | "neutral" | "danger" | "info" }> = {
  published: { label: "Published", tone: "success" }, review: { label: "In review", tone: "info" }, draft: { label: "Draft", tone: "neutral" }, withdrawn: { label: "Withdrawn", tone: "danger" },
};

export default function AdminPeople() {
  return (
    <AdminGate capability="people.manage">
      <People />
    </AdminGate>
  );
}

function People() {
  const router = useRouter();
  const [tab, setTab] = useState<"records" | "corrections">("records");
  const [search, setSearch] = useState("");
  const people = useQuery({
    queryKey: [...PEOPLE_KEY, "list"],
    queryFn: () => staffRows<Person>(supabase().from("people").select("id,full_name,community,status,published_at").order("full_name").limit(1000) as never),
  });
  const corrections = useQuery({
    queryKey: [...PEOPLE_KEY, "corrections"],
    queryFn: () => staffRows<Correction>(supabase().from("people_corrections").select("id,person_id,claim,evidence,created_at").eq("state", "open").order("created_at").limit(100) as never),
  });
  const names = useMemo(() => new Map((people.data ?? []).map((p) => [p.id, p.full_name])), [people.data]);
  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return (people.data ?? []).filter((p) => !needle || p.full_name.toLowerCase().includes(needle) || (p.community ?? "").toLowerCase().includes(needle));
  }, [people.data, search]);
  const { run, busy } = useWebAction([PEOPLE_KEY]);

  return (
    <AdminScreen title="Who is Who" subtitle="Notable people of Epe" onRefresh={() => Promise.all([people.refetch(), corrections.refetch()])} right={<Button label="Add" size="sm" variant="inverse" icon="add" onPress={() => router.push("/admin/person" as never)} />}>
      <Segmented swipe value={tab} onChange={setTab} options={[{ value: "records", label: "People", count: people.data?.length }, { value: "corrections", label: "Corrections", count: corrections.data?.length }]} />
      {tab === "records" ? (
        people.isLoading ? <Loading /> : people.error ? <Failed error={people.error} onRetry={() => void people.refetch()} /> : (
          <Section title="Records" count={rows.length}>
            <SearchBar value={search} onChangeText={setSearch} placeholder="Search by name or community" />
            <Card>
              {!rows.length ? <Empty title="No one matches" /> : null}
              {rows.map((p) => {
                const s = STATUS[p.status] ?? STATUS.draft;
                return <RowLink key={p.id} title={p.full_name} note={p.community ?? undefined} right={<Pill label={s.label} tone={s.tone} />} onPress={() => router.push(`/admin/person?id=${p.id}` as never)} />;
              })}
            </Card>
          </Section>
        )
      ) : (
        corrections.isLoading ? <Loading /> : corrections.error ? <Failed error={corrections.error} onRetry={() => void corrections.refetch()} /> : (
          <Section title="Reader corrections" count={corrections.data?.length ?? 0} note="Accepting records the claim; edit the person to change the text.">
            {!corrections.data?.length ? <Empty title="No corrections waiting" /> : null}
            {corrections.data?.map((c) => (
              <Card key={c.id}>
                <Pill label={names.get(c.person_id) ?? "Person"} tone="info" icon="person-outline" />
                <View style={adminStyles.quote}><AppText variant="body">{c.claim}</AppText></View>
                {c.evidence ? <Meta>Evidence: {c.evidence}</Meta> : null}
                <Meta>{when(c.created_at)}</Meta>
                <Actions>
                  <Button label="Edit person" size="sm" variant="secondary" icon="create-outline" onPress={() => router.push(`/admin/person?id=${c.person_id}` as never)} />
                  <Button label="Accept" size="sm" loading={busy === `${c.id}a`} disabled={Boolean(busy)} onPress={() => void run("people.correction", { correction_id: c.id, state: "accepted" }, { tag: `${c.id}a`, success: "Correction accepted" })} />
                  <Button label="Reject" size="sm" variant="ghost" loading={busy === `${c.id}r`} disabled={Boolean(busy)} onPress={() => void run("people.correction", { correction_id: c.id, state: "rejected" }, { tag: `${c.id}r`, success: "Correction rejected" })} />
                </Actions>
              </Card>
            ))}
          </Section>
        )
      )}
    </AdminScreen>
  );
}

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
