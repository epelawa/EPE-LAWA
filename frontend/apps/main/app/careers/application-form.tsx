"use client";

import { useActionState } from "react";
import { SubmitButton } from "@epelawa/ui";
import HumanCheck from "../../components/human-check";
import GuestContactFields from "../../components/guest-contact-fields";
import { submitJobApplication, type ApplicationState } from "./actions";

const initialState: ApplicationState = { status: "idle", message: "" };

export default function ApplicationForm({ jobId, jobTitle, signedIn, accountEmail }: { jobId: string; jobTitle: string; signedIn: boolean; accountEmail: string | null }) {
  const [state, action, pending] = useActionState(submitJobApplication, initialState);
  return (
    <form action={action} className="ui-stack-sm">
      <input type="hidden" name="job_id" value={jobId} />
      <p className="ui-meta">Applying for: <strong>{jobTitle}</strong></p>
      <label className="ui-field">Full name
        <input className="input" name="full_name" required maxLength={160} autoComplete="name" />
      </label>
      <GuestContactFields signedIn={signedIn} accountEmail={accountEmail} />
      <label className="ui-field">Phone (optional)
        <input className="input" name="phone" maxLength={24} inputMode="tel" autoComplete="tel" />
      </label>
      <label className="ui-field">Why are you a good fit? (optional)
        <textarea className="input" name="note" rows={5} maxLength={3000} />
      </label>
      <HumanCheck action="careers" />
      {state.status === "success" ? <p role="status" className="ui-form-success">{state.message}</p> : null}
      {state.status === "error" ? <p role="alert" className="ui-form-error">{state.message}</p> : null}
      <SubmitButton pendingLabel="Sending…" className="btn-primary">Submit application</SubmitButton>
    </form>
  );
}
