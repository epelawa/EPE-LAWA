"use client";

import { useEffect } from "react";
import { captureException } from "@sentry/nextjs";

export default function AdminErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { captureException(error); }, [error]);
  return (
    <main style={{ maxWidth: 560, margin: "0 auto", padding: 32, fontFamily: "system-ui, sans-serif" }}>
      <h1>This admin page couldn’t be loaded.</h1>
      <p>No private error details are shown. Try again, or return to the admin dashboard.</p>
      <button type="button" onClick={reset} style={{ minHeight: 44, padding: "0 20px" }}>Try again</button>
    </main>
  );
}
