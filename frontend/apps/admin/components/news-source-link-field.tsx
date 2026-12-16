"use client";

import { useState } from "react";
import { detectNewsPlatform } from "../../main/lib/news-source";

/**
 * "Original story link" field for the news editors. The outlet is detected from the
 * URL as the editor types (BBC, Punch, Premium Times, …) so readers later see
 * "Read the original at The Punch" instead of a bare address. The server re-checks
 * the HTTPS rule, so this hint is guidance, not the gate.
 */
export default function NewsSourceLinkField({ idPrefix, initial = "" }: { idPrefix: string; initial?: string }) {
  const [value, setValue] = useState(initial);
  const trimmed = value.trim();
  const platform = detectNewsPlatform(trimmed);
  const invalid = trimmed !== "" && !/^https:\/\/[^\s]+$/.test(trimmed);
  const hint = invalid
    ? "Use a public HTTPS link starting with https://."
    : platform
      ? `Looks like ${platform}. Readers will see “Read the original at ${platform}”.`
      : trimmed !== ""
        ? "Readers will see a “Read the original” button at the end of the story."
        : "If this story came from another newsroom, paste its link — the outlet is detected automatically.";
  return (
    <div className="ui-field">
      <label className="label" htmlFor={`${idPrefix}-source-url`}>
        Original story link <span className="ui-meta">(optional)</span>
      </label>
      <input
        id={`${idPrefix}-source-url`}
        name="sourceUrl"
        type="url"
        inputMode="url"
        className="input"
        maxLength={500}
        placeholder="https://…"
        value={value}
        onChange={(event) => setValue(event.target.value)}
      />
      <p className="ui-meta" aria-live="polite">{hint}</p>
    </div>
  );
}
