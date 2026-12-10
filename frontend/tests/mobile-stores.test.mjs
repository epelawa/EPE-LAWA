import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import {
  basketCount, basketTotal, bankLines, emailLink, feeMessage, nairaText, orderMessage, parseNaira, setQty, storeStatusText, whatsappLink, STORE_ERRORS,
} from "../apps/mobile/src/features/stores/checkout.ts";
import { resolveDeepLink } from "../apps/mobile/src/lib/deep-links.ts";

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const mobile = (path) => read(`frontend/apps/mobile/${path}`);

test("stores: prices are typed in naira and stored in kobo", () => {
  assert.equal(parseNaira("4500"), 450000);
  assert.equal(parseNaira("4,500.50"), 450050);
  assert.equal(parseNaira("₦ 12,000"), 1200000);
  assert.equal(parseNaira("-5"), null);
  assert.equal(parseNaira("abc"), null);
  assert.equal(parseNaira("1.234"), null);
  assert.equal(nairaText(450000), "₦4,500");
  assert.equal(nairaText(450050), "₦4,500.50");
});

test("stores: the basket adds, changes and removes lines within 1–99", () => {
  const fish = { id: "a", name: "Croaker", price_kobo: 450000 };
  const rice = { id: "b", name: "Ofada rice", price_kobo: 200000 };
  let basket = setQty([], fish, 1);
  basket = setQty(basket, rice, 2);
  basket = setQty(basket, fish, 3);
  assert.equal(basketCount(basket), 5);
  assert.equal(basketTotal(basket), 3 * 450000 + 2 * 200000);
  assert.equal(setQty(basket, fish, 500).find((l) => l.id === "a").qty, 99);
  assert.deepEqual(setQty(basket, fish, 0).map((l) => l.id), ["b"]);
});

test("stores: WhatsApp and email checkout go to the seller with the whole order", () => {
  const lines = [{ id: "a", name: "Croaker", price_kobo: 450000, qty: 2 }];
  const text = orderMessage("Lagoon Fresh", lines, "Deliver to Ita Opo", "Ada");
  assert.match(text, /Hello Lagoon Fresh/);
  assert.match(text, /2 × Croaker — ₦9,000/);
  assert.match(text, /Total: ₦9,000/);
  assert.match(text, /Note: Deliver to Ita Opo/);
  assert.match(text, /Name: Ada/);
  assert.equal(whatsappLink("0803 123 4567", "hi"), "https://wa.me/2348031234567?text=hi");
  assert.equal(whatsappLink("123", "hi"), null);
  assert.match(emailLink("shop@example.com", "Order", text), /^mailto:shop@example\.com\?subject=Order&body=Hello%20Lagoon/);
  assert.equal(emailLink("not an email", "a", "b"), null);
  assert.equal(emailLink("a@b.com?bcc=x@y.com", "a", "b"), null, "no header injection");
});

test("stores: only admins collect store fees — manual payment first, no card gateway", () => {
  const checkout = mobile("src/features/stores/checkout.ts");
  const api = mobile("src/features/stores/api.ts");
  const owner = mobile("app/my-store.tsx");
  for (const source of [checkout, api, owner, mobile("app/stores/[slug].tsx"), mobile("app/admin/stores.tsx")]) {
    assert.doesNotMatch(source, /flutterwave|paystack/i);
  }
  assert.match(checkout, /manual: \{ title: "Manual payment"/);
  assert.match(checkout, /whatsapp: \{ title: "WhatsApp checkout"/);
  assert.match(checkout, /email: \{ title: "Email checkout"/);
  assert.match(owner, /useState<FeeMethod>\("manual"\)/, "manual payment is picked first");
  const fee = feeMessage({ reference: "ST-ABC234", amount_kobo: 1000000, months: 2 }, "Lagoon Fresh", "GTB 123");
  assert.match(fee, /ST-ABC234/);
  assert.match(fee, /₦10,000 for 2 months/);
  assert.match(fee, /Transfer reference: GTB 123/);
  assert.deepEqual(bankLines({ bank: "GTBank", account_name: "EPE LAWA", account_number: "0123456789" }), ["GTBank", "EPE LAWA", "0123456789"]);
  assert.deepEqual(bankLines({}), []);
  for (const code of ["method_off", "store_suspended", "no_payment_method", "admin_whatsapp_missing", "business_not_live"]) assert.ok(STORE_ERRORS[code]);
});

test("stores: the owner sees plain store states", () => {
  const now = Date.parse("2026-12-10T12:00:00Z");
  assert.equal(storeStatusText(null, now).label, "No store yet");
  assert.equal(storeStatusText({ status: "unpaid", live: false, paid_until: null }, now).label, "Not live yet");
  assert.equal(storeStatusText({ status: "live", live: true, paid_until: "2027-01-10T12:00:00Z" }, now).label, "Live");
  assert.match(storeStatusText({ status: "live", live: true, paid_until: "2026-12-12T12:00:00Z" }, now).note, /ends in 2 days/);
  assert.equal(storeStatusText({ status: "paused", live: false, paid_until: "2026-12-01T00:00:00Z" }, now).label, "Paused");
  assert.equal(storeStatusText({ status: "suspended", live: false, paid_until: null }, now).tone, "danger");
});

test("stores: entry points in Home, More and Settings, plus admin and links", () => {
  for (const route of ["app/stores/index.tsx", "app/stores/[slug].tsx", "app/my-store.tsx", "app/admin/stores.tsx"]) assert.ok(existsSync(new URL(`../apps/mobile/${route}`, import.meta.url)), route);
  assert.match(mobile("app/(tabs)/home/index.tsx"), /key: "stores", label: "Stores"[^\n]*href: "\/stores"/);
  assert.match(mobile("src/components/ui/tab-bar.tsx"), /label="Stores" onPress=\{\(\) => shortcut\("\/stores"\)\}/);
  assert.match(mobile("src/components/ui/tab-bar.tsx"), /label="Your store" onPress=\{\(\) => shortcut\("\/my-store"\)\}/);
  assert.match(mobile("app/account.tsx"), /label="Your store"[^\n]*"\/my-store"/);
  assert.match(mobile("app/account.tsx"), /label="Stores"[^\n]*"\/stores"/);
  assert.match(mobile("app/admin/index.tsx"), /label="Stores"[^\n]*"\/admin\/stores"/);
  assert.equal(resolveDeepLink("/stores"), "/stores");
  assert.equal(resolveDeepLink("https://epelawa.com/stores/lagoon-fresh"), "/stores/lagoon-fresh");
  assert.equal(resolveDeepLink("/my-store"), "/my-store");
  assert.equal(resolveDeepLink("/my-store/x"), null);
  assert.equal(resolveDeepLink("/admin/stores"), "/admin/stores");
  // The website has matching pages for shared links.
  assert.ok(existsSync(new URL("../apps/main/app/stores/page.tsx", import.meta.url)));
  assert.ok(existsSync(new URL("../apps/main/app/stores/[slug]/page.tsx", import.meta.url)));
});

test("stores: iPhones never show the store fee, bank details or pay options (store policy)", () => {
  const owner = mobile("app/my-store.tsx");
  assert.match(owner, /import \{ IOS_PLAN_NOTE, useListingPrices \} from "..\/src\/features\/listings\/store-policy"/);
  assert.match(owner, /if \(order && !prices\) return <AgreedFeeCard/);
  assert.match(owner, /if \(!prices\) return \(/);
  assert.match(owner, /label="Ask to go live"/);
  const now = Date.parse("2026-12-10T12:00:00Z");
  for (const store of [{ status: "unpaid", live: false, paid_until: null }, { status: "paused", live: false, paid_until: "2026-12-01T00:00:00Z" }, { status: "live", live: true, paid_until: "2026-12-11T12:00:00Z" }]) {
    assert.doesNotMatch(storeStatusText(store, now, false).note, /pay|fee|₦/i);
  }
  // Products are physical goods sold by local businesses, so shoppers see prices on every phone.
  assert.doesNotMatch(mobile("app/stores/[slug].tsx"), /useListingPrices/);
});
