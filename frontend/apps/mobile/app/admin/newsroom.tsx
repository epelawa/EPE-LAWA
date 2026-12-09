/**
 * Admin mode → Newsroom. Every story with its state; tap one to edit, correct,
 * publish, unpublish, mark breaking or delete it. "New story" opens the editor.
 */
import { useMemo, useState } from "react";
import { View } from "react-native";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { NewsCleanup } from "../../src/features/admin/news-cleanup";
import { supabase } from "../../src/lib/supabase";
import { Button } from "../../src/components/ui/button";
import { SearchBar } from "../../src/components/ui/search-bar";
import { staffRows } from "../../src/features/admin/api";
import { can, useAdminMode } from "../../src/features/admin/mode";
import { AdminGate, AdminScreen, Card, Empty, Failed, Loading, Pill, Section, Segmented, when } from "../../src/features/admin/ui";
import { RowLink } from "../../src/features/admin/form";

type Row = {
  id: string;
  slug: string;
  revision: number;
  current_version_id: string | null;
  published_version_id: string | null;
  published_at: string | null;
  updated_at: string;
  is_breaking: boolean;
  current_version: { title: string; state: string } | null;
};

const NEWSROOM_KEY = ["admin", "newsroom"] as const;

type Filter = "all" | "live" | "drafts";

export default function AdminNewsroom() {
  return (
    <AdminGate>
      <Newsroom />
    </AdminGate>
  );
}

function stateOf(row: Row): { label: string; tone: "success" | "warning" | "neutral" | "info" } {
  if (row.published_version_id && row.published_version_id === row.current_version_id) return { label: "Live", tone: "success" };
  if (row.published_version_id) return { label: "Live · changes not published", tone: "warning" };
  if (row.current_version?.state === "review") return { label: "In review", tone: "info" };
  return { label: "Draft", tone: "neutral" };
}

function Newsroom() {
  const router = useRouter();
  const capabilities = useAdminMode((s) => s.capabilities);
  const allowed = ["article.create", "article.review", "article.publish", "article.unpublish"].some((c) => can(capabilities, c as never));
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const stories = useQuery({
    queryKey: [...NEWSROOM_KEY, "list"],
    queryFn: () => staffRows<Row>(supabase().from("articles").select("id,slug,revision,current_version_id,published_version_id,published_at,updated_at,is_breaking,current_version:current_version_id(title,state)").order("updated_at", { ascending: false }).limit(300) as never),
    enabled: allowed,
  });
  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return (stories.data ?? []).filter((row) => {
      if (filter === "live" && !row.published_version_id) return false;
      if (filter === "drafts" && row.published_version_id === row.current_version_id && row.published_version_id) return false;
      return !needle || (row.current_version?.title ?? row.slug).toLowerCase().includes(needle);
    });
  }, [stories.data, filter, search]);

  if (!allowed) return <AdminScreen title="Newsroom"><Empty icon="lock-closed-outline" title="Not part of your role" note="The Newsroom needs a writing, review or publishing role." /></AdminScreen>;

  return (
    <AdminScreen
      title="Newsroom"
      subtitle="Write, correct and publish stories"
      onRefresh={() => stories.refetch()}
      right={can(capabilities, "article.create") ? <Button label="New story" size="sm" variant="inverse" icon="add" onPress={() => router.push("/admin/story" as never)} /> : undefined}
    >
      {can(capabilities, "article.publish") ? <NewsCleanup fullAdmin={capabilities["admin.access"] === true} onDone={() => void stories.refetch()} /> : null}
      <SearchBar value={search} onChangeText={setSearch} placeholder="Search headlines" />
      <Segmented swipe value={filter} onChange={setFilter} options={[{ value: "all", label: "All" }, { value: "live", label: "Live" }, { value: "drafts", label: "Drafts & changes" }]} />
      {stories.isLoading ? <Loading /> : stories.error ? <Failed error={stories.error} onRetry={() => void stories.refetch()} /> : (
        <Section title="Stories" count={rows.length}>
          {!rows.length ? <Empty icon="newspaper-outline" title={search ? "No headline matches" : "No stories here yet"} /> : null}
          <Card>
            {rows.map((row) => {
              const state = stateOf(row);
              return (
                <RowLink
                  key={row.id}
                  title={row.current_version?.title ?? row.slug}
                  note={`${row.published_at ? `Published ${when(row.published_at)}` : `Updated ${when(row.updated_at)}`}`}
                  right={<View style={{ alignItems: "flex-end", gap: 4 }}><Pill label={state.label} tone={state.tone} />{row.is_breaking ? <Pill label="Breaking" tone="live" /> : null}</View>}
                  onPress={() => router.push(`/admin/story?id=${row.id}` as never)}
                />
              );
            })}
          </Card>
        </Section>
      )}
    </AdminScreen>
  );
}

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
