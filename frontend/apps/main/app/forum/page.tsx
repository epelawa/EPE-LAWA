import type { Metadata } from "next";
import Link from "../../components/site-link";
import { publicDb } from "../../lib/supabase-public";
import { formatLagosDateTime } from "../../lib/dates";
import { EmptyPanel, Notice, PageFrame } from "../../components/design-system";
import { pageMetadata } from "../../lib/metadata";
import { formRateLimitedMessage, formRateUnavailableMessage } from "../../lib/form-server";
import { countActive } from "./active-count";
import ForumLiveCount from "./live-count";
import { ForumMemberProvider, ForumThreadRow, ForumUnreadPill, ForumWelcome } from "./forum-member";
import { escapePostgrestLikeTerm } from "../../lib/postgrest-search";
import { FORUM_SORT_LABEL, FORUM_SORTS, orderByIds, parseForumSort, type ForumSort } from "../../lib/member-social";
import { ForumMessagesLink } from "./social-links";
import styles from "./forum.module.css";

type Category = { id: string; slug: string; name: string; description: string | null; rules: string | null };
type Thread = { id: string; category_id: string; slug: string; title: string; post_count: number; last_activity_at: string | null; is_pinned: boolean; solved_post_id: string | null };

type SearchParams = { forum_error?: string | string[]; sort?: string | string[]; q?: string | string[] };

export const metadata: Metadata = pageMetadata({ title: "Forum", description: "A moderated space for Epe community discussions, questions and replies.", path: "/forum" });

export default async function ForumPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const requestedError = typeof params.forum_error === "string" ? params.forum_error : "";
  const requestedSort = typeof params.sort === "string" ? params.sort : "";
  const sort: ForumSort = parseForumSort(requestedSort);
  const requestedQuery = typeof params.q === "string" ? params.q.trim().slice(0, 80) : "";
  const searchQuery = requestedQuery ? requestedQuery : "";
  const sortHref = (value: ForumSort) => {
    const query = searchQuery ? `&q=${encodeURIComponent(searchQuery)}` : "";
    return value === sort ? undefined : `/forum?sort=${value}${query}`;
  };
  const safeErrors = new Set([
    "Check the category, title, and post text.",
    "A poll needs a question and 2–10 distinct options within the stated limits.",
    "The thread could not be created. Your account may need an active member profile.",
    "The thread was created but its page could not be opened.",
    "Write a reply of up to 20,000 characters.",
    "Your reply could not be posted. The thread may be locked or your membership may be inactive.",
    formRateLimitedMessage,
    formRateUnavailableMessage,
  ]);
  const actionError = safeErrors.has(requestedError) ? requestedError : null;
  let categories: Category[] = [];
  let threads: Thread[] = [];
  let failed = false;
  const views = new Map<string, number>();
  try {
    // The listing is the same for everyone (no session read), so the CDN can share it;
    // the greeting and unread markers are added in the browser (forum-member.tsx).
    const supabase = publicDb();
    let threadRequest = supabase.from("forum_threads").select("id,category_id,slug,title,post_count,last_activity_at,is_pinned,solved_post_id")
      .in("state", ["open", "locked"]).is("deleted_at", null);
    // Trending: the database ranks recent replies, reactions and readers (forum_trending_threads).
    let trendingIds: string[] | null = null;
    if (sort === "trending" && !searchQuery) {
      const trending = await supabase.rpc("forum_trending_threads", { p_limit: 50, p_offset: 0, p_category_id: null });
      if (trending.error) throw trending.error;
      trendingIds = ((trending.data ?? []) as { thread_id: string }[]).map((row) => row.thread_id);
      threadRequest = threadRequest.in("id", trendingIds.length ? trendingIds : ["00000000-0000-0000-0000-000000000000"]);
    } else threadRequest = threadRequest.order("is_pinned", { ascending: false });
    if (sort === "newest") threadRequest = threadRequest.order("created_at", { ascending: false });
    else if (sort === "posts") threadRequest = threadRequest.order("post_count", { ascending: false });
    else threadRequest = threadRequest.order("last_activity_at", { ascending: false, nullsFirst: false });
    if (searchQuery) threadRequest = threadRequest.ilike("title", `%${escapePostgrestLikeTerm(searchQuery)}%`);
    const [categoryResult, threadResult] = await Promise.all([
      supabase.from("forum_categories").select("id,slug,name,description,rules").eq("is_active", true).order("sort_order").limit(50),
      threadRequest.limit(50),
    ]);
    if (categoryResult.error || threadResult.error) { console.error("forum public listing read failed", { code: categoryResult.error?.code ?? threadResult.error?.code }); failed = true; }
    else {
      categories = (categoryResult.data ?? []) as Category[];
      threads = (threadResult.data ?? []) as Thread[];
      if (trendingIds) threads = orderByIds(threads, trendingIds);
      if (threads.length) {
        const viewResult = await supabase.rpc("forum_thread_view_counts", { p_thread_ids: threads.map((thread) => thread.id) });
        if (!viewResult.error && Array.isArray(viewResult.data)) for (const row of viewResult.data as { thread_id?: string; views?: number }[]) if (row.thread_id) views.set(row.thread_id, Number(row.views ?? 0));
      }
    }
  } catch { failed = true; }
  const activeNow = countActive(threads);
  const categoryName = (id: string) => categories.find((category) => category.id === id)?.name ?? "Forum";
  const searched = Boolean(searchQuery);
  return <ForumMemberProvider withProfile withCategories><PageFrame className={`forum-shell ${styles.shell}`}>
    <header className={styles.appBar}>
      <div className={styles.appBarCopy}>
        <ForumWelcome />
      </div>
      <div className={styles.appBarActions}>
        <ForumLiveCount initialActive={activeNow} />
        <ForumMessagesLink />
        <Link className="btn-primary" href="/forum/new">Start a discussion</Link>
      </div>
    </header>
    {actionError ? <Notice role="alert" tone="danger">{actionError}</Notice> : null}
    {failed ? <EmptyPanel title="The forum could not be loaded" description="Please try again later. No discussion data is shown." /> : categories.length === 0 && threads.length === 0 ? <EmptyPanel title="No forum categories are available" description="Categories will appear here after moderators publish them." /> : <>
      <form className={styles.searchBar} action="/forum" method="get">
        <input className={styles.searchInput} type="search" name="q" defaultValue={searchQuery} placeholder="Search conversations" maxLength={80} aria-label="Search conversations" />
        {sort !== "active" ? <input type="hidden" name="sort" value={sort} /> : null}
        <button className={styles.searchButton} type="submit">Search</button>
        {searched ? <Link className={styles.searchClear} href="/forum">Clear</Link> : null}
      </form>
      <div className={styles.split}>
        <aside className={styles.rail} aria-label="Topics">
          <h2 className={styles.railTitle}>Channels</h2>
          <ul className={styles.railList}>
            <li><Link className={styles.railRow} href="/forum"><span className={styles.railAvatar} aria-hidden="true">★</span><span className={styles.railCopy} aria-current="true"><span className={styles.railName}>All conversations</span></span></Link></li>
            {categories.map((category) => <li key={category.id}>
              <Link className={styles.railRow} href={`/forum/category/${encodeURIComponent(category.slug)}`}>
                <span className={styles.railAvatar} aria-hidden="true">{category.name.trim().slice(0, 1).toLocaleUpperCase("en-NG")}</span>
                <span className={styles.railCopy}>
                  <span className={styles.railName}>{category.name}</span>
                  {category.description ? <span className={styles.railDesc}>{category.description}</span> : null}
                </span>
                <ForumUnreadPill categoryId={category.id} />
              </Link>
            </li>)}
          </ul>
        </aside>
        <section className={styles.stream} aria-labelledby="forum-threads">
          <div className={styles.streamHead}>
            <h2 className={styles.railTitle} id="forum-threads">{searched ? `Search: ${searchQuery}` : "Conversations"}</h2>
            <nav className={styles.sortRow} aria-label="Sort threads">
              {FORUM_SORTS.map((value) => {
                const href = sortHref(value);
                const label = FORUM_SORT_LABEL[value];
                return href
                  ? <Link key={value} className={styles.sortLink} href={href}>{label}</Link>
                  : <span key={value} className={styles.sortCurrent} aria-current="true">{label}</span>;
              })}
              <Link className={styles.sortLink} href="/forum/following">Following</Link>
            </nav>
          </div>
          {threads.length === 0 ? <EmptyPanel title={searched ? "No conversations match your search" : "No public threads yet"} description={searched ? "Try a shorter or different word." : "When the community starts a discussion, it will appear here."} /> : <ul className={styles.chatList}>{threads.map((thread) => {
            const initial = thread.title.trim().slice(0, 1).toLocaleUpperCase("en-NG") || "•";
            return <ForumThreadRow key={thread.id} threadId={thread.id} badge={<span className={styles.badge} aria-label={`${thread.post_count} ${thread.post_count === 1 ? "post" : "posts"}`}>{thread.post_count}</span>}>
              <span className={styles.avatar} aria-hidden="true">{initial}</span>
              <div className={styles.chatMain}>
                <h3 className={styles.chatTitle}><Link href={`/forum/thread/${encodeURIComponent(thread.slug)}`}>{thread.title}</Link>{thread.is_pinned ? <span className={styles.pinnedBadge}>Pinned</span> : null}{thread.solved_post_id ? <span className={styles.solvedBadge}>✓ Solved</span> : null}</h3>
                <p className={styles.chatMeta}>{categoryName(thread.category_id)}{thread.last_activity_at ? <> · <time dateTime={thread.last_activity_at}>{formatLagosDateTime(thread.last_activity_at)} Epe time</time></> : null}{views.get(thread.id) ? <span className={styles.viewsMeta}> · 👁 {views.get(thread.id)}</span> : null}</p>
              </div>
            </ForumThreadRow>;
          })}</ul>}
        </section>
      </div>
    </>}
    <p className={`ui-muted ${styles.guidelineNote}`}>Read the <Link className="ui-text-link" href="/guidelines">community guidelines</Link>.</p>
    <Link className={styles.fab} href="/forum/new" aria-label="Start a new discussion">+</Link>
  </PageFrame></ForumMemberProvider>;
}
