/**
 * Admin → Newsroom → News clean-up. When a month ends, that month's news is
 * deleted automatically, with its pictures (migration 20270129090000). Full
 * admins can switch it off or run it now; "Delete all news" stays in the
 * owner's Danger zone.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { Button } from "../../components/ui/button";
import { confirmDialog } from "../../components/ui/dialog";
import { adminAction, adminErrorText, staffRpc } from "./api";
import { Banner, Card, Meta, Section, when, type Tone } from "./ui";
import { YesNo } from "./form";

type Status = {
  enabled: boolean; cutoff: string; next_run: string; older: number; total: number; pictures_waiting: number;
  last: { at: string; kind: string; articles: number; pictures: number } | null;
};

const monthName = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "Africa/Lagos" });

export function NewsCleanup({ fullAdmin, onDone }: { fullAdmin: boolean; onDone: () => void }) {
  const router = useRouter();
  const status = useQuery({ queryKey: ["admin", "news-retention"], queryFn: () => staffRpc<Status>("staff_news_retention_status") });
  const [busy, setBusy] = useState<"toggle" | "run" | null>(null);
  const [notice, setNotice] = useState<{ tone: Tone; text: string } | null>(null);
  const s = status.data;
  if (!s) return null;

  const toggle = async (on: boolean) => {
    setBusy("toggle");
    try {
      await staffRpc("staff_news_retention_set", { p_enabled: on });
      setNotice({ tone: "success", text: on ? "Automatic clean-up is on." : "Automatic clean-up is off. Older news stays until you delete it." });
      await status.refetch();
    } catch (error) {
      setNotice({ tone: "danger", text: adminErrorText(error) });
    } finally {
      setBusy(null);
    }
  };

  const runNow = async () => {
    if (!(await confirmDialog({
      title: "Delete older news now?",
      message: `${s.older} ${s.older === 1 ? "story" : "stories"} from before ${monthName(s.cutoff)} will be deleted for good, with comments, likes, views and uploaded pictures. This can't be undone.`,
      confirmLabel: "Delete", destructive: true,
    }))) return;
    setBusy("run");
    try {
      const result = await adminAction("news.cleanup", {}, 60_000);
      setNotice({ tone: result.ok ? "success" : "danger", text: result.message ?? "Done." });
      await status.refetch();
      onDone();
    } catch (error) {
      setNotice({ tone: "danger", text: adminErrorText(error) });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Section title="News clean-up" note={s.enabled ? `When a month ends, its news is deleted. Next clean-up: ${when(s.next_run)}.` : "Automatic clean-up is off."}>
      <Card>
        {notice ? <Banner tone={notice.tone} text={notice.text} onClose={() => setNotice(null)} /> : null}
        {fullAdmin ? (
          <YesNo label="Delete news when its month ends" note="Stories, comments, likes, views and uploaded pictures. Only this month's news is kept." value={s.enabled} onChange={(on) => void toggle(on)} />
        ) : null}
        <Meta>{`${s.total} ${s.total === 1 ? "story" : "stories"} in total · ${s.older} from before ${monthName(s.cutoff)}${s.pictures_waiting ? ` · ${s.pictures_waiting} pictures waiting to be removed` : ""}`}</Meta>
        {s.last ? <Meta>{`Last clean-up ${when(s.last.at)}: ${s.last.articles} ${s.last.articles === 1 ? "story" : "stories"}, ${s.last.pictures} ${s.last.pictures === 1 ? "picture" : "pictures"}.`}</Meta> : null}
        {fullAdmin ? (
          <Button label={s.older ? `Delete ${s.older} older ${s.older === 1 ? "story" : "stories"} now` : "Run clean-up now"} icon="trash-outline" variant="secondary" loading={busy === "run"} disabled={Boolean(busy)} onPress={() => void runNow()} />
        ) : null}
        {fullAdmin ? <Button label="Delete all news (Danger zone)" icon="warning-outline" variant="ghost" onPress={() => router.push("/admin/danger" as never)} /> : null}
      </Card>
    </Section>
  );
}
