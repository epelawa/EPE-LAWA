"use client";

import { useRef, useState } from "react";
import { compressFileInput, holdFormUntil } from "@epelawa/image-optimizer/browser";
import { resetStagedUpload, stageDirectUpload } from "./direct-upload";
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
  // The newest pick: a slower, earlier compression must not overwrite its name or status.
  const latest = useRef<File | null>(null);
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
              latest.current = file ?? null;
              resetStagedUpload(input);
              setFileName(file?.name ?? null);
              if (!file) { setPreparing(false); return; }
              setOpen(false);
              // Photos are shrunk on this device before the form is sent (faster upload, less server work).
              if (!file.type.startsWith("image/")) { setPreparing(false); return; }
              setPreparing(true);
              // When direct uploads are on, the smaller photo then goes straight to storage; Save waits for both.
              void holdFormUntil(input, compressFileInput(input).then(async (sent) => {
                if (sent && latest.current === file && input.files?.[0] === sent) await stageDirectUpload(input, sent);
                return sent;
              }))
                .then((sent) => { if (sent && latest.current === file) setFileName(sent.name); })
                .finally(() => { if (latest.current === file) setPreparing(false); });
            }} data-autofocus />
            <span>Browse files</span>
          </label>
          <p className="ui-meta">{hint}</p>
        </div>
      </BrandedDialog>
    </div>
  );
}
