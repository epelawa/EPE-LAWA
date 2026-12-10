/**
 * Admin mode → AI desk (owner and Super admins): the website's AI Scheduler and
 * AI processes on the phone.
 *
 * - Run now: start any AI job, re-edit earlier AI stories, and follow a run live.
 * - Keys: paste a provider's free API key (checked, encrypted on the server and
 *   never shown again), remove it, or switch a gateway off and on.
 * - Models: the ordered models each job tries.
 * - Schedules: when each job runs by itself, autopilot, working hours, the news
 *   schedule, limits and what the AI may do.
 * - Needs you: what the AI handed to a person — approve a drafted reply or mark
 *   it handled.
 *
 * Every save runs the website's own action (POST /api/mobile/admin, "web.run"),
 * so the checks, audit and wording are the website's.
 */
import { useEffect, useMemo, useState } from "react";
import { Linking, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, spacing } from "../../src/theme";
import { AppText } from "../../src/components/ui/text";
import { Button } from "../../src/components/ui/button";
import { Chip } from "../../src/components/ui/chip";
import { Sheet } from "../../src/components/ui/sheet";
import { confirmDialog, showToast } from "../../src/components/ui/dialog";
import { haptic } from "../../src/lib/haptics";
import { Actions, AdminGate, AdminScreen, Banner, Card, Empty, Failed, Loading, Meta, Pill, ReasonAction, Section, Segmented, ToggleRow, when, type Tone } from "../../src/features/admin/ui";
import { Choice, Field, RowLink, useWebAction, YesNo } from "../../src/features/admin/form";
import { webView, type WebFields } from "../../src/features/admin/web";

type Schedule = { mode: "pass" | "interval" | "times" | "off"; minutes: number; times: string[] };
type Run = { id: string; job: string; manual: boolean; startedAt: string; finishedAt: string | null; status: string; summary: string | null; progress: string | null; live: boolean };
type Escalation = { id: number; runId: string | null; at: string; job: string; action: string; outcome: string; title: string | null; reason: string | null; model: string | null; resourceType: string | null; resourceId: string | null; slug: string | null; subject: string | null; reply: string | null; sources: Array<{ outlet: string; title: string; url: string }> };
type Provider = { id: string; label: string; note: string; keyUrl: string; env: string; off: boolean; configured: boolean; placeholder: boolean; from: "saved" | "env" | null; savedAt: string | null; readable: boolean | null; models: number; modelsError: string | null };
type Limit = { min: number; max: number };
type Desk = {
  settings: {
    autopilot: boolean; scheduleEnabled: boolean; dailyStart: string; dailyStop: string; autoOnAt: string | null; autoOffAt: string | null;
    newsInterval: number; newsTimes: string[]; newsOwed: number; nextNewsAt: string | null; articlesPerRun: number; pushDailyLimit: number; breakingHours: number; breakingMax: number;
    capabilities: Record<string, boolean>; jobSchedules: Record<string, Schedule>; jobModels: Record<string, string[] | undefined>; updatedAt: string | null;
  };
  capabilities: Array<{ key: string; label: string; hint: string }>;
  jobs: Array<{ key: string; label: string }>;
  scheduledJobs: Array<{ key: string; label: string; now: string }>;
  modelJobs: Array<{ key: string; label: string; hint: string }>;
  maxModels: number;
  models: Array<{ id: string; name: string; provider: string; context: number; json: boolean }>;
  modelSource: "live" | "saved" | "none";
  modelError: string | null;
  limits: { news: { interval: Limit; articles: Limit; push: Limit; breakingHours: Limit; breakingMax: Limit }; jobInterval: Limit };
  key: { configured: boolean; reachable: boolean; placeholder: boolean; freeDailyRemaining: number | null; freeDailyLimit: number | null };
  vault: boolean;
  providers: Provider[];
  unrevised: number;
  runs: Run[];
  escalations: Escalation[];
};
type RunDetail = {
  run: Run & { label: string };
  steps: Array<{ at: string | null; text: string }>;
  activity: Escalation[];
  calls: Array<{ id: number; at: string; model: string; ok: boolean; status: number | null; ms: number | null; error: string | null }>;
};

const KEY = ["admin", "ai-desk"] as const;
type Tab = "run" | "keys" | "models" | "schedule" | "review";
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const LAGOS_LOCAL = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})$/;

export default function AdminAiDesk() {
  return (
    <AdminGate capability="admin.access">
      <DeskScreen />
    </AdminGate>
  );
}

function DeskScreen() {
  const [tab, setTab] = useState<Tab>("run");
  const [watching, setWatching] = useState<string | null>(null);
  const desk = useQuery({
    queryKey: KEY,
    queryFn: () => webView<Desk>("view.ai-desk"),
    // While a job runs, its card and the list keep themselves up to date.
    refetchInterval: (query) => (query.state.data?.runs.some((run) => run.live) ? 5000 : false),
  });
  const data = desk.data;
  return (
    <AdminScreen title="AI desk" subtitle="Run now, keys, models and schedules" onRefresh={() => desk.refetch()}>
      {desk.isLoading ? <Loading /> : desk.error || !data ? <Failed error={desk.error} onRetry={() => void desk.refetch()} /> : (
        <>
          <Segmented
            swipe
            value={tab}
            onChange={setTab}
            options={[
              { value: "run", label: "Run now" },
              { value: "keys", label: "Keys" },
              { value: "models", label: "Models" },
              { value: "schedule", label: "Schedules" },
              { value: "review", label: "Needs you", count: data.escalations.length || undefined },
            ]}
          />
          {tab === "run" ? <RunTab data={data} onWatch={setWatching} /> : null}
          {tab === "keys" ? <KeysTab data={data} /> : null}
          {tab === "models" ? <ModelsTab data={data} /> : null}
          {tab === "schedule" ? <ScheduleTab data={data} /> : null}
          {tab === "review" ? <ReviewTab data={data} onWatch={setWatching} /> : null}
        </>
      )}
      <RunSheet id={watching} onClose={() => setWatching(null)} labels={data?.jobs ?? []} />
    </AdminScreen>
  );
}

// ---------------------------------------------------------------- Run now

function statusTone(status: string): Tone {
  return status === "success" ? "success" : status === "failed" ? "danger" : status === "partial" || status === "running" ? "warning" : "neutral";
}

function RunTab({ data, onWatch }: { data: Desk; onWatch: (id: string) => void }) {
  const { run, busy } = useWebAction([KEY]);
  const labels = new Map(data.jobs.map((job) => [job.key, job.label]));
  const start = async (job: string, mode?: "reedit") => {
    const result = await run("ai.run-now", { job, ...(mode ? { mode } : {}) }, { tag: `run-${job}${mode ?? ""}` });
    const runId = (result as { runId?: string } | null)?.runId;
    if (runId) onWatch(runId);
  };
  const flipAutopilot = (next: boolean) => {
    const form = settingsFormFrom(data);
    void run("ai.settings-save", settingsFields({ ...form, autopilot: next, reason: next ? "Autopilot switched on from the app" : "Autopilot switched off from the app" }), { tag: "autopilot", success: next ? "Autopilot is on." : "Autopilot is off." });
  };
  const key = data.key;
  return (
    <>
      <Card>
        <ToggleRow
          label="Autopilot"
          note={data.settings.autopilot ? "On: the AI acts on its own on the schedules below." : "Off: nothing runs by itself; Run now only drafts and recommends."}
          value={data.settings.autopilot}
          onChange={flipAutopilot}
          disabled={busy === "autopilot"}
        />
        <View style={styles.statusRow}>
          <AppText variant="small" style={styles.flex}>OpenRouter</AppText>
          <Pill label={key.placeholder ? "Test key" : !key.configured ? "No key" : !key.reachable ? "Not reachable" : "Connected"} tone={key.placeholder || (key.configured && !key.reachable) ? "warning" : key.configured ? "success" : "danger"} />
        </View>
        {typeof key.freeDailyRemaining === "number" ? <Meta>{key.freeDailyRemaining} of {key.freeDailyLimit ?? "?"} free requests left today. Never billed.</Meta> : <Meta>Free models only. Never billed.</Meta>}
      </Card>

      <Section title="Run a job now" note={data.settings.autopilot ? "Starts straight away and opens a live view of what it is doing." : "Autopilot is off: the job only drafts and recommends; results wait under Needs you."}>
        {data.jobs.map((job) => {
          const active = data.runs.find((entry) => entry.job === job.key && entry.live);
          const last = data.runs.find((entry) => entry.job === job.key && entry.status !== "running");
          return (
            <Card key={job.key}>
              <View style={styles.statusRow}>
                <AppText variant="subtitle" style={styles.flex}>{job.label}</AppText>
                {active ? <Pill label="Running" tone="warning" icon="sync" /> : last ? <Pill label={last.status} tone={statusTone(last.status)} /> : null}
              </View>
              <Meta>{active ? active.progress ?? "Starting…" : last ? `Last run ${when(last.startedAt)}${last.summary ? ` · ${last.summary}` : ""}` : "Not run yet."}</Meta>
              <Actions>
                {active ? (
                  <Button label="Watch live" size="sm" icon="eye-outline" onPress={() => onWatch(active.id)} />
                ) : (
                  <Button label="Run now" size="sm" variant="secondary" icon="play-outline" loading={busy === `run-${job.key}`} disabled={Boolean(busy)} onPress={() => void start(job.key)} />
                )}
                {job.key === "news" && data.unrevised > 0 && !active ? (
                  <Button label={`Re-edit ${data.unrevised} earlier AI ${data.unrevised === 1 ? "story" : "stories"}`} size="sm" variant="ghost" icon="create-outline" loading={busy === "run-newsreedit"} disabled={Boolean(busy)} onPress={() => void start("news", "reedit")} />
                ) : null}
              </Actions>
            </Card>
          );
        })}
      </Section>

      <Section title="Recent runs" count={data.runs.length}>
        {data.runs.length ? (
          <Card>
            {data.runs.map((entry) => (
              <RowLink
                key={entry.id}
                title={`${labels.get(entry.job) ?? entry.job}${entry.manual ? " · Run now" : ""}`}
                note={`${entry.live ? "Running" : entry.status} · ${when(entry.startedAt)}${(entry.live ? entry.progress : entry.summary) ? ` · ${entry.live ? entry.progress : entry.summary}` : ""}`}
                right={<Ionicons name="chevron-forward" size={16} color={colors.silver} />}
                onPress={() => onWatch(entry.id)}
              />
            ))}
          </Card>
        ) : <Empty icon="sparkles-outline" title="No runs yet" note="Runs appear here as soon as a job starts." />}
      </Section>
    </>
  );
}

/** One run with every step, live while it is running (the website's run page). */
function RunSheet({ id, onClose, labels }: { id: string | null; onClose: () => void; labels: Array<{ key: string; label: string }> }) {
  const detail = useQuery({
    queryKey: ["admin", "ai-run", id],
    queryFn: () => webView<RunDetail>("view.ai-run", { id }),
    enabled: Boolean(id),
    refetchInterval: (query) => (query.state.data?.run.live ? 4000 : false),
  });
  const data = detail.data;
  const label = data?.run.label ?? labels.find((job) => job.key === data?.run.job)?.label ?? "AI run";
  const failedCalls = data?.calls.filter((call) => !call.ok).length ?? 0;
  return (
    <Sheet visible={Boolean(id)} onClose={onClose} title={label} subtitle={data ? `${data.run.live ? "Running" : data.run.status} · started ${when(data.run.startedAt)}` : "Loading…"}>
      <ScrollView style={styles.sheetScroll} contentContainerStyle={styles.sheetBody}>
        {detail.isLoading ? <Loading /> : detail.error || !data ? <Failed error={detail.error} onRetry={() => void detail.refetch()} /> : (
          <>
            {data.run.summary ? <Banner tone={statusTone(data.run.status)} text={data.run.summary} /> : null}
            <AppText variant="label" tone="muted">Steps</AppText>
            {data.steps.length ? data.steps.map((step, index) => (
              <View key={index} style={styles.step}>
                <View style={[styles.dot, index === data.steps.length - 1 && data.run.live && styles.dotLive]} />
                <View style={styles.flex}>
                  <AppText variant="small">{step.text}</AppText>
                  {step.at ? <AppText variant="caption">{when(step.at)}</AppText> : null}
                </View>
              </View>
            )) : <Meta>{data.run.live ? "Waiting for the first step…" : "This run finished before step tracking was added."}</Meta>}
            {data.activity.length ? <AppText variant="label" tone="muted">What it did</AppText> : null}
            {data.activity.map((row) => (
              <View key={row.id} style={styles.activity}>
                <Pill label={OUTCOME_LABEL[row.outcome] ?? row.outcome} tone={OUTCOME_TONE[row.outcome] ?? "neutral"} />
                <AppText variant="small">{row.title ?? row.action}</AppText>
                {row.reason ? <AppText variant="caption">{row.reason}</AppText> : null}
              </View>
            ))}
            <Meta>{data.calls.length} model call{data.calls.length === 1 ? "" : "s"}{failedCalls ? `, ${failedCalls} failed` : ""}.</Meta>
          </>
        )}
      </ScrollView>
    </Sheet>
  );
}

const OUTCOME_LABEL: Record<string, string> = { done: "Did", escalated: "Needs a person", skipped: "Did not do", failed: "Failed" };
const OUTCOME_TONE: Record<string, Tone> = { done: "success", escalated: "warning", skipped: "neutral", failed: "danger" };

// ---------------------------------------------------------------- Keys

function KeysTab({ data }: { data: Desk }) {
  const { run, busy } = useWebAction([KEY]);
  const [typed, setTyped] = useState<Record<string, string>>({});
  return (
    <>
      <Banner tone="info" text="Paste a free API key for each provider you want the AI to use. Keys are checked with the provider, encrypted on the server and never shown again — not even to you. Only free models are ever used." />
      {!data.vault ? <Banner tone="danger" text="Keys cannot be saved yet: the server's encryption secret (AI_KEYS_SECRET) is missing in the hosting environment. Keys set as environment variables still work." /> : null}
      {data.providers.map((provider) => {
        const value = typed[provider.id] ?? "";
        const state = provider.off ? { label: "Off", tone: "neutral" as Tone } : provider.configured ? { label: "Ready", tone: "success" as Tone } : provider.placeholder ? { label: "Test key", tone: "warning" as Tone } : { label: "No key", tone: "neutral" as Tone };
        const saved = provider.savedAt
          ? `Key saved ${when(provider.savedAt)} (encrypted${provider.readable === false ? " — cannot be opened with the current secret; save it again" : ""}).`
          : provider.from === "env" ? `Using the ${provider.env} setting from the hosting environment.` : "No key yet.";
        return (
          <Card key={provider.id} style={provider.off ? styles.dim : undefined}>
            <View style={styles.statusRow}>
              <AppText variant="subtitle" style={styles.flex}>{provider.label}</AppText>
              <Pill label={state.label} tone={state.tone} />
            </View>
            <Meta>{provider.note}</Meta>
            <Meta>{saved}{provider.configured && !provider.off ? ` · ${provider.models} free model${provider.models === 1 ? "" : "s"}` : ""}{provider.modelsError ? ` · ${provider.modelsError}` : ""}</Meta>
            <Field
              label={provider.savedAt || provider.from === "env" ? "Replace key" : "API key"}
              value={value}
              onChangeText={(next) => setTyped((current) => ({ ...current, [provider.id]: next }))}
              placeholder={provider.savedAt ? "Saved — paste a new key to replace it" : "Paste the key"}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="off"
              textContentType="none"
              importantForAutofill="no"
              maxLength={400}
              editable={data.vault}
            />
            <Actions>
              <Button
                label="Save key"
                size="sm"
                icon="lock-closed-outline"
                loading={busy === `key-${provider.id}`}
                disabled={!data.vault || value.trim().length < 20 || Boolean(busy)}
                onPress={() => void run("ai.key-save", { provider: provider.id, api_key: value.trim() }, { tag: `key-${provider.id}` }).then((result) => {
                  // The key leaves the phone's memory as soon as the server has it.
                  setTyped((current) => ({ ...current, [provider.id]: "" }));
                  if (!result) return;
                })}
              />
              <Button label="Get a free key" size="sm" variant="ghost" icon="open-outline" onPress={() => void Linking.openURL(provider.keyUrl).catch(() => showToast("No app on this phone can open that link."))} />
              {provider.savedAt ? (
                <Button
                  label="Remove saved key"
                  size="sm"
                  variant="ghost"
                  icon="trash-outline"
                  loading={busy === `remove-${provider.id}`}
                  disabled={Boolean(busy)}
                  onPress={() => void confirmDialog({ title: `Remove the ${provider.label} key?`, message: "The AI stops using this provider unless its environment setting is present.", confirmLabel: "Remove", destructive: true }).then((ok) => {
                    if (ok) void run("ai.key-remove", { provider: provider.id }, { tag: `remove-${provider.id}` });
                  })}
                />
              ) : null}
            </Actions>
            <ToggleRow
              label="Use this gateway"
              note={provider.off ? "Off: never loaded, offered or called, even with a key." : "On: its free models can be chosen and called."}
              value={!provider.off}
              onChange={() => void run("ai.provider-toggle", { provider: provider.id }, { tag: `toggle-${provider.id}` })}
              disabled={Boolean(busy)}
            />
          </Card>
        );
      })}
    </>
  );
}

// ---------------------------------------------------------------- Models

function ModelsTab({ data }: { data: Desk }) {
  const { run, busy } = useWebAction([KEY]);
  const saved = useMemo(() => Object.fromEntries(data.modelJobs.map((job) => [job.key, data.settings.jobModels[job.key] ?? []])) as Record<string, string[]>, [data.modelJobs, data.settings.jobModels]);
  const [picks, setPicks] = useState(saved);
  const [adding, setAdding] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [reason, setReason] = useState("");
  useEffect(() => { setPicks(saved); }, [saved]);
  const byId = useMemo(() => new Map(data.models.map((model) => [model.id, model])), [data.models]);
  const dirty = JSON.stringify(picks) !== JSON.stringify(saved);
  const found = useMemo(() => {
    const q = search.trim().toLowerCase();
    const taken = new Set(adding ? picks[adding] ?? [] : []);
    return data.models.filter((model) => !taken.has(model.id) && (!q || `${model.name} ${model.id} ${model.provider}`.toLowerCase().includes(q))).slice(0, 60);
  }, [data.models, search, adding, picks]);
  const move = (job: string, index: number) => setPicks((current) => {
    const list = [...(current[job] ?? [])];
    if (index < 1) return current;
    [list[index - 1], list[index]] = [list[index]!, list[index - 1]!];
    return { ...current, [job]: list };
  });
  const save = () => {
    const fields: WebFields = { reason: reason.trim() };
    for (const job of data.modelJobs) (picks[job.key] ?? []).forEach((id, index) => { fields[`model_${job.key}_${index}`] = id; });
    void run("ai.models-save", fields, { tag: "models" }).then((result) => { if (result) setReason(""); });
  };
  return (
    <>
      <Banner tone="info" text="Pick the models each job uses, in order. It always tries the 1st choice first and moves to a backup only when a model is busy, too slow or gives an unusable answer." />
      {data.modelSource === "none" ? <Banner tone="warning" text={`${data.modelError ?? "No free model list could be loaded"}. Add a provider key under Keys, or pull down to try again.`} /> : null}
      {data.modelJobs.map((job) => {
        const list = picks[job.key] ?? [];
        return (
          <Card key={job.key}>
            <AppText variant="subtitle">{job.label}</AppText>
            <Meta>{job.hint}</Meta>
            {list.length ? list.map((id, index) => (
              <View key={id} style={styles.modelRow}>
                <AppText variant="caption" style={styles.choice}>{index === 0 ? "1st" : `Backup ${index}`}</AppText>
                <View style={styles.flex}>
                  <AppText variant="small" numberOfLines={1}>{byId.get(id)?.name ?? id}</AppText>
                  <AppText variant="caption" numberOfLines={1}>{byId.get(id)?.provider ?? "Not in today's free list"} · {id}</AppText>
                </View>
                {index > 0 ? <IconButton icon="arrow-up" label={`Move ${byId.get(id)?.name ?? id} up`} onPress={() => move(job.key, index)} /> : null}
                <IconButton icon="close" label={`Remove ${byId.get(id)?.name ?? id}`} onPress={() => setPicks((current) => ({ ...current, [job.key]: (current[job.key] ?? []).filter((entry) => entry !== id) }))} />
              </View>
            )) : <Meta>No choice yet: the AI picks a strong free model by itself.</Meta>}
            {list.length < data.maxModels ? <Button label={list.length ? "Add a backup" : "Choose a model"} size="sm" variant="ghost" icon="add" onPress={() => { setSearch(""); setAdding(job.key); }} disabled={!data.models.length} /> : null}
          </Card>
        );
      })}
      <Field label="Reason for this change (optional)" value={reason} onChangeText={setReason} maxLength={500} hint="Saved in the audit." />
      <Button label="Save model choices" icon="save-outline" loading={busy === "models"} disabled={!dirty || Boolean(busy)} onPress={save} fullWidth />
      <Sheet visible={Boolean(adding)} onClose={() => setAdding(null)} title="Choose a model" subtitle={`${data.models.length} free models from every provider with a key`}>
        <Field label="Search" value={search} onChangeText={setSearch} placeholder="Name, provider or id" autoCapitalize="none" autoCorrect={false} />
        <ScrollView style={styles.sheetScroll} keyboardShouldPersistTaps="handled">
          {found.map((model) => (
            <Pressable
              key={model.id}
              onPress={() => {
                haptic.select();
                if (adding) setPicks((current) => ({ ...current, [adding]: [...(current[adding] ?? []), model.id].slice(0, data.maxModels) }));
                setAdding(null);
              }}
              accessibilityRole="button"
              accessibilityLabel={`${model.name}, ${model.provider}`}
              style={({ pressed }) => [styles.pickRow, pressed && styles.pressed]}
            >
              <AppText variant="small" numberOfLines={1}>{model.name}</AppText>
              <AppText variant="caption" numberOfLines={1}>{model.provider} · {model.context.toLocaleString("en-NG")} tokens{model.json ? " · reliable JSON" : ""}</AppText>
            </Pressable>
          ))}
          {!found.length ? <Meta>No model matches that search.</Meta> : null}
        </ScrollView>
      </Sheet>
    </>
  );
}

function IconButton({ icon, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={() => { haptic.select(); onPress(); }} accessibilityRole="button" accessibilityLabel={label} hitSlop={8} style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}>
      <Ionicons name={icon} size={18} color={colors.inkSoft} />
    </Pressable>
  );
}

// ---------------------------------------------------------------- Schedules and settings

type SettingsForm = {
  autopilot: boolean; autoOnAt: string; autoOffAt: string; scheduleEnabled: boolean; dailyStart: string; dailyStop: string;
  newsMode: "interval" | "times"; newsInterval: number; newsTimes: string[]; articlesPerRun: number; pushDailyLimit: number; breakingHours: number; breakingMax: number;
  caps: Record<string, boolean>; reason: string;
};

/** A one-off switch time shown and typed in Lagos time ("2027-01-05 07:30"); past times are dropped (the website refuses them). */
function lagosLocal(iso: string | null): string {
  if (!iso || Date.parse(iso) <= Date.now()) return "";
  return new Date(Date.parse(iso) + 3600_000).toISOString().slice(0, 16).replace("T", " ");
}

function settingsFormFrom(data: Desk): SettingsForm {
  const s = data.settings;
  return {
    autopilot: s.autopilot, autoOnAt: lagosLocal(s.autoOnAt), autoOffAt: lagosLocal(s.autoOffAt), scheduleEnabled: s.scheduleEnabled, dailyStart: s.dailyStart, dailyStop: s.dailyStop,
    newsMode: s.newsTimes.length ? "times" : "interval", newsInterval: s.newsInterval, newsTimes: s.newsTimes, articlesPerRun: s.articlesPerRun, pushDailyLimit: s.pushDailyLimit,
    breakingHours: s.breakingHours, breakingMax: s.breakingMax, caps: Object.fromEntries(data.capabilities.map((c) => [c.key, s.capabilities[c.key] === true])), reason: "",
  };
}

/** The same fields the website's "Autopilot, schedule and limits" form sends. */
function settingsFields(form: SettingsForm): WebFields {
  const local = (value: string) => { const match = LAGOS_LOCAL.exec(value.trim()); return match ? `${match[1]}T${match[2]}` : ""; };
  const fields: WebFields = {
    autopilot: form.autopilot,
    auto_on_at: local(form.autoOnAt),
    auto_off_at: local(form.autoOffAt),
    schedule_enabled: form.scheduleEnabled,
    daily_start: form.dailyStart,
    daily_stop: form.dailyStop,
    news_mode: form.newsMode,
    news_interval_minutes: form.newsInterval,
    articles_per_run: form.articlesPerRun,
    push_daily_limit: form.pushDailyLimit,
    breaking_hours: form.breakingHours,
    breaking_max: form.breakingMax,
    reason: form.reason.trim(),
  };
  if (form.newsMode === "times") fields.news_time = form.newsTimes;
  for (const [key, on] of Object.entries(form.caps)) fields[`cap_${key}`] = on;
  return fields;
}

function every(minutes: number): string {
  if (minutes % 1440 === 0) return minutes === 1440 ? "Every day" : `Every ${minutes / 1440} days`;
  if (minutes % 60 === 0) return minutes === 60 ? "Every hour" : `Every ${minutes / 60} hours`;
  return `Every ${minutes} min`;
}

function ScheduleTab({ data }: { data: Desk }) {
  const { run, busy } = useWebAction([KEY]);
  const savedJobs = data.settings.jobSchedules;
  const [jobs, setJobs] = useState<Record<string, Schedule>>(savedJobs);
  const initial = useMemo(() => settingsFormFrom(data), [data]);
  const [form, setForm] = useState<SettingsForm>(initial);
  useEffect(() => { setJobs(savedJobs); }, [savedJobs]);
  useEffect(() => { setForm(initial); }, [initial]);
  const set = <K extends keyof SettingsForm>(key: K, value: SettingsForm[K]) => setForm((current) => ({ ...current, [key]: value }));
  const limits = data.limits;

  const saveJobs = () => {
    const fields: WebFields = {};
    for (const job of data.scheduledJobs) {
      const schedule = jobs[job.key] ?? savedJobs[job.key]!;
      if (schedule.mode === "times" && !schedule.times.length) { showToast(`${job.label}: add at least one time, or choose another option.`); return; }
      fields[`sched_${job.key}_mode`] = schedule.mode;
      fields[`sched_${job.key}_minutes`] = schedule.minutes;
      if (schedule.mode === "times") fields[`sched_${job.key}_time`] = schedule.times;
    }
    void run("ai.schedules-save", fields, { tag: "jobs" });
  };
  const saveSettings = () => {
    for (const [label, value] of [["Switch ON at", form.autoOnAt], ["Switch OFF at", form.autoOffAt]] as const) {
      if (value.trim() && !LAGOS_LOCAL.test(value.trim())) { showToast(`${label}: use the form 2027-01-05 07:30, or leave it empty.`); return; }
    }
    if (form.scheduleEnabled && (!TIME.test(form.dailyStart) || !TIME.test(form.dailyStop) || form.dailyStart === form.dailyStop)) { showToast("Daily working hours need a start and an end time (HH:MM) that differ."); return; }
    if (form.newsMode === "times" && !form.newsTimes.length) { showToast("Add at least one news time, or switch back to “Every …”."); return; }
    void run("ai.settings-save", settingsFields(form), { tag: "settings" });
  };

  return (
    <>
      <Section title="Job schedules" note="When each AI job runs by itself while autopilot is on. Lagos time (WAT).">
        {data.scheduledJobs.map((job) => {
          const schedule = jobs[job.key] ?? savedJobs[job.key]!;
          const update = (patch: Partial<Schedule>) => setJobs((current) => ({ ...current, [job.key]: { ...schedule, ...patch } }));
          return (
            <Card key={job.key}>
              <AppText variant="subtitle">{job.label}</AppText>
              <Meta>Now: {job.now}.</Meta>
              <Choice
                label="When it runs"
                value={schedule.mode}
                onChange={(mode) => update({ mode, times: mode === "times" && !schedule.times.length ? ["09:00"] : schedule.times })}
                options={[{ value: "pass", label: "Whenever there's work" }, { value: "interval", label: "Every …" }, { value: "times", label: "At set times" }, { value: "off", label: "Off" }]}
              />
              {schedule.mode === "interval" ? <MinutesPicker value={schedule.minutes} options={[5, 10, 15, 30, 60, 120, 180, 360, 720, 1440, 10080]} limit={limits.jobInterval} onChange={(minutes) => update({ minutes })} /> : null}
              {schedule.mode === "times" ? <TimesEditor times={schedule.times} onChange={(times) => update({ times })} /> : null}
              <Meta>{schedule.mode === "pass" ? "Checked every 5 minutes; it only does anything when something is waiting." : schedule.mode === "off" ? "Never runs by itself. Run now still works." : schedule.mode === "times" ? "Once at each time, every day." : every(schedule.minutes) + "."}</Meta>
            </Card>
          );
        })}
        <Button label="Save job schedules" icon="save-outline" loading={busy === "jobs"} disabled={Boolean(busy)} onPress={saveJobs} fullWidth />
      </Section>

      <Section title="Autopilot, hours and limits" note="Lagos time (WAT). The schedule is checked every 5 minutes.">
        <Card>
          <YesNo label="Let the AI act on its own" note="On: it replies, verifies, places ads and moderates without asking. Off: nothing runs by itself; Run now only drafts and recommends." value={form.autopilot} onChange={(value) => set("autopilot", value)} />
          <Field label="Switch ON at (one-off)" value={form.autoOnAt} onChangeText={(value) => set("autoOnAt", value)} placeholder="2027-01-05 07:30" hint="Leave empty for none." autoCapitalize="none" keyboardType="numbers-and-punctuation" />
          <Field label="Switch OFF at (one-off)" value={form.autoOffAt} onChangeText={(value) => set("autoOffAt", value)} placeholder="2027-01-05 22:00" hint="Leave empty for none." autoCapitalize="none" keyboardType="numbers-and-punctuation" />
        </Card>
        <Card>
          <YesNo label="Same working hours every day" note="An end earlier than the start runs overnight." value={form.scheduleEnabled} onChange={(value) => set("scheduleEnabled", value)} />
          {form.scheduleEnabled ? (
            <View style={styles.pair}>
              <View style={styles.flex}><Field label="Starts at" value={form.dailyStart} onChangeText={(value) => set("dailyStart", value)} placeholder="06:00" keyboardType="numbers-and-punctuation" maxLength={5} /></View>
              <View style={styles.flex}><Field label="Stops at" value={form.dailyStop} onChangeText={(value) => set("dailyStop", value)} placeholder="23:00" keyboardType="numbers-and-punctuation" maxLength={5} /></View>
            </View>
          ) : null}
        </Card>
        <Card>
          <AppText variant="subtitle">News schedule</AppText>
          <Choice label="News runs" value={form.newsMode} onChange={(mode) => set("newsMode", mode)} options={[{ value: "interval", label: "Every …" }, { value: "times", label: "At set times" }]} />
          {form.newsMode === "interval"
            ? <MinutesPicker value={form.newsInterval} options={[15, 30, 45, 60, 90, 120, 180, 240, 360, 720, 1440]} limit={limits.news.interval} onChange={(value) => set("newsInterval", value)} />
            : <TimesEditor times={form.newsTimes} onChange={(times) => set("newsTimes", times)} />}
          <Meta>{data.settings.newsTimes.length ? `Next news run ${when(data.settings.nextNewsAt)}.` : `${every(data.settings.newsInterval)}.`} Up to {data.settings.articlesPerRun} {data.settings.articlesPerRun === 1 ? "story" : "stories"} each time.{data.settings.newsOwed ? ` ${data.settings.newsOwed} still owed from the last run.` : ""}</Meta>
        </Card>
        <Card>
          <AppText variant="subtitle">Limits</AppText>
          <NumberPicker label="Most stories per news run" value={form.articlesPerRun} options={[1, 2, 3, 4, 5, 6, 8, 10]} limit={limits.news.articles} onChange={(value) => set("articlesPerRun", value)} />
          <NumberPicker label="Push notifications per day" value={form.pushDailyLimit} options={[0, 1, 2, 3, 5, 10, 20]} limit={limits.news.push} onChange={(value) => set("pushDailyLimit", value)} />
          <NumberPicker label="Breaking news stays up (hours)" value={form.breakingHours} options={[1, 2, 3, 6, 12, 24, 48]} limit={limits.news.breakingHours} onChange={(value) => set("breakingHours", value)} />
          <NumberPicker label="Breaking stories at once" value={form.breakingMax} options={[1, 2, 3, 5, 8, 10]} limit={limits.news.breakingMax} onChange={(value) => set("breakingMax", value)} />
        </Card>
        <Card>
          <AppText variant="subtitle">What the AI may do</AppText>
          {data.capabilities.map((capability) => (
            <YesNo key={capability.key} label={capability.label} note={capability.hint} value={form.caps[capability.key] === true} onChange={(value) => set("caps", { ...form.caps, [capability.key]: value })} />
          ))}
        </Card>
        <Field label="Reason for this change (optional)" value={form.reason} onChangeText={(value) => set("reason", value)} maxLength={500} hint="Saved in the audit." />
        <Button label="Save settings" icon="save-outline" loading={busy === "settings"} disabled={Boolean(busy)} onPress={saveSettings} fullWidth />
        {data.settings.updatedAt ? <Meta>Last saved {when(data.settings.updatedAt)}.</Meta> : null}
      </Section>
    </>
  );
}

function MinutesPicker({ value, options, limit, onChange }: { value: number; options: number[]; limit: Limit; onChange: (value: number) => void }) {
  const choices = options.filter((option) => option >= limit.min && option <= limit.max);
  const [custom, setCustom] = useState(choices.includes(value) ? "" : String(value));
  return (
    <View style={styles.block}>
      <View style={styles.chips}>
        {choices.map((option) => <Chip key={option} label={every(option)} selected={value === option} onPress={() => { setCustom(""); onChange(option); }} />)}
      </View>
      <Field
        label="Or every … minutes"
        value={custom}
        onChangeText={(text) => {
          const digits = text.replace(/\D/g, "").slice(0, 5);
          setCustom(digits);
          const minutes = Number(digits);
          if (Number.isInteger(minutes) && minutes >= limit.min && minutes <= limit.max) onChange(minutes);
        }}
        keyboardType="number-pad"
        hint={`${limit.min} to ${limit.max.toLocaleString("en-NG")} minutes.`}
        error={custom && (Number(custom) < limit.min || Number(custom) > limit.max) ? "Outside the allowed range." : null}
      />
    </View>
  );
}

function NumberPicker({ label, value, options, limit, onChange }: { label: string; value: number; options: number[]; limit: Limit; onChange: (value: number) => void }) {
  const choices = [...new Set([...options.filter((option) => option >= limit.min && option <= limit.max), value])].sort((a, b) => a - b);
  return (
    <View style={styles.block}>
      <AppText variant="small" style={styles.label}>{label}</AppText>
      <View style={styles.chips}>
        {choices.map((option) => <Chip key={option} label={option === 0 ? "None" : String(option)} selected={value === option} onPress={() => onChange(option)} />)}
      </View>
    </View>
  );
}

/** A list of HH:MM times (Lagos) with add and remove. */
function TimesEditor({ times, onChange }: { times: string[]; onChange: (times: string[]) => void }) {
  const [draft, setDraft] = useState("");
  const add = () => {
    const value = draft.trim().replace(/^(\d):/, "0$1:");
    if (!TIME.test(value)) { showToast("Use 24-hour time, like 07:30 or 18:00."); return; }
    if (!times.includes(value)) onChange([...times, value].sort());
    setDraft("");
  };
  return (
    <View style={styles.block}>
      <View style={styles.chips}>
        {times.map((value) => <Chip key={value} label={`${value}  ×`} selected onPress={() => onChange(times.filter((entry) => entry !== value))} />)}
        {!times.length ? <Meta>No times yet.</Meta> : null}
      </View>
      <View style={styles.pair}>
        <View style={styles.flex}><Field label="Add a time (24-hour)" value={draft} onChangeText={setDraft} placeholder="07:30" keyboardType="numbers-and-punctuation" maxLength={5} onSubmitEditing={add} /></View>
        <View style={styles.addButton}><Button label="Add" size="sm" variant="secondary" onPress={add} disabled={times.length >= 24} /></View>
      </View>
    </View>
  );
}

// ---------------------------------------------------------------- Needs you

function ReviewTab({ data, onWatch }: { data: Desk; onWatch: (id: string) => void }) {
  if (!data.escalations.length) return <Empty icon="checkmark-done-outline" title="Nothing waiting" note="When the AI hands something to a person, it appears here." />;
  return (
    <>
      {data.escalations.map((row) => <EscalationCard key={row.id} row={row} onWatch={onWatch} />)}
    </>
  );
}

function EscalationCard({ row, onWatch }: { row: Escalation; onWatch: (id: string) => void }) {
  const { run, busy } = useWebAction([KEY]);
  const [reply, setReply] = useState(row.reply ?? "");
  return (
    <Card tone="warning">
      <View style={styles.statusRow}>
        <AppText variant="subtitle" style={styles.flex}>{row.title ?? row.action}</AppText>
        <Pill label={row.job} tone="warning" />
      </View>
      <Meta>{when(row.at)}{row.model ? ` · ${row.model}` : ""}</Meta>
      {row.reason ? <AppText variant="small">{row.reason}</AppText> : null}
      {row.sources.map((source) => (
        <Pressable key={source.url} onPress={() => void Linking.openURL(source.url)} accessibilityRole="link">
          <AppText variant="caption" tone="accent">{source.outlet}: {source.title}</AppText>
        </Pressable>
      ))}
      {row.reply !== null ? (
        <>
          <Field label={row.subject ? `Drafted reply · ${row.subject}` : "Drafted reply"} value={reply} onChangeText={setReply} multiline maxLength={6000} hint="Edit if needed. The email still says the AI assistant wrote it." />
          <Button label="Send this reply" icon="send-outline" size="sm" loading={busy === "send"} disabled={reply.trim().length < 20 || Boolean(busy)} onPress={() => void run("ai.reply-approve", { id: row.id, reply: reply.trim() }, { tag: "send" })} />
        </>
      ) : null}
      <Actions>
        <ReasonAction label="Mark handled" placeholder="How it was handled" minLength={3} maxLength={1000} icon="checkmark-circle-outline" onSubmit={async (note) => { await run("ai.escalation-resolve", { id: row.id, note }, { tag: "resolve", rethrow: true }); }} />
        {row.runId ? <Button label="See the run" size="sm" variant="ghost" icon="eye-outline" onPress={() => onWatch(row.runId!)} /> : null}
      </Actions>
    </Card>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  statusRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  block: { gap: spacing.xs },
  label: { color: colors.inkSoft, fontWeight: "700" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs, alignItems: "center" },
  pair: { flexDirection: "row", gap: spacing.sm, alignItems: "flex-end" },
  addButton: { paddingBottom: spacing.lg },
  dim: { opacity: 0.7 },
  modelRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingVertical: spacing.xs },
  choice: { width: 58, fontWeight: "700" },
  iconButton: { width: 36, height: 36, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", backgroundColor: colors.mist },
  pickRow: { paddingVertical: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.hairline, gap: 2 },
  pressed: { opacity: 0.6 },
  sheetScroll: { maxHeight: 460 },
  sheetBody: { gap: spacing.sm, paddingBottom: spacing.md },
  step: { flexDirection: "row", gap: spacing.sm, alignItems: "flex-start" },
  dot: { width: 8, height: 8, borderRadius: 4, marginTop: 6, backgroundColor: colors.silver },
  dotLive: { backgroundColor: colors.royalSteel },
  activity: { gap: 4, paddingVertical: spacing.xs, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
