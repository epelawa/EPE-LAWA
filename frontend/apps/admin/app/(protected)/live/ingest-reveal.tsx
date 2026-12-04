"use client";

import { useState, useTransition } from "react";
import { revealIngest, type IngestView } from "./actions";

/** Shows the RTMPS URL + stream key only when a staff member asks for them. */
export default function IngestReveal({ id }: { id: string }) {
  const [view, setView] = useState<IngestView | null>(null);
  const [pending, start] = useTransition();
  const [copied, setCopied] = useState<string | null>(null);

  function copy(label: string, value: string) {
    void navigator.clipboard?.writeText(value).then(() => {
      setCopied(label);
      window.setTimeout(() => setCopied(null), 1500);
    }).catch(() => undefined);
  }

  if (!view?.ok) {
    return (
      <div className="ui-stack-sm">
        <button type="button" className="btn-secondary" disabled={pending} onClick={() => start(async () => setView(await revealIngest(id)))}>
          {pending ? "Fetching from Cloudflare…" : "Show encoder settings (RTMPS + key)"}
        </button>
        {view && !view.ok ? <p role="alert" className="ui-muted">{view.message}</p> : null}
      </div>
    );
  }
  return (
    <div className="ui-stack-sm" aria-live="polite">
      <p className="ui-muted">
        Encoder: {view.connected === true ? "connected — Cloudflare is receiving video" : view.connected === false ? "not connected yet" : "status unknown"}.
        Keep the key private; anyone with it can broadcast on EPE LAWA.
      </p>
      <label>Server (RTMPS URL)
        <span className="ui-actions"><input readOnly value={view.rtmpsUrl} onFocus={(e) => e.currentTarget.select()} /><button type="button" className="btn-secondary" onClick={() => copy("url", view.rtmpsUrl)}>{copied === "url" ? "Copied" : "Copy"}</button></span>
      </label>
      <label>Stream key
        <span className="ui-actions"><input readOnly type="password" value={view.streamKey} onFocus={(e) => { e.currentTarget.type = "text"; e.currentTarget.select(); }} onBlur={(e) => { e.currentTarget.type = "password"; }} /><button type="button" className="btn-secondary" onClick={() => copy("key", view.streamKey)}>{copied === "key" ? "Copied" : "Copy"}</button></span>
      </label>
      {view.srtUrl ? <p className="ui-muted">SRT is also available: {view.srtUrl}</p> : null}
      <button type="button" className="btn-secondary" onClick={() => setView(null)}>Hide</button>
    </div>
  );
}
