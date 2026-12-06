import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { createClient } from "../../../lib/supabase";
import { PageFrame } from "../../../components/design-system";
import { UUID_PATTERN, parseConversationInfo, type DirectMessage } from "../../../lib/member-social";
import Conversation from "./conversation";
import styles from "../../members/social.module.css";

export const metadata: Metadata = { title: "Conversation · EPE LAWA", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/** One private conversation. Rows are read through RLS: only the two participants can see them. */
export default async function ConversationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID_PATTERN.test(id)) notFound();
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/messages/${id}`)}`);
  const [{ data: infoData }, { data: messageRows }] = await Promise.all([
    supabase.rpc("dm_conversation_info", { p_conversation_id: id }),
    supabase.from("dm_messages").select("id,conversation_id,sender_id,body,created_at,edited_at,deleted_at").eq("conversation_id", id).order("created_at", { ascending: false }).limit(50),
  ]);
  const info = parseConversationInfo(infoData);
  if (!info) notFound();
  const messages = ((messageRows ?? []) as DirectMessage[]).reverse();
  return <PageFrame className={styles.shell}>
    <Conversation info={info} initialMessages={messages} userId={user.id} hasOlder={(messageRows ?? []).length === 50} />
  </PageFrame>;
}
