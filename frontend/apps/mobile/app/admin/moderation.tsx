/**
 * Admin mode → Moderation. Reported Village Square posts (hide, restore or
 * dismiss — always with a reason for the audit record), plus the newest article
 * comments with a remove action. Same database decisions as the website admin.
 */
import { useState } from "react";
import { View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "../../src/lib/supabase";
import { AppText } from "../../src/components/ui/text";
import { showToast } from "../../src/components/ui/dialog";
import { haptic } from "../../src/lib/haptics";
import { adminAction, staffRows, staffRpc } from "../../src/features/admin/api";
import { ADMIN_KEY } from "../../src/features/admin/queries";
import { Actions, AdminGate, AdminScreen, Card, Empty, Failed, Loading, Meta, Pill, ReasonAction, Section, Segmented, adminStyles, when } from "../../src/features/admin/ui";

type Report = { id: string; reason: string; note: string | null; created_at: string; post: { id: string; body: string; state: string; thread: { title: string } | null } | null };
type Comment = { id: string; body: string; state: string; created_at: string; article: { slug: string } | null };

const REASONS: Record<string, string> = { spam: "Spam", harassment: "Harassment", hate: "Hate speech", misinformation: "False information", privacy: "Privacy", other: "Other" };

export default function AdminModeration() {
  return (
    <AdminGate capability="moderation.review">
      <Moderation />
    </AdminGate>
  );
}

function Moderation() {
  const [tab, setTab] = useState<"square" | "comments">("square");
  const client = useQueryClient();
  const reports = useQuery({
    queryKey: ["admin", "forum-reports"],
    queryFn: () => staffRows<Report>(supabase().from("forum_reports").select("id, reason, note, created_at, post:post_id(id, body, state, thread:thread_id(title))").eq("state", "open").order("created_at", { ascending: true }).limit(100) as never),
  });
  const comments = useQuery({
    queryKey: ["admin", "comments"],
    queryFn: () => staffRows<Comment>(supabase().from("comments").select("id,body,state,created_at,article:articles(slug)").order("created_at", { ascending: false }).limit(60) as never),
    enabled: tab === "comments",
  });
  const done = async (message: string, square = false) => {
    // Hide and restore change the public Square: ask the website to rebuild its cached pages (best effort).
    if (square) void adminAction("forum.refresh").catch(() => undefined);
    haptic.success();
    showToast(message, { icon: "checkmark-circle-outline" });
    await Promise.all([reports.refetch(), tab === "comments" ? comments.refetch() : null, client.invalidateQueries({ queryKey: ADMIN_KEY })]);
  };
  const open = reports.data?.length ?? 0;

  return (
    <AdminScreen title="Moderation" subtitle="Keep the Square and comments safe" onRefresh={() => Promise.all([reports.refetch(), comments.refetch()])}>
      <Segmented swipe value={tab} onChange={setTab} options={[{ value: "square", label: "Square reports", count: open }, { value: "comments", label: "Comments" }]} />
      {tab === "square" ? (
        reports.isLoading ? <Loading /> : reports.error ? <Failed error={reports.error} onRetry={() => void reports.refetch()} /> : (
          <Section title="Waiting for a decision" note="Oldest first. Hiding removes the post from the Square for everyone." count={open}>
            {!open ? <Empty title="No open reports" note="Nothing reported in the Village Square needs a decision." /> : null}
            {reports.data?.map((report) => (
              <Card key={report.id} tone={report.post?.state === "hidden" ? "warning" : undefined}>
                <View style={adminStyles.wrap}>
                  <Pill label={REASONS[report.reason] ?? report.reason} tone="danger" icon="flag-outline" />
                  {report.post?.state && report.post.state !== "visible" ? <Pill label={`Post ${report.post.state}`} tone="warning" /> : null}
                </View>
                {report.post?.thread?.title ? <AppText variant="subtitle" numberOfLines={2}>{report.post.thread.title}</AppText> : null}
                <View style={adminStyles.quote}><AppText variant="body" numberOfLines={8}>{report.post?.body ?? "The post is no longer available."}</AppText></View>
                {report.note ? <Meta>Reporter: “{report.note}”</Meta> : null}
                <Meta>Reported {when(report.created_at)}</Meta>
                <Actions>
                  <ReasonAction label="Hide post" variant="danger" icon="eye-off-outline" placeholder="Breaks the Square rules on…" onSubmit={async (reason) => { await staffRpc("forum_report_resolve", { p_report_id: report.id, p_action: "hide", p_reason: reason }); await done("Post hidden", true); }} />
                  {report.post?.state === "hidden" ? <ReasonAction label="Restore" icon="eye-outline" onSubmit={async (reason) => { await staffRpc("forum_report_resolve", { p_report_id: report.id, p_action: "restore", p_reason: reason }); await done("Post restored", true); }} /> : null}
                  <ReasonAction label="Dismiss" icon="close-circle-outline" placeholder="Does not break the rules because…" onSubmit={async (reason) => { await staffRpc("forum_report_resolve", { p_report_id: report.id, p_action: "dismiss", p_reason: reason }); await done("Report dismissed"); }} />
                </Actions>
              </Card>
            ))}
          </Section>
        )
      ) : comments.isLoading ? <Loading /> : comments.error ? <Failed error={comments.error} onRetry={() => void comments.refetch()} /> : (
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
      )}
    </AdminScreen>
  );
}

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
