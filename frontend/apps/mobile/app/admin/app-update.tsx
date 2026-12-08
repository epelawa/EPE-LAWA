/**
 * Admin mode → App updates. Sets the newest version in the store (people on
 * older builds see the update popup with "Remind me later"), an optional
 * minimum version (older builds must update: no "Remind me later"), the
 * "What's new" note shown in the popup and, for later, the App Store link.
 * Saved through staff_setting_set('app.update'), which re-checks every rule.
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AppText } from "../../src/components/ui/text";
import { Button } from "../../src/components/ui/button";
import { showToast } from "../../src/components/ui/dialog";
import { haptic } from "../../src/lib/haptics";
import { adminErrorText, staffRpc } from "../../src/features/admin/api";
import { Actions, AdminGate, AdminScreen, Banner, Card, Failed, Loading, Meta, Section, ToggleRow } from "../../src/features/admin/ui";
import { fetchStorePolicy, STORE_POLICY_KEY } from "../../src/features/listings/store-policy";
import { Field } from "../../src/features/admin/form";
import { updateFormProblem, updatePayload, type UpdateSettings } from "../../src/features/app-update/decide";
import { currentAppBuild, currentAppVersion, fetchUpdateSettings, useAppUpdate } from "../../src/features/app-update/store";

export default function AdminAppUpdate() {
  return (
    <AdminGate capability="admin.access">
      <AppUpdateSettings />
    </AdminGate>
  );
}

function AppUpdateSettings() {
  const data = useQuery({ queryKey: ["admin", "app-update"], queryFn: fetchUpdateSettings });
  const [form, setForm] = useState<UpdateSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const value = form ?? data.data ?? null;
  const thisVersion = currentAppVersion();
  const thisBuild = currentAppBuild();

  if (data.isLoading || !value) {
    return (
      <AdminScreen title="App updates">
        {data.error ? <Failed error={data.error} onRetry={() => void data.refetch()} /> : <Loading />}
      </AdminScreen>
    );
  }

  const problem = updateFormProblem(value);
  const save = async () => {
    if (problem) {
      showToast(problem);
      return;
    }
    setBusy(true);
    try {
      await staffRpc("staff_setting_set", { p_key: "app.update", p_value: updatePayload(value) });
      haptic.success();
      showToast("App update settings saved");
      setForm(null);
      await data.refetch();
      void useAppUpdate.getState().check({ force: true });
    } catch (error) {
      showToast(adminErrorText(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdminScreen title="App updates" subtitle="The popup people see when a newer version is out" onRefresh={async () => { setForm(null); await data.refetch(); }}>
      <Section title="This phone">
        <Card>
          <AppText variant="body">Version {thisVersion ?? "unknown"}{thisBuild ? ` (build ${thisBuild})` : ""}</AppText>
          <Meta>Every production build gets the next version automatically (1.0.1, 1.0.2, …). Once a build is live in the Play Store, enter its version as the latest below.</Meta>
        </Card>
      </Section>

      <Section title="Update popup" note="Phones check after the splash and when the app comes back to the front.">
        <Card>
          <Field
            label="Latest version"
            value={value.latestVersion}
            onChangeText={(latestVersion) => setForm({ ...value, latestVersion: latestVersion.replace(/[^\d.]/g, "") })}
            placeholder="1.1.0"
            keyboardType="decimal-pad"
            hint="The version now in the Play Store. Phones with an older version see the popup with “Remind me later” (it comes back after a day). Leave empty for no popup."
          />
          <Actions>
            <Button label="Use this phone’s version" size="sm" variant="secondary" icon="phone-portrait-outline" disabled={!thisVersion} onPress={() => thisVersion && setForm({ ...value, latestVersion: thisVersion })} />
          </Actions>
          <Field
            label="Minimum version (must update)"
            value={value.minVersion}
            onChangeText={(minVersion) => setForm({ ...value, minVersion: minVersion.replace(/[^\d.]/g, "") })}
            placeholder="Empty: never forced"
            keyboardType="decimal-pad"
            hint="Older versions get the popup without “Remind me later” and cannot use the app until they update."
          />
          {value.minVersion.trim() ? (
            <Banner tone="warning" text="Set a minimum only after the new version is live in the Play Store. Otherwise people on older versions are stuck until it is." />
          ) : null}
          <Field
            label="What’s new (optional)"
            value={value.notes}
            onChangeText={(notes) => setForm({ ...value, notes })}
            multiline
            maxLength={500}
            placeholder="For example: Faster Map AI, a new tour of the app and bug fixes."
            hint={`${value.notes.length} of 500 characters. Shown in the popup.`}
          />
          <Field
            label="App Store link (iPhone, later)"
            value={value.iosUrl}
            onChangeText={(iosUrl) => setForm({ ...value, iosUrl: iosUrl.trim() })}
            placeholder="https://apps.apple.com/…"
            autoCapitalize="none"
            keyboardType="url"
            hint="Until this is set, iPhones never see the popup."
          />
          {problem ? <AppText variant="small" tone="danger">{problem}</AppText> : null}
          <Button label="Save" icon="save-outline" loading={busy} disabled={Boolean(problem) || !form} onPress={() => void save()} />
        </Card>
      </Section>

      <StorePolicySection />
    </AdminScreen>
  );
}

/** iPhone store policy (phase F): show listing prices and bank details on iOS, or keep them with the admin. */
function StorePolicySection() {
  const client = useQueryClient();
  const policy = useQuery({ queryKey: STORE_POLICY_KEY, queryFn: fetchStorePolicy });
  const [busy, setBusy] = useState(false);
  const on = policy.data?.iosListingPrices ?? false;
  const change = async (next: boolean) => {
    setBusy(true);
    try {
      await staffRpc("staff_setting_set", { p_key: "store.policy", p_value: { ios_listing_prices: next } });
      haptic.success();
      showToast(next ? "iPhones now show listing prices" : "iPhones no longer show listing prices");
      await client.invalidateQueries({ queryKey: STORE_POLICY_KEY });
    } catch (error) {
      showToast(adminErrorText(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section title="App Store payments" note="iPhone only. Android and the website always show prices.">
      <Card>
        <ToggleRow
          label="Show listing prices on iPhone"
          note="Off: iPhones send listings without a plan or price, hide amounts and bank details, and the admin agrees the plan with the owner. Turn on only once you have confirmed it meets the App Store rules."
          value={on}
          disabled={busy || policy.isLoading}
          onChange={(next) => void change(next)}
        />
      </Card>
    </Section>
  );
}

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
