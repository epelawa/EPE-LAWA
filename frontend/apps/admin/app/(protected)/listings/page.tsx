import Link from "../../../components/admin-link";
import { EmptyPanel, Notice, PageFrame, PageIntro, Panel, SubmitButton } from "@epelawa/ui";
import { createStaffClient } from "../../../lib/supabase";
import { adminHref } from "../../../lib/admin-path";
import ConfirmSubmit from "../../../components/confirm-submit";
import { createPromo, retirePlan, saveAddon, savePlan, togglePromo } from "./actions";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

type Plan = { id: string; name: string; description: string | null; duration_hours: number; price_kobo: number; badge: string | null; category_id: string | null; town: string | null; is_active: boolean; sort_order: number };
type Addon = { id: string; name: string; description: string | null; price_kobo: number; is_active: boolean };
type Promo = { id: string; code: string; percent_off: number | null; amount_off_kobo: number | null; max_uses: number | null; used_count: number; starts_at: string | null; ends_at: string | null; is_active: boolean; created_at: string };
type Category = { id: string; label: string };

const TABS = [
  { key: "promos", label: "Promo codes" },
  { key: "plans", label: "Plans" },
  { key: "addons", label: "Add-ons" },
] as const;
type Tab = (typeof TABS)[number]["key"];

const RESULT: Record<string, { tone: "success" | "danger"; text: string }> = {
  saved: { tone: "success", text: "Saved. New orders use it straight away; orders already placed keep their price." },
  duplicate: { tone: "danger", text: "That promo code already exists. Choose a different code." },
  invalid: { tone: "danger", text: "Check the details: a promo needs a code (3–24 letters, numbers, - or _) and either a percent or an amount, not both." },
  denied: { tone: "danger", text: "You need order management access to change plans and promo codes." },
  failed: { tone: "danger", text: "That could not be saved right now. Try again in a moment." },
};

const naira = (kobo: number | null | undefined) => (kobo == null ? "—" : `₦${(kobo / 100).toLocaleString("en-NG", { maximumFractionDigits: 2 })}`);
const wat = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-NG", { timeZone: "Africa/Lagos", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) + " WAT" : null);
const days = (hours: number) => (hours % 24 === 0 ? `${hours / 24} day${hours === 24 ? "" : "s"}` : `${Math.round((hours / 24) * 10) / 10} days`);

function promoState(promo: Promo): { label: string; live: boolean } {
  const now = Date.now();
  if (!promo.is_active) return { label: "Off", live: false };
  if (promo.ends_at && new Date(promo.ends_at).getTime() <= now) return { label: "Ended", live: false };
  if (promo.starts_at && new Date(promo.starts_at).getTime() > now) return { label: "Starts later", live: false };
  if (promo.max_uses != null && promo.used_count >= promo.max_uses) return { label: "Used up", live: false };
  return { label: "Active", live: true };
}

export default async function ListingsPage({ searchParams }: { searchParams: Promise<{ tab?: string; result?: string }> }) {
  const params = await searchParams;
  const tab: Tab = TABS.some((item) => item.key === params.tab) ? (params.tab as Tab) : "promos";
  const result = params.result ? RESULT[params.result] : undefined;
  const db = await createStaffClient();
  const [plans, addons, promos, categories] = await Promise.all([
    db.from("listing_plans").select("id,name,description,duration_hours,price_kobo,badge,category_id,town,is_active,sort_order").order("sort_order").limit(100),
    db.from("listing_addons").select("id,name,description,price_kobo,is_active").order("sort_order").limit(100),
    db.from("listing_promo_codes").select("id,code,percent_off,amount_off_kobo,max_uses,used_count,starts_at,ends_at,is_active,created_at").order("created_at", { ascending: false }).limit(200),
    db.from("business_categories").select("id,label").eq("is_active", true).order("label").limit(200),
  ]);
  const categoryList = (categories.data ?? []) as Category[];
  const categoryName = new Map(categoryList.map((category) => [category.id, category.label]));

  return <PageFrame className="ui-stack">
    <PageIntro title="Listings & plans" description="Plans, add-ons and promo codes for paid business listings. Changes apply to new orders only." />
    {result ? <Notice role="status" tone={result.tone}>{result.text}</Notice> : null}
    <nav className="ui-tabs" aria-label="Listings sections">
      {TABS.map((item) => <Link key={item.key} href={adminHref(`/listings?tab=${item.key}`)} aria-current={item.key === tab ? "page" : undefined}>{item.label}</Link>)}
    </nav>

    {tab === "promos" ? <>
      <section className="ui-stack-sm" aria-labelledby="promo-new">
        <h2 id="promo-new">Create a promo code</h2>
        <Panel>
          <form action={createPromo} className="ui-stack-sm" style={{ maxWidth: 640 }}>
            <label className="ui-field">Code<input className="input" name="code" required pattern="[A-Za-z0-9_\-]{3,24}" maxLength={24} placeholder="EPE10" style={{ textTransform: "uppercase" }} /></label>
            <div className="ui-row" style={{ gap: 12, flexWrap: "wrap" }}>
              <label className="ui-field">Percent off<input className="input" name="percent_off" type="number" min={1} max={100} step={1} inputMode="numeric" placeholder="10" /></label>
              <label className="ui-field">or amount off (₦)<input className="input" name="amount_off" inputMode="decimal" placeholder="5000" /></label>
              <label className="ui-field">Max uses (blank = unlimited)<input className="input" name="max_uses" type="number" min={1} step={1} inputMode="numeric" /></label>
            </div>
            <div className="ui-row" style={{ gap: 12, flexWrap: "wrap" }}>
              <label className="ui-field">Starts (WAT, optional)<input className="input" name="starts_at" type="datetime-local" /></label>
              <label className="ui-field">Ends (WAT, optional)<input className="input" name="ends_at" type="datetime-local" /></label>
            </div>
            <p className="ui-meta">Use a percent or an amount, not both. Codes are saved in capitals.</p>
            <SubmitButton className="btn-primary w-fit" pendingLabel="Creating…">Create promo code</SubmitButton>
          </form>
        </Panel>
      </section>
      <section className="ui-stack-sm" aria-labelledby="promo-list">
        <h2 id="promo-list">Promo codes</h2>
        {promos.error ? <Notice role="alert" tone="danger">Promo codes could not be loaded. Reload to try again.</Notice>
          : !promos.data?.length ? <EmptyPanel title="No promo codes yet" description="Create one above. Members enter it when they choose a plan." />
          : <ul className="ui-list ui-stack-sm">{(promos.data as Promo[]).map((promo) => {
            const state = promoState(promo);
            return <li key={promo.id}><Panel className="ui-stack-sm">
              <div className="ui-row" style={{ justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                <div>
                  <h3 className="ui-item-title"><code>{promo.code}</code> · {promo.percent_off != null ? `${promo.percent_off}% off` : `${naira(promo.amount_off_kobo)} off`}</h3>
                  <p className="ui-meta">
                    {[state.label, `Used ${promo.used_count}${promo.max_uses != null ? ` of ${promo.max_uses}` : ""}`,
                      wat(promo.starts_at) ? `from ${wat(promo.starts_at)}` : null, wat(promo.ends_at) ? `until ${wat(promo.ends_at)}` : null].filter(Boolean).join(" · ")}
                  </p>
                </div>
                <form action={togglePromo}>
                  <input type="hidden" name="id" value={promo.id} />
                  <input type="hidden" name="is_active" value={promo.is_active ? "false" : "true"} />
                  <SubmitButton className={promo.is_active ? "btn-secondary" : "btn-primary"}>{promo.is_active ? "Turn off" : "Turn on"}</SubmitButton>
                </form>
              </div>
            </Panel></li>;
          })}</ul>}
      </section>
    </> : null}

    {tab === "plans" ? <>
      <section className="ui-stack-sm" aria-labelledby="plan-list">
        <h2 id="plan-list">Plans</h2>
        {plans.error ? <Notice role="alert" tone="danger">Plans could not be loaded. Reload to try again.</Notice>
          : !plans.data?.length ? <EmptyPanel title="No plans yet" description="Add the first plan below." />
          : <ul className="ui-list ui-stack-sm">{(plans.data as Plan[]).map((plan) => <li key={plan.id}><Panel className="ui-stack-sm">
            <details>
              <summary className="min-h-11 cursor-pointer py-2">
                <strong>{plan.name}</strong> · {days(plan.duration_hours)} · {naira(plan.price_kobo)}
                <span className="ui-meta"> · {plan.is_active ? "Offered" : "Hidden"}{plan.badge ? ` · ${plan.badge}` : ""}{plan.category_id ? ` · ${categoryName.get(plan.category_id) ?? "one category"}` : ""}{plan.town ? ` · ${plan.town}` : ""}</span>
              </summary>
              <PlanForm plan={plan} categories={categoryList} />
              {plan.is_active ? <form action={retirePlan} style={{ marginTop: 8 }}>
                <input type="hidden" name="id" value={plan.id} />
                <ConfirmSubmit className="btn-danger" message={`Stop offering ${plan.name}? Orders already placed keep it.`}>Stop offering</ConfirmSubmit>
              </form> : null}
            </details>
          </Panel></li>)}</ul>}
      </section>
      <section className="ui-stack-sm" aria-labelledby="plan-new">
        <h2 id="plan-new">Add a plan</h2>
        <Panel><PlanForm categories={categoryList} /></Panel>
      </section>
    </> : null}

    {tab === "addons" ? <>
      <section className="ui-stack-sm" aria-labelledby="addon-list">
        <h2 id="addon-list">Add-ons</h2>
        {addons.error ? <Notice role="alert" tone="danger">Add-ons could not be loaded. Reload to try again.</Notice>
          : !addons.data?.length ? <EmptyPanel title="No add-ons yet" description="Add the first add-on below." />
          : <ul className="ui-list ui-stack-sm">{(addons.data as Addon[]).map((addon) => <li key={addon.id}><Panel>
            <details>
              <summary className="min-h-11 cursor-pointer py-2"><strong>{addon.name}</strong> · {naira(addon.price_kobo)}<span className="ui-meta"> · {addon.is_active ? "Offered" : "Hidden"}</span></summary>
              <AddonForm addon={addon} />
            </details>
          </Panel></li>)}</ul>}
      </section>
      <section className="ui-stack-sm" aria-labelledby="addon-new">
        <h2 id="addon-new">Add an add-on</h2>
        <Panel><AddonForm /></Panel>
      </section>
    </> : null}
  </PageFrame>;
}

function PlanForm({ plan, categories }: { plan?: Plan; categories: Category[] }) {
  return <form action={savePlan} className="ui-stack-sm" style={{ maxWidth: 640, marginTop: 8 }}>
    {plan ? <input type="hidden" name="id" value={plan.id} /> : null}
    <label className="ui-field">Name<input className="input" name="name" required minLength={2} maxLength={80} defaultValue={plan?.name ?? ""} /></label>
    <label className="ui-field">Description<input className="input" name="description" maxLength={300} defaultValue={plan?.description ?? ""} /></label>
    <div className="ui-row" style={{ gap: 12, flexWrap: "wrap" }}>
      <label className="ui-field">Days<input className="input" name="duration_days" type="number" min={1} max={366} step={1} required defaultValue={plan ? Math.round(plan.duration_hours / 24) : 30} /></label>
      <label className="ui-field">Price (₦)<input className="input" name="price" inputMode="decimal" required defaultValue={plan ? String(plan.price_kobo / 100) : ""} /></label>
      <label className="ui-field">Order<input className="input" name="sort_order" type="number" min={0} max={999} defaultValue={plan?.sort_order ?? 100} /></label>
    </div>
    <div className="ui-row" style={{ gap: 12, flexWrap: "wrap" }}>
      <label className="ui-field">Badge<select className="input" name="badge" defaultValue={plan?.badge ?? ""}><option value="">None</option><option value="featured">Featured</option><option value="popular">Popular</option></select></label>
      <label className="ui-field">Only for category<select className="input" name="category_id" defaultValue={plan?.category_id ?? ""}><option value="">All categories</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.label}</option>)}</select></label>
      <label className="ui-field">Only for town<input className="input" name="town" maxLength={120} defaultValue={plan?.town ?? ""} placeholder="All towns" /></label>
    </div>
    <label className="ui-row"><input type="checkbox" name="is_active" defaultChecked={plan?.is_active ?? true} /> Offered to members</label>
    <SubmitButton className="btn-primary w-fit" pendingLabel="Saving…">{plan ? "Save plan" : "Add plan"}</SubmitButton>
  </form>;
}

function AddonForm({ addon }: { addon?: Addon }) {
  return <form action={saveAddon} className="ui-stack-sm" style={{ maxWidth: 640, marginTop: 8 }}>
    {addon ? <input type="hidden" name="id" value={addon.id} /> : null}
    <label className="ui-field">Name<input className="input" name="name" required minLength={2} maxLength={80} defaultValue={addon?.name ?? ""} /></label>
    <label className="ui-field">Description<input className="input" name="description" maxLength={300} defaultValue={addon?.description ?? ""} /></label>
    <label className="ui-field">Price (₦)<input className="input" name="price" inputMode="decimal" required defaultValue={addon ? String(addon.price_kobo / 100) : ""} /></label>
    <label className="ui-row"><input type="checkbox" name="is_active" defaultChecked={addon?.is_active ?? true} /> Offered to members</label>
    <SubmitButton className="btn-primary w-fit" pendingLabel="Saving…">{addon ? "Save add-on" : "Add add-on"}</SubmitButton>
  </form>;
}
