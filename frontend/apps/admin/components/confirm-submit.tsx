"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { SubmitButton } from "@epelawa/ui";
import BrandedDialog from "./branded-dialog";

export default function ConfirmSubmit({
  message, children, className, confirmFirst = true, confirmLabel = "Confirm",
  cancelLabel = "Cancel", name, value,
}: {
  message: string;
  children: ReactNode;
  className?: string;
  confirmFirst?: boolean;
  confirmLabel?: string;
  cancelLabel?: string;
  name?: string;
  value?: string;
}) {
  const { pending, data } = useFormStatus();
  const [open, setOpen] = useState(false);
  const [validationMessage, setValidationMessage] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const submitted = useRef(false);
  const ownPending = pending && submitted.current && (!name || data?.get(name) === value);

  useEffect(() => {
    if (pending || !submitted.current) return;
    submitted.current = false;
    if (open) setOpen(false);
  }, [pending, open]);

  useEffect(() => {
    const form = trigger.current?.form;
    if (!form) return;
    const clearValidationMessage = () => setValidationMessage("");
    form.addEventListener("input", clearValidationMessage);
    form.addEventListener("change", clearValidationMessage);
    return () => {
      form.removeEventListener("input", clearValidationMessage);
      form.removeEventListener("change", clearValidationMessage);
    };
  }, []);

  if (!confirmFirst) return <SubmitButton className={className} name={name} value={value}>{children}</SubmitButton>;

  function close() {
    if (!pending) setOpen(false);
  }

  function submitConfirmed() {
    const form = trigger.current?.form;
    if (!form || submitted.current || pending) return;
    const invalid = Array.from(form.elements).find((control): control is HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | HTMLButtonElement =>
      (control instanceof HTMLInputElement || control instanceof HTMLSelectElement || control instanceof HTMLTextAreaElement || control instanceof HTMLButtonElement)
      && control.willValidate && !control.validity.valid,
    );
    if (invalid) {
      const label = invalid.labels?.[0]?.textContent?.trim() || invalid.getAttribute("aria-label") || invalid.name || "a form field";
      setValidationMessage(`Please correct ${label}: ${invalid.validationMessage || "the value is invalid"}. Close this dialog to return to the form.`);
      return;
    }
    setValidationMessage("");
    // Create a real submitter only after confirmation. A permanent hidden
    // submit button could let Enter in a text field bypass the dialog.
    const submitter = document.createElement("button");
    submitter.type = "submit";
    submitter.hidden = true;
    if (name) submitter.name = name;
    if (value !== undefined) submitter.value = value;
    form.append(submitter);
    const previousNoValidate = form.noValidate;
    form.noValidate = true;
    try {
      form.requestSubmit(submitter);
    } finally {
      form.noValidate = previousNoValidate;
      submitter.remove();
    }
    // React owns the real pending state; requestSubmit does not report action success.
    submitted.current = true;
    setOpen(false);
  }

  return <>
    {/* Block implicit Enter submission on forms that require confirmation. */}
    <button type="submit" disabled hidden aria-hidden="true" />
    <button ref={trigger} type="button" className={className} aria-haspopup="dialog"
      aria-busy={ownPending} disabled={pending} onClick={() => setOpen(true)}>
      {ownPending && <span className="ep-btn__spinner" aria-hidden="true" />}
      {ownPending ? "Working…" : children}
    </button>
    <BrandedDialog open={open} onClose={close} title="Confirm this action" description={message}>
      {validationMessage ? <p className="ui-muted" role="alert">{validationMessage}</p> : null}
      <div className="ui-actions">
        <button type="button" className="btn-secondary" onClick={close}>{cancelLabel}</button>
        <button type="button" className="btn-primary" onClick={submitConfirmed}>{confirmLabel}</button>
      </div>
    </BrandedDialog>
    {validationMessage && !open ? <p className="ui-muted" role="alert">{validationMessage}</p> : null}
  </>;
}
