"use client";

import { useEffect, useState } from "react";
import Link from "./site-link";
import type { FollowTopicType } from "../app/follow-actions";
import FollowToggle from "./follow-toggle";
import { useMember } from "../lib/use-member";

/**
 * Follow a channel or news topic. The page around it is shared by every visitor
 * (cached), so whether this reader is signed in and already follows the topic is
 * read here in the browser, from their own follow row only.
 */
export default function FollowButton({ topicType, topicId, returnTo }: { topicType: FollowTopicType; topicId: string; returnTo: string }) {
  const member = useMember();
  // Keyed by topic and account, so a previous topic's or account's answer is never shown.
  const [following, setFollowing] = useState<{ topic: string; user: string; value: boolean } | null>(null);
  useEffect(() => {
    if (!member.signedIn || !member.userId) { setFollowing(null); return; }
    const user = member.userId;
    let active = true;
    void import("../lib/supabase.client").then(async ({ createClient }) => {
      const db = createClient();
      const { data: { session } } = await db.auth.getSession();
      if (session?.user?.id !== user) return;
      const { data } = await db.from("topic_follows").select("topic_id")
        .eq("user_id", session.user.id).eq("topic_type", topicType).eq("topic_id", topicId).maybeSingle();
      if (active) setFollowing({ topic: topicId, user, value: Boolean(data) });
    }).catch(() => { if (active) setFollowing({ topic: topicId, user, value: false }); });
    return () => { active = false; };
  }, [member.signedIn, member.userId, topicType, topicId]);
  if (!member.ready) return <span className="btn-secondary" aria-hidden="true" style={{ visibility: "hidden" }}>Follow topic</span>;
  if (!member.signedIn) return <Link className="btn-secondary" href={`/login?next=${encodeURIComponent(returnTo)}`}>Follow topic</Link>;
  if (following?.topic !== topicId || following.user !== member.userId) return <span className="btn-secondary" aria-hidden="true" style={{ visibility: "hidden" }}>Follow topic</span>;
  return <FollowToggle key={`${following.user}:${topicId}`} topicType={topicType} topicId={topicId} initialFollowing={following.value} />;
}
