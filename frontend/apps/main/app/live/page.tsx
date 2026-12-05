import { cache } from "react";
import type { Metadata } from "next";
import { pageMetadata } from "../../lib/metadata";
import { getLiveReplays, getLiveSnapshot as readLiveSnapshot } from "../../lib/live-news";
import LiveViewer from "./live-viewer";
import Replays from "./replays";
import styles from "./live.module.css";

export const dynamic = "force-dynamic";
/** One read per request, shared by the link preview (metadata) and the page. */
const getLiveSnapshot = cache(readLiveSnapshot);

/** Link previews say what is on air right now (WhatsApp, Facebook, X read these tags). */
export async function generateMetadata(): Promise<Metadata> {
  const { broadcast } = await getLiveSnapshot();
  if (broadcast?.status === "live") {
    return pageMetadata({
      title: `LIVE: ${broadcast.title}`.slice(0, 110),
      description: (broadcast.summary || "Watch EPE LAWA live from Epe now — breaking headlines as they happen.").slice(0, 200),
      path: "/live",
    });
  }
  return pageMetadata({
    title: "EPE LAWA Live",
    description: "Watch EPE LAWA live news broadcasts from Epe, follow breaking headlines and react as it happens.",
    path: "/live",
  });
}

export default async function LivePage() {
  const [snapshot, replays] = await Promise.all([getLiveSnapshot(), getLiveReplays()]);
  return (
    <div className={styles.page}>
      <LiveViewer initial={snapshot.broadcast} ticker={snapshot.ticker} unavailable={snapshot.state === "error"} />
      <Replays replays={replays} />
    </div>
  );
}
