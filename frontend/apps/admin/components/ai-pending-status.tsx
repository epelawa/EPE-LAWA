"use client";

import { useFormStatus } from "react-dom";
import { ADMIN_AI_STATUSES, RotatingStatus } from "../../main/components/rotating-status";

/** While the assistant works on a sent message: rotating, fading status text instead of a fixed "Working…". */
export function AiPendingStatus({ className }: { className?: string }) {
  const { pending } = useFormStatus();
  if (!pending) return null;
  return <RotatingStatus phrases={ADMIN_AI_STATUSES} className={className} />;
}
