import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const MIGRATION = "backend/supabase/migrations/20270201090000_owner_role_full_access.sql";

test("T148: an Owner is any active account holding the Owner role (or a founding account), with every capability", () => {
  const sql = read(MIGRATION);
  assert.match(sql, /create or replace function public\.is_owner_account\(p_user_id uuid\)[\s\S]*?security definer\s+set search_path = ''/);
  assert.match(sql, /lower\(btrim\(r\.name\)\) = 'owner'/);
  assert.match(sql, /revoke all on function public\.is_owner_account\(uuid\) from public, anon, authenticated;/);
  // has_capability: Owners first, with nothing excluded (staff.roles.manage and future capabilities included).
  assert.match(sql, /create or replace function public\.has_capability\(p_capability text\)[\s\S]*?as \$\$\s+select public\.is_owner_account\(auth\.uid\(\)\)\s+or \(/);
  assert.match(sql, /create or replace function public\.staff_roles_authorized\(\)[\s\S]*?select public\.is_owner_account\(auth\.uid\(\)\);/);
  // Grants, enquiries, alerts and notifications no longer name one email.
  for (const fn of ["staff_user_set_grants", "staff_enquiry_authorized", "ops_alert_recipients", "staff_notify"]) {
    const body = sql.slice(sql.indexOf(`function public.${fn}(`));
    const end = body.indexOf("$$;") > 0 ? body.indexOf("$$;") : body.indexOf("end $$;");
    assert.doesNotMatch(body.slice(0, end), /epelawa@gmail\.com/, `${fn} is not tied to an email`);
    assert.match(body.slice(0, end), /is_owner_account/, `${fn} uses the Owner check`);
  }
  // The Owner role cannot be renamed away, deleted or duplicated.
  assert.match(sql, /message = 'owner_role_protected'/);
  assert.match(sql, /message = 'owner_role_exists'/);
});

test("T148: Google sign-ins open admin mode without a password, on the server and in the app", () => {
  const sql = read(MIGRATION);
  assert.match(sql, /check \(method in \('password', 'fresh_sign_in', 'google'\)\)/);
  const lib = read("frontend/apps/main/lib/staff-step-up.ts");
  assert.match(lib, /export function signsInWithGoogle\(claims: JwtClaims, providers/);
  assert.match(lib, /if \(signsInWithGoogle\(claims, input\.providers\)\) \{\s+method = "google";\s+\} else if \(input\.password\)/);
  assert.match(lib, /const GOOGLE_AMR = new Set\(\["oauth", "id_token"\]\)/);
  const route = read("frontend/apps/main/app/api/mobile/admin/route.ts");
  assert.match(route, /providers: providersOf\(data\.user\),/);
  assert.doesNotMatch(route, /Confirm your password again/);
  const ui = read("frontend/apps/mobile/src/features/admin/ui.tsx");
  const gate = ui.slice(ui.indexOf("function StepUpGate("), ui.indexOf("export function Section("));
  assert.match(gate, /const google = useAuth\(\(s\) => signsInWithGoogle\(s\.session\)\);/);
  // The Google branch returns before the password field is ever rendered.
  const googleBranch = gate.indexOf("if (google) {");
  assert.ok(googleBranch > 0 && googleBranch < gate.indexOf('label="Password"'), "Google accounts never see the password field");
  assert.doesNotMatch(gate.slice(googleBranch, gate.indexOf("Confirm it's you")), /TextField|secureTextEntry/);
  assert.doesNotMatch(gate, /Signed in with Google\? Sign out/);
  assert.match(read("frontend/apps/mobile/src/stores/auth.ts"), /export function signsInWithGoogle\(session: Session \| null\): boolean/);
});

test("T148: admins see which account a business is tied to and can move it to any member account", () => {
  const sql = read(MIGRATION);
  assert.match(sql, /create or replace function public\.staff_business_owners\(p_ids uuid\[\]\)/);
  assert.match(sql, /create or replace function public\.staff_business_transfer\(p_business_id uuid, p_account text, p_reason text\)/);
  assert.match(sql, /'business\.owner_transfer'/);
  assert.match(sql, /revoke all on function public\.staff_business_transfer\(uuid, text, text\) from public, anon;/);
  const page = read("frontend/apps/admin/app/(protected)/business-review/page.tsx");
  assert.match(page, /db\.rpc\("staff_business_owners", \{ p_ids: ownerIds \}\)/);
  assert.match(page, /<OwnerLine owner=\{owners\.get\(b\.id\)\} \/>/);
  assert.match(page, /<TransferForm businessId=\{b\.id\} name=\{b\.name\} \/>/);
  const actions = read("frontend/apps/admin/app/(protected)/business-review/actions.ts");
  assert.match(actions, /export async function transferBusiness\(formData: FormData\)/);
  assert.match(actions, /db\.rpc\("staff_business_transfer", \{ p_business_id: businessId, p_account: account, p_reason: reason \}\)/);
});
