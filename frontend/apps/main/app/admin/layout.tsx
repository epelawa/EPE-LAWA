import type { Metadata } from "next";
import StaffSiteHeader from "../../../admin/components/site-header";
import { filterNavigationByCapabilities, staffNavigation } from "../../../admin/lib/navigation";
import { createClient } from "../../../admin/lib/supabase";
import "./admin-shell.css";
import "../../../admin/app/staff-feedback.css";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const metadata: Metadata = {
  title: { default: "Staff workspace", template: "%s | EPE LAWA staff" },
  description: "Private EPE LAWA staff workspace.",
  robots: { index: false, follow: false, noarchive: true },
  alternates: { canonical: "/admin" },
};

/**
 * The staff menu for this person: only the links their role opens (an Editor sees
 * the newsroom, a Community manager events, map, history, tourism and Who is Who).
 * If the capabilities cannot be read, only the dashboard is shown.
 */
async function navigationForRequest() {
  try {
    const db = await createClient();
    const [{ data: canManageStaff, error }, mine] = await Promise.all([
      db.rpc("staff_roles_authorized"),
      db.rpc("staff_my_capabilities"),
    ]);
    const capabilities = !mine.error && Array.isArray(mine.data) ? mine.data.filter((entry: unknown): entry is string => typeof entry === "string") : [];
    return filterNavigationByCapabilities(staffNavigation(!error && canManageStaff === true), capabilities);
  } catch (error) {
    if (!(error instanceof Error) || error.message !== "Unauthorized") throw error;
    return filterNavigationByCapabilities(staffNavigation(false), []);
  }
}

export default async function SameOriginAdminLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const navigation = await navigationForRequest();
  return (
    <div className="admin-shell">
      {/* The staff menu has ~40 links; keyboard users can jump straight past it. */}
      <a className="skip-link" href="#admin-content">Skip the staff menu</a>
      <StaffSiteHeader items={navigation} basePath="/admin" />
      <div className="admin-shell__content" id="admin-content" tabIndex={-1}>{children}</div>
    </div>
  );
}
