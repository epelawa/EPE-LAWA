"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "../../lib/supabase";
import { formRateAllowance, formRateMessage } from "../../lib/form-server";

const text = (data: FormData, key: string) => {
  const value = data.get(key);
  return typeof value === "string" ? value.trim() : "";
};

function fail(message: string): never {
  redirect(`/forum?forum_error=${encodeURIComponent(message)}`);
}

async function memberClient(next = "/forum") {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) redirect(`/login?next=${encodeURIComponent(next)}`);
  return { supabase, user };
}

type Outcome = { ok: true; slug: string } | { ok: false; message: string };

/** Shared validation and write for a new thread; never redirects on failure. */
async function createThreadCore(data: FormData): Promise<Outcome> {
  if (!(await formRateAllowance("forum_post"))) return { ok: false, message: await formRateMessage() };
  const { supabase } = await memberClient("/forum/new");
  const categoryId = text(data, "category_id");
  const title = text(data, "title");
  const body = text(data, "body");
  const pollQuestion = text(data, "poll_question");
  const options = data.getAll("poll_option").map((value) => typeof value === "string" ? value.trim() : "").filter(Boolean);
  if (!categoryId || title.length < 3 || title.length > 160 || !body || body.length > 20000) return { ok: false, message: "Check the category, title, and post text." };
  if (pollQuestion && (pollQuestion.length < 3 || pollQuestion.length > 300 || options.length < 2 || options.length > 10 || options.some((option) => option.length > 120) || new Set(options.map((option) => option.toLocaleLowerCase())).size !== options.length)) return { ok: false, message: "A poll needs a question and 2–10 distinct options within the stated limits." };
  const { data: threadId, error } = await supabase.rpc("forum_create_thread", {
    p_category_id: categoryId,
    p_title: title,
    p_body: body,
    p_poll_question: pollQuestion || null,
    p_poll_options: pollQuestion ? options : null,
    p_poll_closes_at: null,
  });
  if (error || typeof threadId !== "string") return { ok: false, message: "The thread could not be created. Your account may need an active member profile." };
  revalidatePath("/forum");
  const { data: thread } = await supabase.from("forum_threads").select("slug").eq("id", threadId).maybeSingle();
  if (!thread?.slug) return { ok: false, message: "The thread was created but its page could not be opened." };
  return { ok: true, slug: thread.slug };
}

/** No-JavaScript fallback: errors are shown on /forum via the allow-listed forum_error param. */
export async function createThread(data: FormData) {
  const outcome = await createThreadCore(data);
  if (!outcome.ok) fail(outcome.message);
  redirect(`/forum/thread/${encodeURIComponent(outcome.slug)}`);
}

export type ForumFormState = { status: "idle" | "error"; message: string; attempt: number };

/**
 * Client form variant: on failure the member stays on the form with every field
 * intact and a specific message; success only after the database confirms.
 */
export async function createThreadWithState(previous: ForumFormState, data: FormData): Promise<ForumFormState> {
  const outcome = await createThreadCore(data);
  if (!outcome.ok) return { status: "error", message: outcome.message, attempt: previous.attempt + 1 };
  redirect(`/forum/thread/${encodeURIComponent(outcome.slug)}`);
}

export async function voteInPoll(data: FormData) {
  const slug = text(data, "thread_slug");
  const next = `/forum/thread/${slug}`;
  const { supabase } = await memberClient(next);
  const pollId = text(data, "poll_id");
  const optionId = text(data, "option_id");
  if (!slug || !pollId || !optionId) redirect(`${next}?forum_error=${encodeURIComponent("Choose one poll option.")}`);
  const { error } = await supabase.rpc("forum_vote", { p_poll_id: pollId, p_option_id: optionId });
  revalidatePath(next);
  if (error) redirect(`${next}?forum_error=${encodeURIComponent(error.message.includes("already_voted") ? "You have already voted in this poll." : "Your vote could not be recorded. The poll may be closed or your membership may be inactive.")}`);
  redirect(`${next}?voted=1`);
}

async function replyCore(data: FormData): Promise<Outcome> {
  if (!(await formRateAllowance("forum_post"))) return { ok: false, message: await formRateMessage() };
  const slug = text(data, "thread_slug");
  const { supabase, user } = await memberClient(slug ? `/forum/thread/${slug}` : "/forum");
  const threadId = text(data, "thread_id");
  const body = text(data, "body");
  if (!threadId || body.length < 1 || body.length > 20000) return { ok: false, message: "Write a reply of up to 20,000 characters." };
  const { error } = await supabase.from("forum_posts").insert({ thread_id: threadId, author_id: user.id, body });
  if (error) return { ok: false, message: "Your reply could not be posted. The thread may be locked or your membership may be inactive." };
  revalidatePath(`/forum/thread/${slug}`);
  return { ok: true, slug };
}

/** No-JavaScript fallback for the composer. */
export async function replyToThread(data: FormData) {
  const outcome = await replyCore(data);
  if (!outcome.ok) fail(outcome.message);
  redirect(`/forum/thread/${encodeURIComponent(outcome.slug)}?posted=1#latest`);
}

/** Composer variant: keeps the draft and shows the reason on failure; confirms only after the insert succeeds. */
export async function replyWithState(previous: ForumFormState, data: FormData): Promise<ForumFormState> {
  const outcome = await replyCore(data);
  if (!outcome.ok) return { status: "error", message: outcome.message, attempt: previous.attempt + 1 };
  redirect(`/forum/thread/${encodeURIComponent(outcome.slug)}?posted=1#latest`);
}

export async function reportPost(data: FormData) {
  const { supabase, user } = await memberClient();
  const postId = text(data, "post_id");
  const slug = text(data, "thread_slug");
  const reason = text(data, "reason");
  const note = text(data, "note");
  const validReasons = ["spam", "harassment", "hate", "misinformation", "privacy", "other"];
  if (!postId || !validReasons.includes(reason) || note.length > 1000) fail("Choose a report reason and keep any note under 1,000 characters.");
  const { error } = await supabase.from("forum_reports").insert({ post_id: postId, reporter_id: user.id, reason, note: note || null });
  if (error) {
    const message = error.code === "23505" ? "You have already reported this post." : "The report could not be submitted. Active member access is required.";
    redirect(`/forum/thread/${encodeURIComponent(slug)}?forum_error=${encodeURIComponent(message)}`);
  }
  revalidatePath(`/forum/thread/${slug}`);
  redirect(`/forum/thread/${encodeURIComponent(slug)}?reported=1`);
}

/** Delete only the authenticated member's own post; the RPC derives ownership from auth.uid(). */
export async function deleteOwnPost(data: FormData) {
  const slug = text(data, "thread_slug");
  const postId = text(data, "post_id");
  const next = slug ? `/forum/thread/${encodeURIComponent(slug)}` : "/forum";
  const { supabase } = await memberClient(next);
  if (!slug || !postId) redirect(`${next}?forum_error=${encodeURIComponent("That post could not be deleted.")}`);
  const { error } = await supabase.rpc("forum_member_post_delete", { p_post_id: postId });
  if (error) redirect(`${next}?forum_error=${encodeURIComponent("That post could not be deleted. It may already be removed.")}`);
  revalidatePath(next);
  redirect(`${next}?deleted=1`);
}

const EDIT_ERRORS: Record<string, string> = {
  edit_window_closed: "Messages can only be edited for 24 hours after posting.",
  thread_locked: "This discussion is locked, so messages can no longer be edited.",
  own_post_not_found: "That message can no longer be edited.",
  invalid_body: "Write a message of up to 20,000 characters.",
  rate_limited: "You're editing too quickly. Wait a few minutes and try again.",
  member_profile_required: "An active member profile is needed to edit messages.",
};

export type EditFormState = { status: "idle" | "error" | "saved"; message: string; attempt: number };

/** Edit the member's own post (24-hour window, enforced by forum_member_post_edit). */
export async function editOwnPost(previous: EditFormState, data: FormData): Promise<EditFormState> {
  const slug = text(data, "thread_slug");
  const postId = text(data, "post_id");
  const body = text(data, "body");
  const next = slug ? `/forum/thread/${encodeURIComponent(slug)}` : "/forum";
  const { supabase } = await memberClient(next);
  if (!postId || body.length < 1 || body.length > 20000) return { status: "error", message: EDIT_ERRORS.invalid_body, attempt: previous.attempt + 1 };
  const { error } = await supabase.rpc("forum_member_post_edit", { p_post_id: postId, p_body: body });
  if (error) return { status: "error", message: EDIT_ERRORS[error.message] ?? "Your edit could not be saved. Please try again.", attempt: previous.attempt + 1 };
  revalidatePath(next);
  return { status: "saved", message: "Saved.", attempt: previous.attempt + 1 };
}

/** Thread author (or a moderator) marks one reply as the answer, or clears it. */
export async function markSolved(data: FormData) {
  const slug = text(data, "thread_slug");
  const threadId = text(data, "thread_id");
  const postId = text(data, "post_id");
  const next = slug ? `/forum/thread/${encodeURIComponent(slug)}` : "/forum";
  const { supabase } = await memberClient(next);
  if (!threadId) redirect(`${next}?forum_error=${encodeURIComponent("That answer could not be saved.")}`);
  const { error } = await supabase.rpc("forum_thread_mark_solved", { p_thread_id: threadId, p_post_id: postId || null });
  if (error) redirect(`${next}?forum_error=${encodeURIComponent(error.message === "not_allowed" ? "Only the person who started this discussion can choose the answer." : "That answer could not be saved. The message may have been removed.")}`);
  revalidatePath(next);
  revalidatePath("/forum");
  redirect(`${next}?${postId ? "solved=1" : "unsolved=1"}`);
}

/** Follow or mute a discussion (reply notifications). */
export async function setThreadFollow(data: FormData) {
  const slug = text(data, "thread_slug");
  const threadId = text(data, "thread_id");
  const follow = text(data, "follow") === "1";
  const next = slug ? `/forum/thread/${encodeURIComponent(slug)}` : "/forum";
  const { supabase } = await memberClient(next);
  const { error } = await supabase.rpc("forum_thread_follow_set", { p_thread_id: threadId, p_follow: follow });
  if (error) redirect(`${next}?forum_error=${encodeURIComponent("Your follow setting could not be saved. Please try again.")}`);
  revalidatePath(next);
  redirect(`${next}?${follow ? "following=1" : "muted=1"}`);
}
