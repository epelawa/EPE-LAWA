import { useCallback, useEffect, useState } from "react";
import { ScrollView, StyleSheet, Switch, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { DetailHeader, DETAIL_BAR_HEIGHT } from "../src/components/ui/detail-header";
import { AppText } from "../src/components/ui/text";
import { Button } from "../src/components/ui/button";
import { TextField } from "../src/components/ui/text-field";
import { Group, Row, toggleColors } from "../src/components/ui/settings-rows";
import { showToast } from "../src/components/ui/dialog";
import { colors, spacing } from "../src/theme";
import { useAuth } from "../src/stores/auth";
import { errorMessage } from "../src/lib/errors";
import { communicationPreferencesSet, privacyGet } from "../src/features/chat/api";
import { birthdayEmailSwitchDisabled, validBirthDate } from "../src/features/settings/communication-core";

export default function CommunicationPreferences() {
  const insets = useSafeAreaInsets();
  const session = useAuth((state) => state.session);
  const [month, setMonth] = useState("");
  const [day, setDay] = useState("");
  const [birthdayEmails, setBirthdayEmails] = useState(false);
  const [checkinEmails, setCheckinEmails] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!session) { setLoading(false); return; }
    setLoading(true);
    try {
      const preferences = await privacyGet();
      setMonth(preferences.birth_month == null ? "" : String(preferences.birth_month));
      setDay(preferences.birth_day == null ? "" : String(preferences.birth_day));
      setBirthdayEmails(preferences.birthday_emails === true);
      setCheckinEmails(preferences.checkin_emails === true);
      setProblem(null);
    } catch (error) {
      setProblem(errorMessage(error));
    } finally {
      setLoading(false);
    }
  }, [session]);

  useEffect(() => { void load(); }, [load]);

  const save = async () => {
    if (!validBirthDate(month, day)) {
      setProblem("Enter a valid month and day, or leave both blank. February 29 is allowed.");
      return;
    }
    if (birthdayEmails && (!month || !day)) {
      setProblem("Add your birth month and day before turning on birthday emails.");
      return;
    }
    setSaving(true);
    setProblem(null);
    try {
      await communicationPreferencesSet({
        birthMonth: month ? Number(month) : null,
        birthDay: day ? Number(day) : null,
        birthdayEmails,
        checkinEmails,
      });
      showToast("Email preferences saved", { icon: "checkmark-circle-outline" });
      await load();
    } catch (error) {
      setProblem(errorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  return <View style={styles.screen}>
    <DetailHeader title="Email preferences" />
    <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingTop: insets.top + DETAIL_BAR_HEIGHT + spacing.lg, paddingBottom: insets.bottom + spacing.xxl, gap: spacing.md }}>
      {!session ? <AppText variant="body">Sign in to manage your private birthday and check-in email preferences.</AppText> : loading ? <AppText variant="body">Loading your preferences…</AppText> : <>
        <Group label="Private birthday details">
          <Row icon="calendar-outline" label="Birth month and day" note="Private: never shown on your public profile. Leave both blank to remove them." />
          <View style={styles.fields}>
            <View style={styles.field}><TextField label="Month (1–12)" value={month} onChangeText={setMonth} keyboardType="number-pad" maxLength={2} /></View>
            <View style={styles.field}><TextField label="Day (1–31)" value={day} onChangeText={setDay} keyboardType="number-pad" maxLength={2} /></View>
          </View>
        </Group>
        <Group label="Optional emails">
          <Row icon="mail-outline" label="Birthday emails" note={month && day ? "A separate opt-in for your birthday" : birthdayEmails ? "Turn off birthday emails before clearing the date" : "Add a birth month and day first"} right={<Switch value={birthdayEmails} disabled={birthdayEmailSwitchDisabled(month, day, birthdayEmails)} onValueChange={setBirthdayEmails} {...toggleColors} accessibilityLabel="Birthday emails" />} />
          <Row icon="chatbubble-ellipses-outline" label="Check-in emails" note="Occasional community check-ins, with a private unsubscribe link" right={<Switch value={checkinEmails} onValueChange={setCheckinEmails} {...toggleColors} accessibilityLabel="Check-in emails" />} />
        </Group>
        <AppText variant="caption">Your choices are private and can be changed here or through the unsubscribe link in any email. Check-in emails are capped by the community delivery budget.</AppText>
        {problem ? <AppText variant="small" tone="danger" accessibilityLiveRegion="polite">{problem}</AppText> : null}
        <Button label={saving ? "Saving…" : "Save preferences"} disabled={saving} onPress={() => void save()} fullWidth />
      </>}
    </ScrollView>
  </View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  fields: { flexDirection: "row", gap: spacing.md, paddingHorizontal: spacing.md, paddingBottom: spacing.md },
  field: { flex: 1 },
});

export { RouteErrorBoundary as ErrorBoundary } from "../src/components/ui/route-error";
