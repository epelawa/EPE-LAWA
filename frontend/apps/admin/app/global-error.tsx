"use client";

import { useEffect } from "react";
import { captureException } from "@sentry/nextjs";

export default function AdminGlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { captureException(error); }, [error]);
  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: "100dvh", display: "grid", placeItems: "center", background: "#F1F4FA", color: "#0A1023", fontFamily: "system-ui, sans-serif" }}>
        <main style={{ maxWidth: 560, padding: 32, textAlign: "center" }}>
          <h1>The admin interface is unavailable.</h1>
          <p>No private error details are shown. Try again without clearing your session or saved work.</p>
          <button type="button" onClick={reset} style={{ minHeight: 44, padding: "0 20px" }}>Try again</button>
        </main>
      </body>
    </html>
  );
}
