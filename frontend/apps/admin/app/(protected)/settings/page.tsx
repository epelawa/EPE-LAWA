import type { ReactNode } from "react";
import { PageFrame, PageIntro, Panel, StatusBadge, SectionHeading } from "@epelawa/ui";
import { DatabaseIcon, InboxIcon, WrenchIcon, ImageIcon, ShieldIcon, ChartIcon, BoltIcon, ClockIcon } from "@epelawa/ui";
import { createStaffClient } from "../../../lib/supabase";
import { systemReadiness } from "../../../lib/system-status";
import { setMaintenance } from "./maintenance-actions";
import { restoreOwnerAuthority } from "./owner-authority-actions";
import { saveAppUpdate, saveStorePolicy } from "./app-update-actions";
import BusySubmit from "../../../components/busy-submit";
import styles from "./settings.module.css";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

const stateLabel: Record<string, string> = {
  ready: "Ready",
  incomplete: "Needs setup",
  optional: "Optional",
  off: "Off",
};

const stateTone: Record<string, "success" | "warning" | "neutral"> = {
  ready: "success",
  incomplete: "warning",
  optional: "neutral",
  off: "neutral",
};

const shortcuts = [
  { label: "Backups", hint: "Snapshots and restore", href: "/backups" },
  { label: "Gallery & media", hint: "Photos and uploads", href: "/media" },
  { label: "Roles", hint: "Capabilities per role", href: "/roles" },
  { label: "Analytics", hint: "Reads and clicks", href: "/analytics" },
  { label: "Enquiries", hint: "Private inbox", href: "/enquiries" },
  { label: "Communication", hint: "Private birthdays and check-ins", href: "/settings/communication" },
];

const iconFor: Record<string, ReactNode> = {
  "Database backups": <DatabaseIcon size={22} />,
  "Backup automation": <BoltIcon size={22} />,
  "Newsletter sending": <InboxIcon size={22} />,
  "Web push": <ChartIcon size={22} />,
  "Firebase Cloud Messaging": <BoltIcon size={22} />,
  "Public media": <ImageIcon size={22} />,
  "Sentry monitoring": <ShieldIcon size={22} />,
  "Redis public cache": <BoltIcon size={22} />,
};

const shortcutIcon: Record<string, ReactNode> = {
  Backups: <DatabaseIcon size={22} />,
  "Gallery & media": <ImageIcon size={22} />,
  Roles: <ShieldIcon size={22} />,
  Analytics: <ChartIcon size={22} />,
  Enquiries: <InboxIcon size={22} />,
  Communication: <InboxIcon size={22} />,
};

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{maintenance?: string; authority?: string; appupdate?: string; storepolicy?: string}> }) {
  const params = await searchParams;
  const db = await createStaffClient();
  let authorized = false;
  { const { data, error } = await db.rpc("staff_full_admin"); authorized = !error && data === true; }
  if (!authorized) return <PageFrame><PageIntro title="Settings" description="Maintenance control and workspace status are for the owner and Super admins, or authorization could not be verified." /></PageFrame>;
  // Restoring owner authority is for the owner accounts themselves.
  const ownerCheck = await db.rpc("staff_roles_authorized");
  const owner = !ownerCheck.error && ownerCheck.data === true;

  let maintenance: {enabled:boolean; revision:number} | null = null;
  if (process.env.MAINTENANCE_GATE_ENABLED === "false") {
    maintenance = null;
  } else {
    { const {data,error} = await db.rpc("maintenance_admin_status"); if (!error && Array.isArray(data) && typeof data[0]?.enabled === "boolean" && Number.isSafeInteger(data[0]?.revision)) maintenance = data[0]; }
  }
  // App update popup (item 14): public setting read by the app after the splash.
  let appUpdate = { latest_version: "", min_version: "", notes: "", ios_url: "" };
  try {
    const { data } = await db.from("app_settings").select("value").eq("key", "app.update").maybeSingle();
    const value = data?.value as Record<string, unknown> | null | undefined;
    if (value && typeof value === "object") {
      const read = (key: string) => (typeof value[key] === "string" ? (value[key] as string) : "");
      appUpdate = { latest_version: read("latest_version"), min_version: read("min_version"), notes: read("notes"), ios_url: read("ios_url") };
    }
  } catch { /* unreadable: the form starts empty; saving still goes through the checked RPC */ }
  // Phase F: iPhone store policy for listing prices (public setting, default off).
  let iosListingPrices = false;
  try {
    const { data } = await db.from("app_settings").select("value").eq("key", "store.policy").maybeSingle();
    iosListingPrices = (data?.value as { ios_listing_prices?: unknown } | null | undefined)?.ios_listing_prices === true;
  } catch { /* unreadable: shown as off, the safe default */ }
  const tiles = systemReadiness(process.env);
  const readyCount = tiles.filter(tile => tile.state === "ready").length;

  return <PageFrame className={styles.page}>
    <PageIntro
      title="Settings"
      description="Maintenance control, workspace status and shortcuts. Status shows presence only; values are never displayed here."
      meta={<>
        <span>{readyCount} of {tiles.length} systems ready</span>
      </>}
    />

    <Panel className={styles.pause} data-on={maintenance?.enabled ? "true" : "false"}>
      <div className={styles.pauseArt} aria-hidden="true"><WrenchIcon size={30} /></div>
      <div className={styles.pauseBody}>
        <h2>Website maintenance</h2>
        <p>Pause the public website while improvements are underway. Staff pages and the Android app keep working. When you turn it on, everyone with the app or alerts switched on gets a push notification.</p>
        <p className="ui-muted" aria-live="polite">
          Current status: <strong>{maintenance ? (maintenance.enabled ? "On" : "Off") : "Unavailable"}</strong>
        </p>
        {params.maintenance === "saved" && <p role="status" className={styles.note}>Maintenance setting updated.</p>}
        {(params.maintenance === "failed" || params.maintenance === "unavailable") && <p role="alert" className={styles.note}>The setting could not be updated. Refresh the page and try again.</p>}
      </div>
      <div className={styles.pauseAction}>
        {maintenance ? (
          <form action={setMaintenance}>
            <input type="hidden" name="enabled" value={String(!maintenance.enabled)} />
            <input type="hidden" name="revision" value={maintenance.revision} />
            {maintenance.enabled ? null : (
              <label className={styles.note}>
                Message for app users (optional)
                <input name="note" maxLength={160} placeholder="For example: back by 3pm" autoComplete="off" />
              </label>
            )}
            <BusySubmit
              className="btn-primary"
              pendingLabel={maintenance.enabled ? "Turning off…" : "Turning on…"}
            >
              {maintenance.enabled ? "Turn maintenance off" : "Turn maintenance on"}
            </BusySubmit>
          </form>
        ) : (
          <p className={styles.unavailableNote}>Complete the database and deployment setup before using this setting.</p>
        )}
      </div>
    </Panel>

    <Panel className={styles.pause} data-on={appUpdate.min_version ? "true" : "false"} id="app-updates">
      <div className={styles.pauseArt} aria-hidden="true"><BoltIcon size={30} /></div>
      <div className={styles.pauseBody}>
        <h2>App updates</h2>
        <p>When a newer version is in the Play Store, phones on an older version see a popup with <strong>Update now</strong> and <strong>Remind me later</strong> (it comes back after a day). Builds older than the minimum must update: no “Remind me later”. Every production build gets the next version automatically (1.0.1, 1.0.2, …); enter it here once it is live in the Play Store.</p>
        <p className="ui-muted" aria-live="polite">
          Latest: <strong>{appUpdate.latest_version || "not set (no popup)"}</strong> · Minimum: <strong>{appUpdate.min_version || "none (never forced)"}</strong>
        </p>
        {params.appupdate === "saved" && <p role="status" className={styles.note}>App update settings saved.</p>}
        {params.appupdate === "invalid" && <p role="alert" className={styles.note}>Check the versions (like 1.1.0), that the minimum is not newer than the latest, a note under 500 characters and an App Store link starting with https://apps.apple.com/.</p>}
        {params.appupdate === "failed" && <p role="alert" className={styles.note}>The settings could not be saved. Refresh the page and try again.</p>}
      </div>
      <div className={styles.pauseAction}>
        <form action={saveAppUpdate} className={styles.updateForm}>
          <label className={styles.note}>
            Latest version
            <input name="latest_version" defaultValue={appUpdate.latest_version} placeholder="1.1.0" inputMode="decimal" pattern="\d{1,4}(\.\d{1,5}){0,3}" maxLength={24} autoComplete="off" />
          </label>
          <label className={styles.note}>
            Minimum version (must update)
            <input name="min_version" defaultValue={appUpdate.min_version} placeholder="Empty: never forced" inputMode="decimal" pattern="\d{1,4}(\.\d{1,5}){0,3}" maxLength={24} autoComplete="off" />
          </label>
          <label className={styles.note}>
            What’s new (optional)
            <textarea name="notes" defaultValue={appUpdate.notes} maxLength={500} rows={3} placeholder="For example: Faster Ably, a new tour of the app and bug fixes." />
          </label>
          <label className={styles.note}>
            App Store link (iPhone, later)
            <input name="ios_url" type="url" defaultValue={appUpdate.ios_url} placeholder="https://apps.apple.com/…" maxLength={240} autoComplete="off" />
          </label>
          <p className="ui-muted">Set a minimum only after the new version is live in the store.</p>
          <BusySubmit className="btn-primary" pendingLabel="Saving…">Save app update settings</BusySubmit>
        </form>
      </div>
    </Panel>

    <Panel className={styles.pause} data-on={iosListingPrices ? "true" : "false"} id="store-policy">
      <div className={styles.pauseArt} aria-hidden="true"><ShieldIcon size={30} /></div>
      <div className={styles.pauseBody}>
        <h2>App Store payments (iPhone)</h2>
        <p>While this is off, the iPhone app sends business listings without a plan or price and hides amounts and bank details; the admin agrees the plan with the owner. Android and the website always show prices. Turn it on only once you have confirmed it meets the App Store rules.</p>
        <p className="ui-muted" aria-live="polite">Listing prices on iPhone: <strong>{iosListingPrices ? "Shown" : "Hidden"}</strong></p>
        {params.storepolicy === "saved" && <p role="status" className={styles.note}>Store policy saved.</p>}
        {params.storepolicy === "failed" && <p role="alert" className={styles.note}>The setting could not be saved. Refresh the page and try again.</p>}
      </div>
      <div className={styles.pauseAction}>
        <form action={saveStorePolicy}>
          <input type="hidden" name="ios_listing_prices" value={String(!iosListingPrices)} />
          <BusySubmit className="btn-primary" pendingLabel="Saving…">{iosListingPrices ? "Hide prices on iPhone" : "Show prices on iPhone"}</BusySubmit>
        </form>
      </div>
    </Panel>

    {owner ? <Panel className={styles.pause} data-on="false">
      <div className={styles.pauseArt} aria-hidden="true"><ShieldIcon size={30} /></div>
      <div className={styles.pauseBody}>
        <h2>Owner authority</h2>
        <p>Restore the full Owner capability set to your account. Handy after a session, role or database reset.</p>
        {params.authority === "restored" && <p role="status" className={styles.note}>Owner capabilities are in place.</p>}
        {params.authority === "failed" && <p role="alert" className={styles.note}>The authority could not be restored. Confirm you are signed in with an Owner account and try again.</p>}
      </div>
      <div className={styles.pauseAction}>
        <form action={restoreOwnerAuthority}>
          <BusySubmit className="btn-secondary" pendingLabel="Restoring…">
            Restore full owner authority
          </BusySubmit>
        </form>
      </div>
    </Panel> : null}

    <section className={styles.readiness} aria-labelledby="readiness-heading">
      <SectionHeading
        id="readiness-heading"
        title="What is switched on"
        description="Presence of the server variables each feature needs. Presence is not verification; open the linked desk to see real behavior."
      />
      <ul className={styles.tiles}>
        {tiles.map(tile => (
          <li key={tile.label} className={styles.tile} data-state={tile.state}>
            <div className={styles.tileHead}>
              <span className={styles.tileIcon} aria-hidden="true">{iconFor[tile.label]}</span>
              <StatusBadge tone={stateTone[tile.state]}>{stateLabel[tile.state]}</StatusBadge>
            </div>
            <h3>{tile.label}</h3>
            <p>{tile.description}</p>
            <p className={styles.missing} title={tile.missing.length > 0 ? `Set these sensitive variables in the hosting environment: ${tile.missing.join(", ")}` : "Every variable this feature needs is present"}>
              <ClockIcon size={14} /> {tile.set.length} of {tile.set.length + tile.missing.length} variables present
            </p>
            {tile.href && tile.href !== "/" ? <a className={styles.tileLink} href={tile.href}>Open desk</a> : null}
          </li>
        ))}
      </ul>
    </section>

    <Panel className={styles.shortcutsPanel}>
      <SectionHeading title="Jump to a desk" description="Frequent destinations for day-to-day operations." />
      <ul className={styles.shortcuts}>
        {shortcuts.map(shortcut => (
          <li key={shortcut.href}>
            <a className={styles.shortcut} href={shortcut.href}>
              <span className={styles.shortcutIcon} aria-hidden="true">{shortcutIcon[shortcut.label]}</span>
              <span className={styles.shortcutBody}>
                <strong>{shortcut.label}</strong>
                <span>{shortcut.hint}</span>
              </span>
            </a>
          </li>
        ))}
      </ul>
    </Panel>
  </PageFrame>;
}
