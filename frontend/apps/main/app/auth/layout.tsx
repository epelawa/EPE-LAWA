import "./auth.css";

// Sign-in and account-link pages use the strict per-visit script policy (lib/csp.ts),
// so they must never be cached as static HTML.
export const dynamic = "force-dynamic";

export default function AuthLayout({ children }: { children: React.ReactNode }) { return children; }
