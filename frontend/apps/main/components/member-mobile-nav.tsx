"use client";

import MobileBottomNav from "./mobile-bottom-nav";
import { useMember } from "../lib/use-member";

/**
 * The bottom tab bar is for signed-in members only. Pages are cached for
 * everyone, so the check happens in the browser from the local session.
 */
export default function MemberMobileNav() {
  return useMember().signedIn ? <MobileBottomNav /> : null;
}
