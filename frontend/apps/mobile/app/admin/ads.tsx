/**
 * Admin mode → Ads. The business carousel on the home page: add businesses to
 * it, reorder, pause or remove them.
 */
import { useMemo, useState } from "react";
import { View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "../../src/lib/supabase";
import { AppText } from "../../src/components/ui/text";
import { Button } from "../../src/components/ui/button";
import { SearchBar } from "../../src/components/ui/search-bar";
import { staffRows } from "../../src/features/admin/api";
import { Actions, AdminGate, AdminScreen, Card, Empty, Failed, Loading, Meta, Pill, Section, adminStyles } from "../../src/features/admin/ui";
import { useWebAction, YesNo } from "../../src/features/admin/form";

type Slot = { id: string; business_id: string; position: number; is_active: boolean; source?: "staff" | "listing" | null };
type Business = { id: string; name: string; category_label: string; area: string | null };
const KEY = ["admin", "ads"] as const;

export default function AdminAds() {
  return (
    <AdminGate capability="advertising.manage">
      <Ads />
    </AdminGate>
  );
}

function Ads() {
  const data = useQuery({
    queryKey: KEY,
    queryFn: async () => {
      const [slots, businesses] = await Promise.all([
        staffRows<Slot>(supabase().from("business_ad_slots").select("id,business_id,position,is_active,source").order("position").order("created_at").limit(24) as never),
        staffRows<Business>(supabase().from("published_businesses").select("id,name,category_label,area").order("name").limit(1000) as never),
      ]);
      return { slots, businesses };
    },
  });
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const { run, busy } = useWebAction([KEY]);
  const byId = useMemo(() => new Map((data.data?.businesses ?? []).map((b) => [b.id, b])), [data.data]);
  const slots = data.data?.slots ?? [];
  const available = useMemo(() => {
    const used = new Set(slots.map((s) => s.business_id));
    const needle = search.trim().toLowerCase();
    return (data.data?.businesses ?? []).filter((b) => !used.has(b.id) && (!needle || b.name.toLowerCase().includes(needle))).slice(0, 60);
  }, [data.data, slots, search]);
  // The desk's picks are numbered 0, 1, 2, … by the database; paid listings follow them.
  const deskSlots = slots.filter((s) => s.source !== "listing");
  // One call: the database moves the slot to the target number and shifts the other one.
  const move = (slot: Slot, delta: number) => {
    const at = deskSlots.findIndex((s) => s.id === slot.id);
    const target = deskSlots[at + delta];
    if (at < 0 || !target) return;
    void run("ads.update", { business_id: slot.business_id, position: String(target.position), is_active: slot.is_active }, { tag: slot.id, success: "Order saved" });
  };

  return (
    <AdminScreen title="Ads" subtitle="Businesses in the home page carousel" onRefresh={() => data.refetch()}>
      {data.isLoading ? <Loading /> : data.error ? <Failed error={data.error} onRetry={() => void data.refetch()} /> : (
        <>
          <Section title="In the carousel" count={slots.length} note="Shown in this order.">
            {!slots.length ? <Empty title="The carousel is empty" /> : null}
            {slots.map((slot, index) => {
              const biz = byId.get(slot.business_id);
              return (
                <Card key={slot.id}>
                  <View style={adminStyles.wrap}><Pill label={`#${index + 1}`} tone="info" /><Pill label={slot.is_active ? "Showing" : "Paused"} tone={slot.is_active ? "success" : "neutral"} />{slot.source === "listing" ? <Pill label="Paid listing" tone="info" /> : null}</View>
                  <AppText variant="subtitle">{biz?.name ?? "Business no longer published"}</AppText>
                  {biz ? <Meta>{biz.category_label}{biz.area ? ` · ${biz.area}` : ""}</Meta> : null}
                  <Actions>
                    {slot.source === "listing" ? null : <>
                      <Button label="Up" size="sm" variant="ghost" icon="arrow-up" disabled={deskSlots[0]?.id === slot.id || Boolean(busy)} onPress={() => move(slot, -1)} />
                      <Button label="Down" size="sm" variant="ghost" icon="arrow-down" disabled={deskSlots[deskSlots.length - 1]?.id === slot.id || Boolean(busy)} onPress={() => move(slot, 1)} />
                    </>}
                    <Button label={slot.is_active ? "Pause" : "Show"} size="sm" variant="secondary" loading={busy === `${slot.id}t`} disabled={Boolean(busy)} onPress={() => void run("ads.update", { business_id: slot.business_id, position: String(slot.position), is_active: !slot.is_active }, { tag: `${slot.id}t` })} />
                    <Button label="Remove" size="sm" variant="ghost" icon="trash-outline" loading={busy === `${slot.id}r`} disabled={Boolean(busy)} onPress={() => void run("ads.remove", { slot_id: slot.id }, { tag: `${slot.id}r`, success: "Removed from the carousel" })} />
                  </Actions>
                </Card>
              );
            })}
          </Section>
          <Section title="Add businesses" note="Tick up to 12, then add them together.">
            <SearchBar value={search} onChangeText={setSearch} placeholder="Search published businesses" />
            <Card>
              {available.map((b) => (
                <YesNo key={b.id} label={b.name} note={`${b.category_label}${b.area ? ` · ${b.area}` : ""}`} value={picked.includes(b.id)} onChange={(on) => setPicked((p) => (on ? [...p, b.id].slice(0, 12) : p.filter((id) => id !== b.id)))} />
              ))}
              {!available.length ? <Empty title="No business matches" /> : null}
            </Card>
            <Button label={picked.length ? `Add ${picked.length} to the carousel` : "Add to the carousel"} icon="add" disabled={!picked.length || Boolean(busy)} loading={busy === "assign"} onPress={() => void run("ads.assign", { featured: picked }, { tag: "assign", success: "Added to the carousel" }).then((r) => { if (r) setPicked([]); })} />
          </Section>
        </>
      )}
    </AdminScreen>
  );
}

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
