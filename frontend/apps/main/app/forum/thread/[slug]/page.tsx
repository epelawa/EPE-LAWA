import { SubmitButton } from "@epelawa/ui";
import type { Metadata } from "next";
import Link from "../../../../components/site-link";
import { notFound } from "next/navigation";
import { createClient } from "../../../../lib/supabase";
import { formatLagosDateTime } from "../../../../lib/dates";
import { publicMediaUrl } from "../../../../lib/media";
import { pageMetadata } from "../../../../lib/metadata";
import { EmptyPanel, Notice, PageFrame, StatusBadge } from "../../../../components/design-system";
import { deleteOwnPost, markSolved, reportPost, setThreadFollow, voteInPoll } from "../../actions";
import { canEditPost, memberHref, parseReactionSummary, viewsLabel, type ReactionSummary } from "../../../../lib/member-social";
import { PostEditor, QuoteButton } from "../../post-tools";
import PostBody from "../../post-body";
import ReplyComposer from "../../reply-composer";
import ReactionBar from "../../reaction-bar";
import ForumReadPing from "../../read-ping";
import styles from "../../forum.module.css";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ posted?: string; reported?: string; voted?: string; deleted?: string; solved?: string; unsolved?: string; following?: string; muted?: string; forum_error?: string }> };
/** Link previews show the real discussion title (one small read; falls back to a generic card). */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const path = `/forum/thread/${encodeURIComponent(slug)}` as const;
  try {
    const supabase = await createClient();
    const { data } = await supabase.from("forum_threads").select("title,state").eq("slug", slug).maybeSingle();
    if (data?.title && data.state !== "removed") {
      return pageMetadata({ title: String(data.title).slice(0, 110), description: `Join the conversation on EPE LAWA's Village Square: ${String(data.title).slice(0, 140)}`, path });
    }
  } catch {
    // generic card below
  }
  return pageMetadata({ title: "Village Square discussion", description: "Join the conversation on EPE LAWA's Village Square.", path });
}
export default async function ThreadPage({ params, searchParams }: Props) {
  const [{ slug }, notice] = await Promise.all([params, searchParams]);
  const supabase = await createClient();
  const [{ data: { user } }, { data: thread, error }] = await Promise.all([
    supabase.auth.getUser(),
    supabase.from("forum_threads").select("id,category_id,slug,title,state,created_at,author_id,solved_post_id").eq("slug", slug).maybeSingle(),
  ]);
  if (error) return <PageFrame><EmptyPanel as="h1" title="This discussion could not be loaded" description="The forum could not be reached. Nothing has changed on your side; please try again in a moment." actions={<><Link className="btn-secondary" href={`/forum/thread/${encodeURIComponent(slug)}`}>Try again</Link><Link className="btn-ghost" href="/forum">Back to the forum</Link></>} /></PageFrame>;
  if (!thread) notFound();
  const [{ data: category }, { data: posts, error: postsError }, { data: poll }] = await Promise.all([
    supabase.from("forum_categories").select("slug,name").eq("id", thread.category_id).maybeSingle(),
    supabase.from("forum_posts").select("id,author_id,body,state,created_at,edited_at").eq("thread_id", thread.id).order("created_at").limit(100),
    supabase.from("forum_polls").select("id,question,closes_at").eq("thread_id", thread.id).maybeSingle(),
  ]);
  const [{ data: options }, { data: results }, { data: voterRows }] = poll ? await Promise.all([
    supabase.from("forum_poll_options").select("id,label,sort_order").eq("poll_id", poll.id).order("sort_order"),
    supabase.from("forum_poll_results").select("option_id,vote_count").eq("poll_id", poll.id),
    user ? supabase.from("forum_poll_votes").select("option_id").eq("poll_id", poll.id).eq("voter_id", user.id) : Promise.resolve({ data: [] }),
  ]) : [{ data: [] }, { data: [] }, { data: [] }];
  const authors = [...new Set((posts ?? []).map((post) => post.author_id).filter((id): id is string => Boolean(id)))];
  const { data: profiles } = authors.length ? await supabase.from("profiles").select("user_id,handle,display_name,is_verified,verified_at,deleted_at,avatar_key").in("user_id", authors) : { data: [] };
  const profileById = new Map((profiles ?? []).map((profile) => [profile.user_id, profile]));
  const counts = new Map((results ?? []).map((row) => [row.option_id, row.vote_count]));
  const totalVotes = [...counts.values()].reduce((sum, count) => sum + count, 0);
  const hasVoted = Boolean(voterRows?.length);
  const reactionMap = new Map<string, ReactionSummary>();
  const postIds = (posts ?? []).map((post) => post.id);
  const [reactionResult, viewResult, followResult, staffResult] = await Promise.all([
    postIds.length ? Promise.resolve(supabase.rpc("forum_reaction_breakdown", { p_post_ids: postIds })).catch(() => null) : Promise.resolve(null),
    Promise.resolve(supabase.rpc("forum_thread_view_counts", { p_thread_ids: [thread.id] })).catch(() => null),
    user ? Promise.resolve(supabase.from("forum_thread_follows").select("thread_id").eq("thread_id", thread.id).eq("user_id", user.id).maybeSingle()).catch(() => null) : Promise.resolve(null),
    user && thread.author_id !== user.id ? Promise.resolve(supabase.rpc("has_capability", { p_capability: "moderation.review" })).catch(() => null) : Promise.resolve(null),
  ]);
  if (reactionResult && !reactionResult.error && Array.isArray(reactionResult.data)) {
    for (const row of reactionResult.data as unknown[]) {
      const summary = parseReactionSummary(row);
      if (summary.post_id) reactionMap.set(summary.post_id, { counts: summary.counts, mine: summary.mine });
    }
  }
  const views = viewResult && !viewResult.error && Array.isArray(viewResult.data) ? Number((viewResult.data[0] as { views?: number } | undefined)?.views ?? 0) : 0;
  const followingThread = Boolean(followResult && !followResult.error && followResult.data);
  const canChooseAnswer = Boolean(user && (thread.author_id === user.id || (staffResult && !staffResult.error && staffResult.data === true)));
  const solvedPost = thread.solved_post_id ? (posts ?? []).find((post) => post.id === thread.solved_post_id && post.state !== "deleted") ?? null : null;
  const canReply = user !== null && thread.state === "open";
  const pollOpen = thread.state === "open" && (!poll?.closes_at || new Date(poll.closes_at).getTime() > Date.now());
  const signIn = `/login?next=${encodeURIComponent(`/forum/thread/${slug}`)}`;
  return <PageFrame className={`ui-stack forum-shell ${styles.threadShell}`}>
    {user && thread.state === "open" ? <ForumReadPing threadId={thread.id} /> : null}
    <nav className={styles.threadBar} aria-label="Conversation header">
      <span className={styles.railAvatar} aria-hidden="true">{thread.title.trim().slice(0, 1).toLocaleUpperCase("en-NG")}</span>
      <div className={styles.threadBarCopy}>
        <h1 className={styles.threadTitle}>{thread.title}</h1>
        <p className={styles.threadBarMeta}>{category ? <Link className={styles.threadChannel} href={`/forum/category/${encodeURIComponent(category.slug)}`}>{category.name}</Link> : null}{category ? "\u00a0· " : ""}{(posts ?? []).length} {(posts ?? []).length === 1 ? "message" : "messages"}{"\u00a0· "}{thread.state === "locked" ? "Locked" : "Open"}{views > 0 ? <>{"\u00a0· "}{viewsLabel(views)}</> : null}</p>
      </div>
      <span className={styles.threadState}>{solvedPost ? <a className={styles.solvedPill} href={`#post-${solvedPost.id}`}>✓ Solved</a> : null}{thread.state === "locked" ? <StatusBadge tone="warning">Locked</StatusBadge> : <StatusBadge tone="success">Open</StatusBadge>}{user ? <form action={setThreadFollow} className={styles.followForm}><input type="hidden" name="thread_id" value={thread.id} /><input type="hidden" name="thread_slug" value={thread.slug} /><input type="hidden" name="follow" value={followingThread ? "0" : "1"} /><button type="submit" className={followingThread ? styles.followOn : styles.followOff} aria-pressed={followingThread} title={followingThread ? "You get a notification when someone replies. Select to stop." : "Get a notification when someone replies."}>{followingThread ? "🔔 Following" : "🔕 Follow"}</button></form> : null}</span>
    </nav>
    <div className={`ui-stack-sm ${styles.threadNotices}`} aria-live="polite">{notice.posted ? <Notice role="status" tone="success">Your reply was posted.</Notice> : null}{notice.reported ? <Notice role="status" tone="success">Your report was submitted for moderator review.</Notice> : null}{notice.voted ? <Notice role="status" tone="success">Your vote was recorded.</Notice> : null}{notice.deleted ? <Notice role="status" tone="success">Your message was removed.</Notice> : null}{notice.solved ? <Notice role="status" tone="success">Marked as the answer.</Notice> : null}{notice.unsolved ? <Notice role="status" tone="success">The answer was cleared.</Notice> : null}{notice.following ? <Notice role="status" tone="success">You'll be notified about new replies.</Notice> : null}{notice.muted ? <Notice role="status" tone="success">You won't be notified about new replies here.</Notice> : null}{notice.forum_error ? <Notice role="alert" tone="danger">{notice.forum_error}</Notice> : null}</div>
    {poll ? <section className={styles.pollCard} aria-labelledby="poll-question">
      <div><h2 id="poll-question">{poll.question}</h2><p className="ui-meta">{totalVotes} {totalVotes === 1 ? "vote" : "votes"} · totals only; ballots are private</p></div>
      {pollOpen && user && !hasVoted ? <form action={voteInPoll} className="ui-stack-sm"><input type="hidden" name="poll_id" value={poll.id} /><input type="hidden" name="thread_slug" value={thread.slug} /><fieldset className="ui-stack-sm"><legend className="sr-only">Choose one answer</legend>{(options ?? []).map((option) => <label key={option.id} className={styles.pollOption}><input type="radio" name="option_id" value={option.id} required />{option.label}</label>)}</fieldset><SubmitButton pendingLabel="Submitting…" className="btn-primary" useLegacyClasses>Submit vote</SubmitButton></form> : null}
      {pollOpen && !user ? <p><Link className="ui-text-link" href={signIn}>Sign in to vote</Link></p> : null}
      {(!pollOpen || hasVoted) ? <ul className={styles.pollResults} aria-label="Poll results">{(options ?? []).map((option) => { const count = counts.get(option.id) ?? 0; const percent = totalVotes ? Math.round(count * 100 / totalVotes) : 0; return <li key={option.id}><div className={styles.pollResultRow}><span>{option.label}{voterRows?.some((row) => row.option_id === option.id) ? " — your choice" : ""}</span><span className="ui-number">{count} ({percent}%)</span></div><div className={styles.pollTrack} aria-hidden="true"><span style={{ width: `${percent}%` }} /></div></li>; })}</ul> : null}
      {!pollOpen ? <p className="ui-muted">Voting is closed.</p> : null}
    </section> : null}
    <section aria-label="Messages">{postsError ? <Notice role="status" tone="warning">Posts could not be loaded. Please try again later.</Notice> : !posts?.length ? <EmptyPanel title="No visible posts" description="There are no posts available to show in this discussion." /> : <ol className={styles.bubbleList}>{posts.map((post, index) => {
      const profile = post.author_id ? profileById.get(post.author_id) : null;
      const verified = profile?.is_verified && profile.verified_at && new Date(profile.verified_at).getTime() <= Date.now() && !profile.deleted_at;
      const own = Boolean(user && post.author_id && post.author_id === user.id);
      const avatar = profile && !profile.deleted_at ? publicMediaUrl(profile.avatar_key) : null;
      const bubbleClass = post.state === "deleted" ? styles.bubbleDeleted : own ? styles.bubbleOwn : styles.bubble;
      const isAnswer = solvedPost?.id === post.id;
      const href = profile && !profile.deleted_at ? memberHref(profile.handle) : null;
      const authorName = profile && !profile.deleted_at ? (profile.display_name || `@${profile.handle}`) : "Community member";
      return <li key={post.id} id={index === posts.length - 1 ? "latest" : `post-${post.id}`} data-post-id={post.id} className={styles.bubbleRow} data-answer={isAnswer ? "true" : undefined} data-own={own ? "true" : undefined} aria-label={`Post ${index + 1}`}>
        {post.state === "deleted"
          ? <div className={bubbleClass}><p className="ui-meta"><em>This post was removed.</em></p></div>
          : <>
            {href ? <Link className={styles.bubbleAvatar} href={href} aria-hidden="true" tabIndex={-1}>{avatar ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={avatar} alt="" width={34} height={34} className={styles.postAvatar} /> : (profile && !profile.deleted_at ? (profile.display_name || profile.handle || "").trim().slice(0, 1).toLocaleUpperCase("en-NG") : "") || "•"}</Link> : <span className={styles.bubbleAvatar} aria-hidden="true">{avatar ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={avatar} alt="" width={34} height={34} className={styles.postAvatar} /> : "•"}</span>}
            <div className={bubbleClass}>
              {isAnswer ? <span className={styles.answerBadge}>✓ Answer</span> : null}
              <span className={styles.bubbleByline}>
                {href ? <Link className={styles.bubbleAuthor} href={href}><strong>{authorName}</strong> <span className={styles.bubbleHandle}>@{profile?.handle}</span></Link> : <strong>{authorName}</strong>}
                {verified ? <span className={styles.verifiedStamp}>Verified</span> : null}
              </span>
              <PostBody body={post.body} />
              <span className={styles.bubbleFoot}><time dateTime={post.created_at}>{formatLagosDateTime(post.created_at)} Epe time</time>{post.edited_at ? <span title={`Edited ${formatLagosDateTime(post.edited_at)} Epe time`}> · edited</span> : null}</span>
              <ReactionBar postId={post.id} initial={reactionMap.get(post.id) ?? { counts: {}, mine: null }} signedIn={Boolean(user)} />
              <span className={styles.postTools}>
                {canReply ? <QuoteButton author={authorName} body={post.body} /> : null}
                {own && thread.state === "open" && canEditPost(post.created_at) ? <PostEditor postId={post.id} threadSlug={thread.slug} body={post.body} /> : null}
                {canChooseAnswer && index > 0 ? <form action={markSolved} className={styles.inlineForm}><input type="hidden" name="thread_id" value={thread.id} /><input type="hidden" name="thread_slug" value={thread.slug} /><input type="hidden" name="post_id" value={isAnswer ? "" : post.id} /><button type="submit" className={styles.postTool}>{isAnswer ? "Clear answer" : "Mark as answer"}</button></form> : null}
              </span>
              {own ? <form action={deleteOwnPost} className="ui-mt-2"><input type="hidden" name="post_id" value={post.id} /><input type="hidden" name="thread_slug" value={thread.slug} /><SubmitButton pendingLabel="Deleting…" className="btn-ghost" useLegacyClasses>Delete my message</SubmitButton></form> : null}
              {user ? <details className={styles.bubbleReport}><summary>Report</summary><form action={reportPost} className="ui-stack-sm"><input type="hidden" name="post_id" value={post.id} /><input type="hidden" name="thread_slug" value={thread.slug} /><div className="ui-field"><label className="label" htmlFor={`reason-${post.id}`}>Reason</label><select className="input" id={`reason-${post.id}`} name="reason" required><option value="">Choose a reason</option><option value="spam">Spam</option><option value="harassment">Harassment</option><option value="hate">Hate</option><option value="misinformation">Misinformation</option><option value="privacy">Privacy concern</option><option value="other">Other</option></select></div><div className="ui-field"><label className="label" htmlFor={`note-${post.id}`}>Note (optional)</label><textarea className="input" id={`note-${post.id}`} name="note" maxLength={1000} rows={3} /></div><SubmitButton pendingLabel="Reporting…" className="btn-secondary" useLegacyClasses>Submit report</SubmitButton></form></details> : null}
            </div>
          </>}
      </li>;
    })}</ol>}</section>
    {canReply ? <ReplyComposer threadId={thread.id} threadSlug={thread.slug} /> : user && thread.state === "locked" ? <Notice tone="neutral">This discussion is locked. New replies are closed.</Notice> : !user ? <Notice tone="neutral">Sign in to reply or report a post. <Link className="ui-text-link" href={signIn}>Sign in</Link></Notice> : null}
  </PageFrame>;
}
