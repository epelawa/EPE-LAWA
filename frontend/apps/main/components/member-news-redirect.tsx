"use client";

import { useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useMember } from "../lib/use-member";

/**
 * Members read news in their Discover feed. The news list is the same page for
 * everyone (so it can be cached), and this sends signed-in readers on in the
 * browser. Direct story links stay canonical and shareable.
 */
export default function MemberNewsRedirect() {
  const { signedIn } = useMember();
  const router = useRouter();
  const params = useSearchParams();
  useEffect(() => {
    // A topic link (/news?tag=…) stays here: the dashboard's Discover tab has no topic filter.
    if (!signedIn || params.get("tag")) return;
    const target = new URLSearchParams({ tab: "discover" });
    const query = params.get("q")?.trim().slice(0, 100);
    const page = Number(params.get("page"));
    if (query) target.set("q", query);
    if (Number.isInteger(page) && page > 1) target.set("page", String(page));
    router.replace(`/dashboard?${target.toString()}`);
  }, [signedIn, params, router]);
  return null;
}
