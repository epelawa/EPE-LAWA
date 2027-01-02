"use client";

import { useActionState } from "react";
import { updateCommunicationPreferences, type MemberProfileState } from "./actions";
import styles from "./dashboard.module.css";

const initialState: MemberProfileState = { status: "idle", message: "" };

type Props = {
  birthMonth: number | null;
  birthDay: number | null;
  birthdayEmails: boolean;
  checkinEmails: boolean;
};

export default function CommunicationPreferencesForm({ birthMonth, birthDay, birthdayEmails, checkinEmails }: Props) {
  const [state, action, pending] = useActionState(updateCommunicationPreferences, initialState);
  return <section className={styles.panel} aria-labelledby="communication-preferences-title">
    <h2 id="communication-preferences-title">Private email preferences</h2>
    <p className={styles.helper}>Your birth month and day are private and are never shown on your public profile. Birthday and check-in emails are separate opt-ins.</p>
    <form action={action} className={styles.profileForm} aria-busy={pending}>
      <div className={styles.field}>
        <label htmlFor="communication-birth-month">Birth month (1–12)</label>
        <input id="communication-birth-month" name="birthMonth" type="number" min="1" max="12" inputMode="numeric" defaultValue={birthMonth ?? ""} />
      </div>
      <div className={styles.field}>
        <label htmlFor="communication-birth-day">Birth day (1–31)</label>
        <input id="communication-birth-day" name="birthDay" type="number" min="1" max="31" inputMode="numeric" defaultValue={birthDay ?? ""} />
      </div>
      <label className={styles.prefRow}><span className={styles.prefCopy}><span className={styles.prefTitle}>Birthday emails</span><span className={styles.prefDescription}>Optional; requires a birth month and day.</span></span><input className={styles.prefSwitch} type="checkbox" name="birthdayEmails" defaultChecked={birthdayEmails} /></label>
      <label className={styles.prefRow}><span className={styles.prefCopy}><span className={styles.prefTitle}>Check-in emails</span><span className={styles.prefDescription}>Optional community check-ins with an unsubscribe link.</span></span><input className={styles.prefSwitch} type="checkbox" name="checkinEmails" defaultChecked={checkinEmails} /></label>
      {state.status !== "idle" ? <p className={state.status === "error" ? styles.error : styles.success} role={state.status === "error" ? "alert" : "status"}>{state.message}</p> : null}
      <button className="btn-primary" type="submit" disabled={pending}>{pending ? "Saving…" : "Save email preferences"}</button>
    </form>
  </section>;
}
