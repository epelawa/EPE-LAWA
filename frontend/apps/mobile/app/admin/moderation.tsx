/**
 * Admin mode → Moderation. Village Square chats: reports (warn, mute, suspend,
 * ban, delete the message, disable the group, or dismiss — always with a reason
 * for the audit record), groups and channels, restricted members, and the
 * General Group (post as "Epe Lawa", announcements, pins, lock, rules, slow
 * mode, word filters, limits). Plus the newest article comments.
 */
import { useEffect, useState } from "react";
import { View } from "react-native";
import { useRouter, type Href } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "../../src/lib/supabase";
import { AppText } from "../../src/components/ui/text";
import { Button } from "../../src/components/ui/button";
import { TextField } from "../../src/components/ui/text-field";
import { showToast } from "../../src/components/ui/dialog";
import { haptic } from "../../src/lib/haptics";
import { staffRows, staffRpc } from "../../src/features/admin/api";
import { ADMIN_KEY } from "../../src/features/admin/queries";
import {
  CHAT_REPORT_REASONS, DURATIONS, reportedText, RESTRICTION_LABEL, type ChatLimits, type ChatOverview, type ChatReport, type Restriction, type StaffGroup,
} from "../../src/features/admin/chat";
import { Actions, AdminGate, AdminScreen, Card, Empty, Failed, Loading, Meta, Pill, ReasonAction, Section, Segmented, ToggleRow, adminStyles, when } from "../../src/features/admin/ui";

type Comment = { id: string; body: string; state: string; created_at: string; article: { slug: string } | null };
type Tab = "reports" | "groups" | "people" | "general" | "comments";

export default function AdminModeration() {
  return (
    <AdminGate capability="moderation.review">
      <Moderation />
    </AdminGate>
  );
}

function Moderation() {
  const [tab, setTab] = useState<Tab>("reports");
  const client = useQueryClient();
  const overview = useQuery({ queryKey: ["admin", "chat", "overview"], queryFn: () => staffRpc<ChatOverview>("staff_chat_overview") });
  const refreshAll = () => Promise.all([client.invalidateQueries({ queryKey: ["admin", "chat"] }), client.invalidateQueries({ queryKey: ADMIN_KEY })]);
  const done = async (message: string) => {
    haptic.success();
    showToast(message, { icon: "checkmark-circle-outline" });
    await refreshAll();
  };
  const stats = overview.data?.stats;

  return (
    <AdminScreen title="Moderation" subtitle="Keep the Square chats and comments safe" onRefresh={refreshAll}>
      <Segmented swipe value={tab} onChange={setTab} options={[
        { value: "reports", label: "Reports", count: stats?.open_reports },
        { value: "groups", label: "Groups" },
        { value: "people", label: "People", count: stats?.restricted },
        { value: "general", label: "General" },
        { value: "comments", label: "Comments" },
      ]} />
      {stats ? <Meta>{stats.groups} groups · {stats.messages_today} messages in the last 24 hours</Meta> : null}
      {tab === "reports" ? <Reports done={done} /> : null}
      {tab === "groups" ? <Groups done={done} /> : null}
      {tab === "people" ? <People done={done} /> : null}
      {tab === "general" ? (overview.isLoading ? <Loading /> : overview.error ? <Failed error={overview.error} onRetry={() => void overview.refetch()} /> : overview.data ? <General data={overview.data} done={done} /> : null) : null}
      {tab === "comments" ? <Comments done={done} /> : null}
    </AdminScreen>
  );
}

type Done = (message: string) => Promise<void>;

function Reports({ done }: { done: Done }) {
  const [status, setStatus] = useState<"open" | "all">("open");
  const reports = useQuery({ queryKey: ["admin", "chat", "reports", status], queryFn: () => staffRpc<ChatReport[]>("staff_chat_reports", { p_status: status, p_limit: 100 }) });
  if (reports.isLoading) return <Loading />;
  if (reports.error) return <Failed error={reports.error} onRetry={() => void reports.refetch()} />;
  const list = reports.data ?? [];
  return (
    <Section title={status === "open" ? "Waiting for a decision" : "All reports"} note="Newest first. Members are told about warnings, mutes, suspensions and bans." count={list.length}
      action={<Button size="sm" variant="ghost" label={status === "open" ? "Show all" : "Open only"} onPress={() => setStatus(status === "open" ? "all" : "open")} />}>
      {!list.length ? <Empty title="No open reports" note="Nothing reported in the Square chats needs a decision." /> : null}
      {list.map((report) => <ReportCard key={report.id} report={report} done={done} />)}
    </Section>
  );
}

function ReportCard({ report, done }: { report: ChatReport; done: Done }) {
  const [hours, setHours] = useState<number>(24);
  const text = reportedText(report);
  const resolve = (action: string, label: string, withHours = false) => async (reason: string) => {
    await staffRpc("staff_chat_report_resolve", { p_report: report.id, p_action: action, p_reason: reason, p_hours: withHours && hours > 0 ? hours : null });
    await done(label);
  };
  const open = report.status === "open";
  const group = report.conversation && (report.conversation.kind === "group" || report.conversation.kind === "channel");
  return (
    <Card tone={open ? undefined : "neutral"}>
      <View style={adminStyles.wrap}>
        <Pill label={CHAT_REPORT_REASONS[report.reason] ?? report.reason} tone="danger" icon="flag-outline" />
        <Pill label={report.target_kind === "message" ? "Message" : report.target_kind === "user" ? "Member" : "Group"} />
        {report.conversation?.e2ee ? <Pill label="Encrypted chat" icon="lock-closed-outline" /> : null}
        {report.target?.restriction ? <Pill label={RESTRICTION_LABEL[report.target.restriction] ?? report.target.restriction} tone="warning" /> : null}
        {!open ? <Pill label={report.status === "dismissed" ? "Dismissed" : `Done: ${report.action}`} tone="success" /> : null}
      </View>
      {report.conversation ? <AppText variant="subtitle" numberOfLines={1}>{report.conversation.kind === "dm" ? "Private chat" : report.conversation.title ?? "Chat"}</AppText> : null}
      {text ? <View style={adminStyles.quote}><AppText variant="body" numberOfLines={8}>{text}</AppText></View> : null}
      {report.target ? <Meta>About: {report.target.display_name}{report.target.handle ? ` (@${report.target.handle})` : ""}</Meta> : null}
      {report.details ? <Meta>Reporter: “{report.details}”</Meta> : null}
      <Meta>Reported {when(report.created_at)}{report.reporter ? ` by ${report.reporter.display_name}` : ""}</Meta>
      {report.resolution_note ? <Meta>Decision: {report.resolution_note}</Meta> : null}
      {open ? (
        <>
          {report.target ? <Segmented value={String(hours)} onChange={(v) => setHours(Number(v))} options={DURATIONS.map((d) => ({ value: String(d.hours), label: d.label }))} /> : null}
          <Actions>
            {report.message && !report.message.deleted ? <ReasonAction label="Delete message" variant="danger" icon="trash-outline" minLength={3} onSubmit={resolve("delete_message", "Message deleted")} /> : null}
            {report.target ? <ReasonAction label="Warn" icon="alert-circle-outline" minLength={3} onSubmit={resolve("warn", "Warning sent")} /> : null}
            {report.target ? <ReasonAction label="Mute" icon="volume-mute-outline" minLength={3} onSubmit={resolve("mute", "Member muted", true)} /> : null}
            {report.target ? <ReasonAction label="Suspend" variant="danger" icon="pause-circle-outline" minLength={3} onSubmit={resolve("suspend", "Member suspended", true)} /> : null}
            {report.target ? <ReasonAction label="Ban" variant="danger" icon="ban-outline" minLength={3} onSubmit={resolve("ban", "Member banned")} /> : null}
            {group && !report.conversation!.disabled ? <ReasonAction label="Disable group" variant="danger" icon="close-circle-outline" minLength={3} placeholder="Shown to the group's members" onSubmit={resolve("disable_group", "Group disabled")} /> : null}
            <ReasonAction label="Dismiss" icon="checkmark-outline" minLength={3} placeholder="Doesn't break the rules because…" onSubmit={resolve("dismiss", "Report dismissed")} />
          </Actions>
        </>
      ) : null}
    </Card>
  );
}

function Groups({ done }: { done: Done }) {
  const [term, setTerm] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => { const t = setTimeout(() => setQuery(term.trim()), 350); return () => clearTimeout(t); }, [term]);
  const groups = useQuery({ queryKey: ["admin", "chat", "groups", query], queryFn: () => staffRpc<StaffGroup[]>("staff_chat_groups", { p_query: query || null, p_limit: 100 }) });
  const act = (action: string, id: string, label: string) => async (reason: string) => {
    await staffRpc("staff_chat_act", { p_action: action, p_user: null, p_conversation: id, p_message: null, p_reason: reason });
    await done(label);
  };
  return (
    <Section title="Groups and channels" note="Most recently active first. Disabling keeps the history but stops new messages; members see the reason." count={groups.data?.length}>
      <TextField label="Search by name" value={term} onChangeText={setTerm} />
      {groups.isLoading ? <Loading /> : groups.error ? <Failed error={groups.error} onRetry={() => void groups.refetch()} /> : null}
      {groups.data && !groups.data.length ? <Empty icon="people-outline" title="No groups found" /> : null}
      {(groups.data ?? []).map((g) => (
        <Card key={g.id} tone={g.disabled ? "warning" : undefined}>
          <View style={adminStyles.wrap}>
            <Pill label={g.kind === "channel" ? "Channel" : g.visibility === "public" ? "Public group" : "Private group"} />
            {g.reports ? <Pill label={`${g.reports} open report${g.reports === 1 ? "" : "s"}`} tone="danger" /> : null}
            {g.disabled ? <Pill label="Disabled" tone="warning" /> : null}
          </View>
          <AppText variant="subtitle">{g.title}</AppText>
          <Meta>{g.members} members{g.owner ? ` · owner ${g.owner}` : ""} · active {when(g.last_message_at ?? g.created_at)}</Meta>
          {g.disabled_reason ? <Meta>Reason: {g.disabled_reason}</Meta> : null}
          <Actions>
            {g.disabled
              ? <ReasonAction label="Enable" icon="checkmark-circle-outline" minLength={3} onSubmit={act("enable_group", g.id, "Group enabled")} />
              : <ReasonAction label="Disable" variant="danger" icon="close-circle-outline" minLength={3} placeholder="Shown to the group's members" onSubmit={act("disable_group", g.id, "Group disabled")} />}
            <ReasonAction label="Remove" variant="danger" icon="trash-outline" minLength={5} confirmLabel="Remove for good" onSubmit={act("remove_group", g.id, "Group removed")} />
          </Actions>
        </Card>
      ))}
    </Section>
  );
}

function People({ done }: { done: Done }) {
  const list = useQuery({ queryKey: ["admin", "chat", "restrictions"], queryFn: () => staffRpc<Restriction[]>("staff_chat_restrictions") });
  if (list.isLoading) return <Loading />;
  if (list.error) return <Failed error={list.error} onRetry={() => void list.refetch()} />;
  return (
    <Section title="Restricted members" note="Muted members can read but not send. Suspended and banned members can't use chats." count={list.data?.length}>
      {!list.data?.length ? <Empty title="Nobody is restricted" /> : null}
      {(list.data ?? []).map((r) => (
        <Card key={r.user_id}>
          <View style={adminStyles.wrap}><Pill label={RESTRICTION_LABEL[r.level] ?? r.level} tone={r.level === "mute" ? "warning" : "danger"} /></View>
          <AppText variant="subtitle">{r.display_name}{r.handle ? ` (@${r.handle})` : ""}</AppText>
          <Meta>{r.until ? `Until ${when(r.until)}` : "Until lifted"}{r.reason ? ` · ${r.reason}` : ""}</Meta>
          <Actions>
            <ReasonAction label="Lift" icon="lock-open-outline" minLength={3} onSubmit={async (reason) => {
              await staffRpc("staff_chat_act", { p_action: "unban", p_user: r.user_id, p_conversation: null, p_message: null, p_reason: reason });
              await done("Restriction lifted");
            }} />
          </Actions>
        </Card>
      ))}
    </Section>
  );
}

function General({ data, done }: { data: ChatOverview; done: Done }) {
  const router = useRouter();
  const g = data.general;
  const [body, setBody] = useState("");
  const [asOrg, setAsOrg] = useState(true);
  const [announce, setAnnounce] = useState(false);
  const [pin, setPin] = useState(false);
  const [target, setTarget] = useState<string>(g?.id ?? "");
  const [posting, setPosting] = useState(false);
  const [rules, setRules] = useState(g?.rules ?? "");
  const [about, setAbout] = useState(g?.about ?? "");
  const [phrase, setPhrase] = useState("");
  const [limits, setLimits] = useState<Record<keyof ChatLimits, string>>(() => {
    const l = data.limits;
    return {
      max_group_members: String(l?.max_group_members ?? 256), max_file_mb: String(l?.max_file_mb ?? 64), general_retention_days: String(l?.general_retention_days ?? 365),
      new_account_hours: String(l?.new_account_hours ?? 24), new_account_daily_messages: String(l?.new_account_daily_messages ?? 40), edit_minutes: String(l?.edit_minutes ?? 15),
    };
  });
  const [channelTitle, setChannelTitle] = useState("");
  const [channelAbout, setChannelAbout] = useState("");
  const update = async (patch: Record<string, unknown>, label: string) => {
    try { await staffRpc("staff_chat_general_update", { p_patch: patch }); await done(label); } catch (error) { showToast(error instanceof Error ? error.message : "That did not save."); }
  };
  const post = async () => {
    setPosting(true);
    try {
      await staffRpc("staff_chat_post", { p_conversation: target || null, p_body: body.trim(), p_as_org: asOrg, p_announce: announce, p_pin: pin });
      setBody("");
      await done(announce ? "Announcement sent to everyone" : "Posted");
    } catch (error) { showToast(error instanceof Error ? error.message : "That did not post."); } finally { setPosting(false); }
  };
  const LIMIT_LABELS: Record<keyof ChatLimits, string> = {
    max_group_members: "Most members in a group (3–1024)", max_file_mb: "Largest file in MB (1–200)", general_retention_days: "Keep General Group messages for (days, 0 = forever)",
    new_account_hours: "New account period (hours)", new_account_daily_messages: "Messages a day for new accounts", edit_minutes: "Edit window (minutes)",
  };
  return (
    <>
      <Section title="Post" note="Post into the General Group or a channel, as yourself or as “Epe Lawa”. An announcement notifies every member.">
        <Segmented value={target} onChange={setTarget} options={[...(g ? [{ value: g.id, label: "General" }] : []), ...data.channels.filter((c) => !c.disabled).map((c) => ({ value: c.id, label: c.title }))]} />
        <TextField label="Message" value={body} onChangeText={setBody} multiline maxLength={4000} />
        <ToggleRow label="Post as “Epe Lawa”" value={asOrg} onChange={setAsOrg} />
        <ToggleRow label="Announcement" note="Sends a notification to every member, even if they muted the chat" value={announce} onChange={setAnnounce} />
        <ToggleRow label="Pin it" note="Up to 5 pins; the oldest drops off" value={pin} onChange={setPin} />
        <Actions><Button label={announce ? "Send announcement" : "Post"} icon="send" loading={posting} disabled={!body.trim() || posting} onPress={() => void post()} /></Actions>
      </Section>

      {g ? (
        <Section title="General Group" note={`${g.members} members. Everyone joins automatically and can mute it, but not leave.`}>
          <ToggleRow label="Locked" note="Nobody but admins can send while it's locked" value={g.locked} onChange={(v) => void update({ locked: v }, v ? "General Group locked" : "General Group unlocked")} />
          <ToggleRow label="Only admins can send" value={g.post_policy === "admins"} onChange={(v) => void update({ post_policy: v ? "admins" : "all" }, "Saved")} />
          <Segmented value={String(g.slow_mode_seconds)} onChange={(v) => void update({ slow_mode_seconds: Number(v) }, "Slow mode saved")}
            options={[{ value: "0", label: "No slow mode" }, { value: "10", label: "10 s" }, { value: "30", label: "30 s" }, { value: "60", label: "1 min" }, { value: "300", label: "5 min" }]} />
          <TextField label="Description" value={about} onChangeText={setAbout} multiline maxLength={500} />
          <TextField label="Rules (shown when people join)" value={rules} onChangeText={setRules} multiline maxLength={2000} />
          <Actions>
            <Button size="sm" label="Save description and rules" onPress={() => void update({ about, rules }, "Saved")} />
            <Button size="sm" variant="ghost" label="Open the chat" onPress={() => router.push(`/chats/${g.id}` as Href)} />
          </Actions>
        </Section>
      ) : null}

      <Section title="Word filters" note="Blocked words stop the message everywhere: the General Group and channels on the server, and private chats, groups and Saved Messages on the member's own phone before the message is sealed. Flagged words apply where the text is readable: they let the message through and file a report." count={data.filters.length}>
        <TextField label="Word or phrase" value={phrase} onChangeText={setPhrase} maxLength={80} />
        <Actions>
          <Button size="sm" label="Block it" disabled={phrase.trim().length < 2} onPress={async () => { try { await staffRpc("staff_chat_word_filter", { p_phrase: phrase, p_action: "block" }); setPhrase(""); await done("Filter added"); } catch (e) { showToast(e instanceof Error ? e.message : "That did not save."); } }} />
          <Button size="sm" variant="secondary" label="Flag it" disabled={phrase.trim().length < 2} onPress={async () => { try { await staffRpc("staff_chat_word_filter", { p_phrase: phrase, p_action: "flag" }); setPhrase(""); await done("Filter added"); } catch (e) { showToast(e instanceof Error ? e.message : "That did not save."); } }} />
        </Actions>
        {data.filters.map((f) => (
          <View key={f.id} style={adminStyles.wrap}>
            <Pill label={`${f.phrase} · ${f.action === "flag" ? "flag" : "block"}`} tone={f.action === "flag" ? "warning" : "danger"} />
            <Button size="sm" variant="ghost" label="Remove" onPress={async () => { try { await staffRpc("staff_chat_word_filter", { p_phrase: f.phrase, p_action: f.action, p_remove: true }); await done("Filter removed"); } catch (e) { showToast(e instanceof Error ? e.message : "That did not save."); } }} />
          </View>
        ))}
      </Section>

      <Section title="Broadcast channels" note="Only admins post in channels. Members join them from Square → Groups." count={data.channels.length}>
        {data.channels.map((c) => <Meta key={c.id}>{c.title} · {c.members} members{c.disabled ? " · disabled" : ""}</Meta>)}
        <TextField label="New channel name" value={channelTitle} onChangeText={setChannelTitle} maxLength={80} />
        <TextField label="Description" value={channelAbout} onChangeText={setChannelAbout} maxLength={500} />
        <Actions>
          <Button size="sm" label="Create channel" disabled={!channelTitle.trim()} onPress={async () => {
            try { await staffRpc("staff_chat_channel_create", { p_title: channelTitle, p_about: channelAbout }); setChannelTitle(""); setChannelAbout(""); await done("Channel created"); } catch (e) { showToast(e instanceof Error ? e.message : "That did not save."); }
          }} />
        </Actions>
      </Section>

      <Section title="Limits" note="Apply to everyone straight away.">
        {(Object.keys(LIMIT_LABELS) as (keyof ChatLimits)[]).map((key) => (
          <TextField key={key} label={LIMIT_LABELS[key]} value={limits[key]} keyboardType="number-pad" onChangeText={(v) => setLimits({ ...limits, [key]: v.replace(/[^0-9]/g, "") })} />
        ))}
        <Actions>
          <Button size="sm" label="Save limits" onPress={async () => {
            const patch = Object.fromEntries(Object.entries(limits).filter(([, v]) => v !== "").map(([k, v]) => [k, Number(v)]));
            try { await staffRpc("staff_chat_limits_set", { p_patch: patch }); await done("Limits saved"); } catch (e) { showToast(e instanceof Error ? e.message : "One of the limits is out of range."); }
          }} />
        </Actions>
      </Section>
    </>
  );
}

function Comments({ done }: { done: Done }) {
  const comments = useQuery({
    queryKey: ["admin", "chat", "comments"],
    queryFn: () => staffRows<Comment>(supabase().from("comments").select("id,body,state,created_at,article:articles(slug)").order("created_at", { ascending: false }).limit(60) as never),
  });
  if (comments.isLoading) return <Loading />;
  if (comments.error) return <Failed error={comments.error} onRetry={() => void comments.refetch()} />;
  return (
    <Section title="Newest comments" note="Remove anything that breaks the community rules." count={comments.data?.length ?? 0}>
      {!comments.data?.length ? <Empty icon="chatbubbles-outline" title="No comments yet" /> : null}
      {comments.data?.map((comment) => (
        <Card key={comment.id}>
          <View style={adminStyles.wrap}>
            <Pill label={comment.state} tone={comment.state === "visible" ? "success" : comment.state === "hidden" ? "warning" : "neutral"} />
            {comment.article?.slug ? <Meta>on /news/{comment.article.slug}</Meta> : null}
          </View>
          <AppText variant="body" numberOfLines={8} tone={comment.state === "deleted" ? "muted" : undefined}>{comment.body}</AppText>
          <Meta>{when(comment.created_at)}</Meta>
          {comment.state !== "deleted" ? (
            <Actions>
              <ReasonAction label="Remove" variant="danger" icon="trash-outline" onSubmit={async (reason) => { await staffRpc("comment_staff_delete", { p_comment_id: comment.id, p_reason: reason }); await done("Comment removed"); }} />
            </Actions>
          ) : null}
        </Card>
      ))}
    </Section>
  );
}

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
