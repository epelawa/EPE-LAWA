"use client";

import { useActionState } from "react";
import { unsubscribeCommunication, type CommunicationUnsubscribeState } from "./actions";
import styles from "../../newsletter/unsubscribe/unsubscribe.module.css";

const initialState: CommunicationUnsubscribeState = { status: "idle", message: "" };

export default function UnsubscribeForm({ token, kind }: { token: string; kind: "birthday" | "checkin" }) {
  const [state, action, pending] = useActionState(unsubscribeCommunication, initialState);
  return <form action={action} className={styles.form}>
    <input type="hidden" name="token" value={token} />
    <input type="hidden" name="kind" value={kind} />
    <button type="submit" className="btn-primary" disabled={pending}>{pending ? "Updating…" : "Unsubscribe me"}</button>
    {state.message ? <p className={state.status === "error" ? styles.error : styles.success} role="status" aria-live="polite">{state.message}</p> : null}
  </form>;
}
