"use client";

import { useState } from "react";
import { compressFileInput } from "@epelawa/image-optimizer/browser";
import BrandedDialog from "./branded-dialog";
import styles from "./upload-modal-field.module.css";

export default function UploadModalField({
  name,
  label,
  accept,
  hint,
  description,
  required = false,
}: {
  name: string;
  label: string;
  accept: string;
  hint: string;
  description?: string;
  required?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [fileName, setFileName] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);
  return (
    <div className="ui-field">
      <span className={styles.triggerRow}>
        <button type="button" className="btn-secondary" aria-haspopup="dialog" onClick={() => setOpen(true)}>
          {label}
        </button>
        <span className={styles.choice} role="status">{preparing ? "Making the photo smaller…" : fileName ? `Selected: ${fileName}` : "No file selected"}</span>
      </span>
      <BrandedDialog open={open} onClose={() => setOpen(false)} title={label} description={description}>
        <div className={styles.pickerStack}>
          <label className={styles.dropzone}>
            <input type="file" name={name} accept={accept} required={required} onChange={(event) => {
              const input = event.currentTarget;
              const file = input.files?.[0];
              setFileName(file?.name ?? null);
              if (!file) return;
              setOpen(false);
              // Photos are shrunk on this device before the form is sent (faster upload, less server work).
              if (!file.type.startsWith("image/")) return;
              setPreparing(true);
              void compressFileInput(input).then((sent) => setFileName(sent?.name ?? file.name)).finally(() => setPreparing(false));
            }} data-autofocus />
            <span>Browse files</span>
          </label>
          <p className="ui-meta">{hint}</p>
        </div>
      </BrandedDialog>
    </div>
  );
}
