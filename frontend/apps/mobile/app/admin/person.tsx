/**
 * Admin mode → Person editor (Who is Who). ?id=<person> edits a record; empty
 * adds one. Details and portrait, publication state, sources, offices held and
 * the Verified mark, each saved with the website's own action.
 */
import { useEffect, useState } from "react";
import { File } from "expo-file-system";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "../../src/lib/supabase";
import { publicMediaUrl } from "../../src/lib/media";
import { AppText } from "../../src/components/ui/text";
import { Button } from "../../src/components/ui/button";
import { staffRows } from "../../src/features/admin/api";
import { Actions, AdminGate, AdminScreen, Card, DraftRestored, Empty, Failed, Loading, Meta, Pill, ReasonAction, Section } from "../../src/features/admin/ui";
import { useFormDraft } from "../../src/lib/form-drafts";
import { Choice, Field, PhotoField, photoFields, useWebAction, YesNo } from "../../src/features/admin/form";
import type { PickedPhoto } from "../../src/features/admin/web";

type Person = { id: string; full_name: string; preferred_name: string | null; community: string | null; community_note: string | null; biography: string | null; achievements: string | null; is_deceased: boolean; portrait_key: string | null; portrait_alt: string | null; portrait_credit: string | null; status: string; revision: number };
type Source = { id: string; kind: string; citation: string; url: string | null; visibility: string };
type Office = { id: string; title: string; institution: string; term_start: string | null; term_end: string | null; is_current: boolean };
const KEY = ["admin", "people"] as const;
const UUID = /^[0-9a-f-]{36}$/i;
const KINDS = [{ value: "publication", label: "Publication" }, { value: "government_record", label: "Government record" }, { value: "document", label: "Document" }, { value: "interview", label: "Interview" }, { value: "family_record", label: "Family record" }] as const;
type Kind = (typeof KINDS)[number]["value"];

function stillOnPhone(photo: PickedPhoto | null | undefined): PickedPhoto | null {
  try { return photo?.uri && new File(photo.uri).exists ? photo : null; } catch { return null; }
}

export default function AdminPerson() {
  return (
    <AdminGate capability="people.manage">
      <PersonEditor />
    </AdminGate>
  );
}

function PersonEditor() {
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string }>();
  const id = typeof params.id === "string" && UUID.test(params.id) ? params.id : null;
  const data = useQuery({
    queryKey: [...KEY, "person", id],
    enabled: Boolean(id),
    queryFn: async () => {
      const db = supabase();
      const [people, sources, offices, verification] = await Promise.all([
        staffRows<Person>(db.from("people").select("id,full_name,preferred_name,community,community_note,biography,achievements,is_deceased,portrait_key,portrait_alt,portrait_credit,status,revision").eq("id", id).limit(1) as never),
        staffRows<Source>(db.from("people_sources").select("id,kind,citation,url,visibility").eq("person_id", id).limit(100) as never),
        staffRows<Office>(db.from("people_offices").select("id,title,institution,term_start,term_end,is_current").eq("person_id", id).limit(100) as never),
        staffRows<{ person_id: string; note: string | null; verified_at: string }>(db.from("people_verifications").select("person_id,note,verified_at").eq("person_id", id).limit(1) as never),
      ]);
      return { person: people[0] ?? null, sources, offices, verified: verification[0] ?? null };
    },
  });
  const person = data.data?.person ?? null;
  const [f, setF] = useState({ full_name: "", preferred_name: "", community: "", community_note: "", biography: "", achievements: "", portrait_alt: "", portrait_credit: "" });
  const [deceased, setDeceased] = useState(false);
  const [portrait, setPortrait] = useState<PickedPhoto | null>(null);
  const [status, setStatus] = useState("draft");
  const [loaded, setLoaded] = useState<string | null>(null);
  const [source, setSource] = useState<{ kind: Kind; citation: string; url: string; visibility: "public" | "staff" }>({ kind: "publication", citation: "", url: "", visibility: "public" });
  const [office, setOffice] = useState({ title: "", institution: "", term_start: "", term_end: "", current: false });
  const [verifySource, setVerifySource] = useState("");
  useEffect(() => {
    if (!person) return;
    const ref = `${person.id}:${person.revision}`;
    if (ref === loaded) return;
    setF({ full_name: person.full_name, preferred_name: person.preferred_name ?? "", community: person.community ?? "", community_note: person.community_note ?? "", biography: person.biography ?? "", achievements: person.achievements ?? "", portrait_alt: person.portrait_alt ?? "", portrait_credit: person.portrait_credit ?? "" });
    setDeceased(person.is_deceased); setStatus(person.status); setPortrait(null); setLoaded(ref);
  }, [person, loaded]);
  const { run, busy } = useWebAction([KEY]);
  // Unsaved details survive leaving the app; restored once the saved record is in the form.
  const draft = useFormDraft(`admin-person:${id ?? "new"}`, { f, deceased, portrait }, (saved) => {
    setF((s) => ({ ...s, ...saved.f })); setDeceased(Boolean(saved.deceased)); setPortrait(stillOnPhone(saved.portrait));
  }, { ready: !id || loaded !== null, hasContent: (v) => Boolean(v.portrait) || Object.values(v.f).some((text) => Boolean(text.trim())) });
  const set = (key: keyof typeof f) => (value: string) => setF((s) => ({ ...s, [key]: value }));
  const refetch = async (result: unknown) => { if (result) await data.refetch(); };

  if (id && data.isLoading) return <AdminScreen title="Person"><Loading /></AdminScreen>;
  if (id && data.error) return <AdminScreen title="Person"><Failed error={data.error} onRetry={() => void data.refetch()} /></AdminScreen>;
  if (id && !person) return <AdminScreen title="Person"><Empty icon="trash-outline" title="This record no longer exists" /></AdminScreen>;

  const problem = f.full_name.trim().length < 2 ? "Write the person's full name." : portrait && f.portrait_alt.trim().length < 3 ? "Describe the portrait (3+ characters) for screen readers." : null;
  const save = async () => {
    const result = await run("people.save", async () => ({
      ...(person ? { id: person.id, revision: String(person.revision) } : { revision: "0" }),
      ...Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.trim()])),
      is_deceased: deceased,
      portrait_key: person?.portrait_key ?? "",
      ...(await photoFields("portrait_file", portrait)),
    }), { tag: "save" });
    if (result) draft.clear();
    if (result && !person) router.back();
    else await refetch(result);
  };
  const sources = data.data?.sources ?? [];

  return (
    <AdminScreen title={person ? person.full_name : "Add a person"} subtitle="Who is Who" onRefresh={person ? () => data.refetch() : undefined}>
      {person ? <Pill label={data.data?.verified ? "Verified" : "Not verified"} tone={data.data?.verified ? "success" : "neutral"} icon={data.data?.verified ? "checkmark-circle" : undefined} /> : null}
      {draft.restored ? <DraftRestored onDiscard={draft.discard} /> : null}
      <Section title="Details">
        <Card>
          <Field label="Full name" value={f.full_name} onChangeText={set("full_name")} maxLength={160} />
          <Field label="Known as (optional)" value={f.preferred_name} onChangeText={set("preferred_name")} maxLength={160} />
          <Choice label="Community" value={f.community} onChange={set("community")} options={[{ value: "", label: "Not recorded" }, { value: "eko_epe", label: "Eko Epe" }, { value: "ijebu_epe", label: "Ijebu Epe" }, { value: "other", label: "Other" }]} />
          <Field label="Community note (optional)" value={f.community_note} onChangeText={set("community_note")} maxLength={500} />
          <Field label="Biography" value={f.biography} onChangeText={set("biography")} multiline maxLength={20000} style={{ minHeight: 140 }} />
          <Field label="Achievements" hint="One per line." value={f.achievements} onChangeText={set("achievements")} multiline maxLength={10000} />
          <YesNo label="Has passed away" value={deceased} onChange={setDeceased} />
        </Card>
      </Section>
      <Section title="Portrait">
        <Card>
          <PhotoField label="Portrait" photo={portrait} currentUrl={person?.portrait_key ? publicMediaUrl(person.portrait_key) : null} onChange={setPortrait} />
          <Field label="Describe the photo" value={f.portrait_alt} onChangeText={set("portrait_alt")} maxLength={300} />
          <Field label="Photo credit" value={f.portrait_credit} onChangeText={set("portrait_credit")} maxLength={300} />
        </Card>
      </Section>
      {problem ? <Meta>{problem}</Meta> : null}
      <Button label={person ? "Save changes" : "Add person"} icon="save-outline" fullWidth loading={busy === "save"} disabled={Boolean(problem) || Boolean(busy)} onPress={() => void save()} />

      {person ? (
        <>
          <Section title="Who can see it">
            <Card>
              <Choice label="State" value={status} onChange={setStatus} options={[{ value: "draft", label: "Draft" }, { value: "review", label: "In review" }, { value: "published", label: "Published" }, { value: "withdrawn", label: "Withdrawn" }]} />
              <Button label="Change state" size="sm" variant="secondary" loading={busy === "status"} disabled={Boolean(busy) || status === person.status} onPress={() => void run("people.status", { person_id: person.id, revision: String(person.revision), status }, { tag: "status", success: "State changed" }).then(refetch)} />
            </Card>
          </Section>

          <Section title="Sources" count={sources.length} note="Public sources are listed on the profile; staff-only ones are not.">
            <Card>
              {sources.map((s) => (
                <Card key={s.id}>
                  <AppText variant="small">{s.citation}</AppText>
                  <Meta>{KINDS.find((k) => k.value === s.kind)?.label ?? s.kind}{s.url ? ` · ${s.url}` : ""}</Meta>
                  <Button label={s.visibility === "public" ? "Make staff-only" : "Make public"} size="sm" variant="ghost" disabled={Boolean(busy)} onPress={() => void run("people.source-visibility", { source_id: s.id, visibility: s.visibility === "public" ? "staff" : "public" }, { tag: s.id }).then(refetch)} />
                </Card>
              ))}
              <AppText variant="subtitle">Add a source</AppText>
              <Choice label="Kind" value={source.kind} onChange={(kind) => setSource((s) => ({ ...s, kind }))} options={KINDS} />
              <Field label="Citation" value={source.citation} onChangeText={(citation) => setSource((s) => ({ ...s, citation }))} multiline maxLength={2000} />
              <Field label="Link (https, optional)" value={source.url} onChangeText={(url) => setSource((s) => ({ ...s, url }))} autoCapitalize="none" keyboardType="url" maxLength={2000} />
              <Choice label="Visibility" value={source.visibility} onChange={(visibility) => setSource((s) => ({ ...s, visibility }))} options={[{ value: "public", label: "Public" }, { value: "staff", label: "Staff only" }]} />
              <Button label="Add source" size="sm" loading={busy === "source"} disabled={Boolean(busy) || source.citation.trim().length < 3 || (Boolean(source.url.trim()) && !/^https:\/\//.test(source.url.trim()))} onPress={() => void run("people.source", { person_id: person.id, ...source }, { tag: "source", success: "Source added" }).then(async (r) => { if (r) setSource((s) => ({ ...s, citation: "", url: "" })); await refetch(r); })} />
            </Card>
          </Section>

          <Section title="Offices held" count={data.data?.offices.length ?? 0}>
            <Card>
              {data.data?.offices.map((o) => <Meta key={o.id}>{o.title}, {o.institution}{o.term_start ? ` (${o.term_start}–${o.is_current ? "now" : o.term_end ?? ""})` : o.is_current ? " (current)" : ""}</Meta>)}
              <Field label="Title" value={office.title} onChangeText={(title) => setOffice((s) => ({ ...s, title }))} maxLength={200} placeholder="Chairman" />
              <Field label="Institution" value={office.institution} onChangeText={(institution) => setOffice((s) => ({ ...s, institution }))} maxLength={200} placeholder="Epe Local Government" />
              <Field label="Start (YYYY-MM-DD, optional)" value={office.term_start} onChangeText={(term_start) => setOffice((s) => ({ ...s, term_start }))} keyboardType="numbers-and-punctuation" maxLength={10} />
              <Field label="End (YYYY-MM-DD, optional)" value={office.term_end} onChangeText={(term_end) => setOffice((s) => ({ ...s, term_end }))} keyboardType="numbers-and-punctuation" maxLength={10} />
              <YesNo label="Holds it now" value={office.current} onChange={(current) => setOffice((s) => ({ ...s, current }))} />
              <Button label="Add office" size="sm" loading={busy === "office"} disabled={Boolean(busy) || office.title.trim().length < 2 || office.institution.trim().length < 2} onPress={() => void run("people.office", { person_id: person.id, title: office.title.trim(), institution: office.institution.trim(), term_start: office.term_start.trim(), term_end: office.term_end.trim(), is_current: office.current }, { tag: "office", success: "Office added" }).then(async (r) => { if (r) setOffice({ title: "", institution: "", term_start: "", term_end: "", current: false }); await refetch(r); })} />
            </Card>
          </Section>

          <Section title="Verified mark" note="Only after checking the record against a source.">
            <Card>
              {data.data?.verified ? (
                <>
                  <Meta>Verified {new Date(data.data.verified.verified_at).toLocaleDateString()}{data.data.verified.note ? `: ${data.data.verified.note}` : ""}</Meta>
                  <ReasonAction label="Remove Verified" variant="danger" minLength={3} placeholder="Source withdrawn" onSubmit={async (reason) => { await refetch(await run("people.unverify", { person_id: person.id, reason }, { rethrow: true, success: "Verified mark removed" })); }} />
                </>
              ) : sources.length ? (
                <>
                  <Choice label="Checked against" value={verifySource} onChange={setVerifySource} options={sources.map((s) => ({ value: s.id, label: s.citation.slice(0, 40) }))} />
                  <Actions>
                    <ReasonAction label="Verify" variant="primary" minLength={10} placeholder="Checked the 2019 gazette entry" onSubmit={async (note) => {
                      if (!verifySource) throw new Error("Choose the source you checked first.");
                      await refetch(await run("people.verify", { person_id: person.id, source_id: verifySource, note }, { rethrow: true, success: "Marked as verified" }));
                    }} />
                  </Actions>
                </>
              ) : <Meta>Add a source first.</Meta>}
            </Card>
          </Section>
        </>
      ) : null}
    </AdminScreen>
  );
}

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
