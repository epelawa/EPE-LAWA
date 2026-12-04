import type { Metadata } from "next";
import { pageMetadata } from "../../lib/metadata";
import { getLiveSnapshot } from "../../lib/live-news";
import LiveViewer from "./live-viewer";
import styles from "./live.module.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = pageMetadata({
  title: "EPE LAWA Live",
  description: "Watch EPE LAWA live news broadcasts from Epe, follow breaking headlines and react as it happens.",
  path: "/live",
});

export default async function LivePage() {
  const snapshot = await getLiveSnapshot();
  return (
    <div className={styles.page}>
      <LiveViewer initial={snapshot.broadcast} ticker={snapshot.ticker} unavailable={snapshot.state === "error"} />
    </div>
  );
}
