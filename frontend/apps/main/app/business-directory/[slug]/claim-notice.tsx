"use client";

import { useSearchParams } from "next/navigation";

/** Confirmation after a claim is sent (?claim=sent). Read in the browser so the profile page stays cached. */
export default function ClaimNotice({ className }: { className?: string }) {
  if (useSearchParams().get("claim") !== "sent") return null;
  return <p className={className} role="status">Your claim was sent to the team. They will verify your connection and confirm by email.</p>;
}
