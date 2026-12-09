/**
 * Admin mode → Danger zone (owner only). The same four buttons as the website:
 * delete all files, all backups, all news, or all content. Each one asks you to
 * type a short phrase word for word, then asks once more. Accounts, staff, roles
 * and settings are never touched.
 */
import { useState } from "react";
import { View } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { AppText } from "../../src/components/ui/text";
import { Button } from "../../src/components/ui/button";
import { TextField } from "../../src/components/ui/text-field";
import { confirmDialog } from "../../src/components/ui/dialog";
import { haptic } from "../../src/lib/haptics";
import { adminAction, adminErrorText } from "../../src/features/admin/api";
import { AdminGate, AdminScreen, Banner, Card, adminStyles, type Tone } from "../../src/features/admin/ui";

type Danger = "files" | "backups" | "news" | "data";

const ITEMS: Array<{ key: Danger; title: string; what: string; keeps: string; phrase: string }> = [
  {
    key: "files",
    title: "Delete all files",
    what: "Every uploaded photo and file: story pictures, business logos, profile pictures, event posters.",
    keeps: "Backups are left alone. Text stays, but pictures will be missing.",
    phrase: "DELETE ALL FILES",
  },
  {
    key: "backups",
    title: "Delete all backups",
    what: "Every saved copy of the database.",
    keeps: "The live website is not changed. You can no longer go back to an older copy.",
    phrase: "DELETE ALL BACKUPS",
  },
  {
    key: "news",
    title: "Delete all news",
    what: "Every news story, with its comments, likes and views, and the pictures uploaded for it.",
    keeps: "Everything else stays: chats, businesses, events, accounts.",
    phrase: "DELETE ALL NEWS",
  },
  {
    key: "data",
    title: "Delete everything",
    what: "All content and activity: news, chats, comments, businesses, events, tickets and activity logs.",
    keeps: "Every account, profile, staff role and setting stays exactly as it is, and so does the audit trail of staff actions. Use “Delete all files” as well to remove pictures.",
    phrase: "DELETE ALL DATA",
  },
];

export default function AdminDanger() {
  return (
    <AdminGate capability="staff.roles.manage">
      <DangerZone />
    </AdminGate>
  );
}

function DangerZone() {
  const [notice, setNotice] = useState<{ tone: Tone; text: string } | null>(null);
  return (
    <AdminScreen title="Danger zone" subtitle="Owner only. These cannot be undone.">
      {notice ? <Banner tone={notice.tone} text={notice.text} onClose={() => setNotice(null)} /> : null}
      <Banner tone="warning" text="Make a backup first (Backups, in admin) if you might want anything back. Keep the app open until you see “Done”." />
      {ITEMS.map((item) => <DangerCard key={item.key} item={item} onDone={setNotice} />)}
    </AdminScreen>
  );
}

function DangerCard({ item, onDone }: { item: (typeof ITEMS)[number]; onDone: (notice: { tone: Tone; text: string }) => void }) {
  const client = useQueryClient();
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const matches = typed.trim() === item.phrase;

  async function run() {
    const ok = await confirmDialog({ title: `${item.title}?`, message: `${item.what} This cannot be undone.`, confirmLabel: item.title, destructive: true, icon: "warning-outline" });
    if (!ok) return;
    setBusy(true);
    try {
      const result = await adminAction(`danger.${item.key}`, { confirm: typed.trim() }, 70_000);
      onDone({ tone: result.ok ? "success" : "danger", text: result.message ?? (result.ok ? "Done." : "Nothing was deleted.") });
      if (result.ok) {
        haptic.success();
        setTyped("");
        void client.invalidateQueries();
      } else {
        haptic.warning();
      }
    } catch (error) {
      onDone({ tone: "danger", text: adminErrorText(error) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card tone="danger">
      <AppText variant="subtitle">{item.title}</AppText>
      <AppText variant="small">{item.what}</AppText>
      <AppText variant="small" tone="muted">{item.keeps}</AppText>
      <View style={adminStyles.gap}>
        <TextField label={`Type ${item.phrase} to confirm`} value={typed} onChangeText={setTyped} autoCapitalize="characters" autoCorrect={false} maxLength={40} />
        <Button label={item.title} variant="danger" icon="trash-outline" loading={busy} disabled={!matches} onPress={() => void run()} />
      </View>
    </Card>
  );
}

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
