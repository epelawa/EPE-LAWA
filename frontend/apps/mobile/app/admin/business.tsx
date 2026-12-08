/**
 * Admin mode → Business editor. ?id=<business> edits a listing (any status);
 * without an id it adds a new published listing. Uses the website's own
 * business editor actions, so the checks and the logo storage are the same.
 */
import { useEffect, useState } from "react";
import { File } from "expo-file-system";
import { View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "../../src/lib/supabase";
import { publicMediaUrl } from "../../src/lib/media";
import { AppText } from "../../src/components/ui/text";
import { Button } from "../../src/components/ui/button";
import { confirmDialog } from "../../src/components/ui/dialog";
import { staffRows } from "../../src/features/admin/api";
import { Actions, AdminGate, AdminScreen, Card, DraftRestored, Empty, Failed, Loading, Meta, Pill, ReasonAction, Section } from "../../src/features/admin/ui";
import { useFormDraft } from "../../src/lib/form-drafts";
import { Choice, Field, PhotoField, photoFields, useWebAction } from "../../src/features/admin/form";
import type { PickedPhoto } from "../../src/features/admin/web";

type Business = {
  id: string; slug: string; name: string; category_id: string; description: string | null; area: string | null; address: string | null;
  landmark: string | null; phone: string | null; whatsapp: string | null; email: string | null; website: string | null;
  logo_key: string | null; hours: Record<string, string> | null; status: string;
};

const KEY = ["admin", "business-editor"] as const;
const UUID = /^[0-9a-f-]{36}$/i;
const PHONE = /^\+?[0-9][0-9 ()-]{6,19}$/;
const DAYS = [["monday", "Mon"], ["tuesday", "Tue"], ["wednesday", "Wed"], ["thursday", "Thu"], ["friday", "Fri"], ["saturday", "Sat"], ["sunday", "Sun"]] as const;
const RANGE = /^\d{1,2}:\d{2}\s*[-–—]\s*\d{1,2}:\d{2}$/;

function stillOnPhone(photo: PickedPhoto | null | undefined): PickedPhoto | null {
  try { return photo?.uri && new File(photo.uri).exists ? photo : null; } catch { return null; }
}

export default function AdminBusinessEditor() {
  return (
    <AdminGate capability="business.review">
      <Editor />
    </AdminGate>
  );
}

function Editor() {
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string; edit?: string }>();
  const id = typeof params.id === "string" && UUID.test(params.id) ? params.id : null;
  const data = useQuery({
    queryKey: [...KEY, id],
    queryFn: async () => {
      const [rows, categories, verified] = await Promise.all([
        id ? staffRows<Business>(supabase().from("businesses").select("id,slug,name,category_id,description,area,address,landmark,phone,whatsapp,email,website,logo_key,hours,status").eq("id", id).limit(1) as never) : Promise.resolve([] as Business[]),
        staffRows<{ id: string; label: string }>(supabase().from("business_categories").select("id,label").eq("is_active", true).order("label").limit(100) as never),
        id ? staffRows<{ id: string; is_verified: boolean }>(supabase().from("published_businesses").select("id,is_verified").eq("id", id).limit(1) as never) : Promise.resolve([] as Array<{ id: string; is_verified: boolean }>),
      ]);
      return { business: rows[0] ?? null, categories, verified: verified[0]?.is_verified ?? false };
    },
  });
  const biz = data.data?.business ?? null;
  const [form, setForm] = useState({ name: "", category_id: "", description: "", area: "", address: "", landmark: "", phone: "", whatsapp: "", email: "", website: "" });
  const [hours, setHours] = useState<Record<string, string>>({});
  const [logo, setLogo] = useState<PickedPhoto | null>(null);
  const [days, setDays] = useState<"7" | "14" | "30">("7");
  const [loaded, setLoaded] = useState<string | null>(null);
  useEffect(() => {
    if (!data.data) return;
    const ref = biz ? `${biz.id}:${JSON.stringify(biz).length}` : "new";
    if (ref === loaded) return;
    if (biz) {
      setForm({ name: biz.name, category_id: biz.category_id, description: biz.description ?? "", area: biz.area ?? "", address: biz.address ?? "", landmark: biz.landmark ?? "", phone: biz.phone ?? "", whatsapp: biz.whatsapp ?? "", email: biz.email ?? "", website: biz.website ?? "" });
      setHours(biz.hours ?? {});
    } else if (data.data.categories[0]) {
      setForm((f) => ({ ...f, category_id: f.category_id || data.data!.categories[0].id }));
    }
    setLogo(null);
    setLoaded(ref);
  }, [data.data, biz, loaded]);
  // New listings open the review screen (owner, photos, plan, payment, decision); "Edit listing details" comes back here.
  useEffect(() => {
    if (biz && params.edit !== "1" && (biz.status === "submitted" || biz.status === "reviewing")) router.replace({ pathname: "/admin/listing-review", params: { id: biz.id } });
  }, [biz, params.edit, router]);
  const { run, busy } = useWebAction([KEY, ["admin", "biz-listings"], ["admin", "biz-directory"]]);
  const set = (key: keyof typeof form) => (value: string) => setForm((f) => ({ ...f, [key]: value }));
  // Unsaved details survive leaving the app; restored once the saved listing is in the form.
  const draft = useFormDraft(`admin-business:${id ?? "new"}`, { form, hours, logo }, (saved) => {
    setForm((f) => ({ ...f, ...saved.form })); setHours(saved.hours ?? {}); setLogo(stillOnPhone(saved.logo));
  }, { ready: loaded !== null, hasContent: (v) => Boolean(v.logo) || Object.entries(v.form).some(([k, text]) => k !== "category_id" && Boolean(text.trim())) || Object.values(v.hours).some((r) => Boolean(r.trim())) });

  if (data.isLoading) return <AdminScreen title="Business"><Loading /></AdminScreen>;
  if (data.error) return <AdminScreen title="Business"><Failed error={data.error} onRetry={() => void data.refetch()} /></AdminScreen>;
  if (id && !biz) return <AdminScreen title="Business"><Empty icon="trash-outline" title="This listing no longer exists" /></AdminScreen>;

  const badHours = Object.entries(hours).some(([, range]) => range.trim() && !RANGE.test(range.trim()));
  const problem = form.name.trim().length < 2 ? "Give the business a name." : !form.category_id ? "Choose a category." :
    (form.phone && !PHONE.test(form.phone.trim())) || (form.whatsapp && !PHONE.test(form.whatsapp.trim())) ? "Enter phone numbers with digits, spaces, () or -." :
    form.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.email.trim()) ? "Enter a valid email address." :
    form.website && !/^https:\/\//.test(form.website.trim()) ? "The website must start with https://" :
    badHours ? "Write opening hours like 08:00-18:00, or leave the day empty when closed." : null;

  const save = async () => {
    const cleanHours = Object.fromEntries(Object.entries(hours).map(([day, range]) => [day, range.trim()]).filter(([, range]) => range));
    const fields = async () => ({
      ...Object.fromEntries(Object.entries(form).map(([k, v]) => [k, v.trim()])),
      hours_json: JSON.stringify(cleanHours),
      // An empty logo link keeps the current logo (the database keeps it when none is sent).
      ...(biz ? { business_id: biz.id, logo_url: "" } : {}),
      ...(await photoFields("logo_file", logo)),
    });
    const result = await run(biz ? "business.update" : "business.create", fields, { tag: "save" });
    if (result) draft.clear();
    if (result && !biz) router.back();
    else if (result) await data.refetch();
  };

  return (
    <AdminScreen title={biz ? "Edit listing" : "Add a listing"} subtitle={biz ? biz.name : "Added straight to the public directory"} onRefresh={() => data.refetch()}>
      {biz ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          <Pill label={biz.status === "published" ? "Published" : biz.status === "rejected" ? "Rejected" : biz.status === "reviewing" ? "Reviewing" : "New"} tone={biz.status === "published" ? "success" : biz.status === "rejected" ? "danger" : "warning"} />
          {data.data?.verified ? <Pill label="Verified" tone="info" icon="checkmark-circle" /> : null}
        </View>
      ) : null}
      {draft.restored ? <DraftRestored onDiscard={draft.discard} /> : null}
      <Section title="Details">
        <Card>
          <Field label="Business name" value={form.name} onChangeText={set("name")} maxLength={160} />
          <Choice label="Category" value={form.category_id} onChange={set("category_id")} options={(data.data?.categories ?? []).map((c) => ({ value: c.id, label: c.label }))} />
          <Field label="Description" value={form.description} onChangeText={set("description")} multiline maxLength={4000} />
          <PhotoField label="Logo" note="Square pictures look best." photo={logo} currentUrl={biz?.logo_key ? publicMediaUrl(biz.logo_key) : null} onChange={setLogo} />
        </Card>
      </Section>
      <Section title="Where">
        <Card>
          <Field label="Area" value={form.area} onChangeText={set("area")} maxLength={160} placeholder="Oke-Balogun" />
          <Field label="Address" value={form.address} onChangeText={set("address")} maxLength={300} />
          <Field label="Landmark" value={form.landmark} onChangeText={set("landmark")} maxLength={200} placeholder="Opposite the central mosque" />
        </Card>
      </Section>
      <Section title="Contact">
        <Card>
          <Field label="Phone" value={form.phone} onChangeText={set("phone")} keyboardType="phone-pad" maxLength={20} />
          <Field label="WhatsApp" value={form.whatsapp} onChangeText={set("whatsapp")} keyboardType="phone-pad" maxLength={20} />
          <Field label="Email" value={form.email} onChangeText={set("email")} keyboardType="email-address" autoCapitalize="none" maxLength={200} />
          <Field label="Website (https)" value={form.website} onChangeText={set("website")} keyboardType="url" autoCapitalize="none" maxLength={500} />
        </Card>
      </Section>
      <Section title="Opening hours" note="24-hour clock, like 08:00-18:00. Leave a day empty when closed.">
        <Card>
          {DAYS.map(([day, label]) => (
            <Field key={day} label={label} value={hours[day] ?? ""} onChangeText={(value) => setHours((h) => ({ ...h, [day]: value }))} placeholder="Closed" maxLength={13} keyboardType="numbers-and-punctuation" error={hours[day]?.trim() && !RANGE.test(hours[day].trim()) ? "Use the form 08:00-18:00" : null} />
          ))}
        </Card>
      </Section>
      {problem ? <Meta>{problem}</Meta> : null}
      <Button label={biz ? "Save listing" : "Add listing"} icon="save-outline" fullWidth loading={busy === "save"} disabled={Boolean(problem) || Boolean(busy)} onPress={() => void save()} />

      {biz && biz.status === "published" ? (
        <Section title="On the directory">
          <Card>
            <Actions>
              <Button label={data.data?.verified ? "Remove Verified badge" : "Mark as verified"} size="sm" variant="secondary" icon="checkmark-circle-outline" loading={busy === "verify"} disabled={Boolean(busy)} onPress={() => void run("business.verify", { business_id: biz.id, verified: data.data?.verified ? "no" : "yes" }, { tag: "verify" }).then(() => data.refetch())} />
            </Actions>
            <Choice label="Feature on the home page for" value={days} onChange={setDays} options={[{ value: "7", label: "7 days" }, { value: "14", label: "14 days" }, { value: "30", label: "30 days" }]} />
            <Button label="Feature this business" size="sm" icon="star-outline" loading={busy === "feature"} disabled={Boolean(busy)} onPress={() => void run("business.feature", { business_id: biz.id, days }, { tag: "feature", success: "Featured on the home page" })} />
          </Card>
        </Section>
      ) : null}

      {biz ? (
        <Section title="Delete">
          <Card tone="danger">
            <AppText variant="small" tone="muted">Removes the listing, its reviews and claims for good.</AppText>
            <ReasonAction label="Delete listing" variant="danger" icon="trash-outline" placeholder="Closed down / duplicate of another listing" onSubmit={async (reason) => {
              const ok = await confirmDialog({ title: `Delete ${biz.name}?`, message: "This cannot be undone.", confirmLabel: "Delete", destructive: true, icon: "trash-outline" });
              if (!ok) return;
              const result = await run("business.delete", { business_id: biz.id, reason }, { tag: "delete" });
              if (result) router.back();
            }} />
          </Card>
        </Section>
      ) : null}
    </AdminScreen>
  );
}

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
