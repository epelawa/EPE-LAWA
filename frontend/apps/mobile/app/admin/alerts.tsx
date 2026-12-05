/**
 * Admin mode → Alert everyone. One message to all members: a push alert to every
 * phone and browser with news alerts on, an in-app message in their inbox, or both.
 * Only the owner or a role administrator can send (checked by the server).
 */
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AppText } from "../../src/components/ui/text";
import { Button } from "../../src/components/ui/button";
import { TextField } from "../../src/components/ui/text-field";
import { confirmDialog } from "../../src/components/ui/dialog";
import { haptic } from "../../src/lib/haptics";
import { adminAction, adminErrorText } from "../../src/features/admin/api";
import { AdminGate, AdminScreen, Banner, Card, Meta, Section, ToggleRow, type Tone } from "../../src/features/admin/ui";

export default function AdminAlerts() {
  return (
    <AdminGate capability="staff.roles.manage">
      <Alerts />
    </AdminGate>
  );
}

function Alerts() {
  const client = useQueryClient();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [url, setUrl] = useState("");
  const [push, setPush] = useState(true);
  const [inApp, setInApp] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: Tone; text: string } | null>(null);
  const valid = title.trim().length >= 3 && title.trim().length <= 140 && body.trim().length >= 3 && body.trim().length <= 1000 && (push || inApp);

  async function send() {
    const ways = [push ? "a push alert to every phone and browser with news alerts on" : "", inApp ? "an in-app message to every member" : ""].filter(Boolean).join(" and ");
    const ok = await confirmDialog({ title: "Send to everyone?", message: `This sends ${ways}. It cannot be taken back.`, confirmLabel: "Send now", icon: "megaphone-outline" });
    if (!ok) return;
    setBusy(true);
    setNotice(null);
    try {
      const result = await adminAction("alerts.send", { title: title.trim(), body: body.trim(), url: url.trim(), push, inApp }, 60_000);
      setNotice({ tone: result.ok ? "success" : "danger", text: result.message ?? (result.ok ? "Sent." : "Nothing was sent.") });
      if (result.ok) {
        haptic.success();
        setTitle("");
        setBody("");
        setUrl("");
        void client.invalidateQueries({ queryKey: ["notifications"] });
      }
    } catch (error) {
      setNotice({ tone: "danger", text: adminErrorText(error) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <AdminScreen title="Alert everyone" subtitle="Push alert and in-app message">
      {notice ? <Banner tone={notice.tone} text={notice.text} onClose={() => setNotice(null)} /> : null}
      <Section title="Message">
        <Card>
          <TextField label="Title" value={title} onChangeText={setTitle} maxLength={140} placeholder="Road closure on Lagos Road" />
          <TextField label="Message" value={body} onChangeText={setBody} multiline maxLength={1000} placeholder="Ita Opo to Oke Balogun is closed until 6 pm for repairs." />
          <TextField label="Open when tapped (optional)" hint="A page on epelawa.com, like /news/road-closure" value={url} onChangeText={setUrl} autoCapitalize="none" autoCorrect={false} maxLength={300} />
          <Meta>{title.trim().length}/140 · {body.trim().length}/1000</Meta>
        </Card>
      </Section>
      <Section title="Send as">
        <Card>
          <ToggleRow label="Push alert" note="To phones and browsers with news alerts switched on" value={push} onChange={setPush} />
          <ToggleRow label="In-app message" note="Into every member's notifications inbox" value={inApp} onChange={setInApp} />
        </Card>
      </Section>
      <Section title="Preview">
        <Card tone="info">
          <AppText variant="subtitle" numberOfLines={1}>{title.trim() || "Your title"}</AppText>
          <AppText variant="small" tone="muted" numberOfLines={3}>{body.trim() || "Your message appears here, as people see it on their lock screen."}</AppText>
        </Card>
      </Section>
      <Button label={busy ? "Sending…" : "Send to everyone"} icon="megaphone" loading={busy} disabled={!valid || busy} onPress={() => void send()} fullWidth />
      <Meta>Use alerts for news that matters to everyone in Epe. Too many alerts make people switch them off.</Meta>
    </AdminScreen>
  );
}

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
