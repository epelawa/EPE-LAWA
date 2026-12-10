// T143: Map AI knows Epe Division (owner's knowledge base), a phone turned
// sideways fills the screen again, long sheets keep their buttons visible
// (steps), and the stores directory and store pages are richer.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { EPE_PLACES, keySpots, knowledgeFor, knowledgeForModel, visitorSummary } from "../apps/main/lib/epe-knowledge.ts";
import { clarifyingReply } from "../apps/main/lib/ai/map-reply.ts";
import { asksForStart } from "../apps/main/lib/map-location.ts";
import { matchAliases } from "../apps/main/lib/map-aliases.ts";
import { arrangeStores, filterProducts, inStock, priceRange, sortProducts, stockNote, topCategories } from "../apps/mobile/src/features/stores/browse.ts";

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const mobile = (path) => read(`frontend/apps/mobile/${path}`);

test("knowledge base: the owner's questions are recognised, most specific place first", () => {
  assert.equal(knowledgeFor("Epe local government")[0].place.name, "Epe Local Government Secretariat");
  assert.equal(knowledgeFor("Nearest to itamarun")[0].place.name, "Itamarun");
  assert.equal(knowledgeFor("Epe")[0].place.name, "Epe town");
  assert.equal(knowledgeFor("how do I get to ketu ereyun")[0].place.name, "Ketu-Ereyun");
  assert.equal(knowledgeFor("ejirin market")[0].place.name, "Ejinrin", "common misspelling");
  assert.equal(knowledgeFor("the fish market").some((m) => m.place.name === "Epe T-Junction"), false, "the fish market is not the fish sculpture");
  assert.deepEqual(knowledgeFor("where is my phone"), []);
  // Ilara in Epe is not Ilara-Ogudo in Ogun State; the caution reaches the model.
  assert.match(knowledgeForModel("how do I get to Ilara"), /CAUTION:[^\n]*Ogun/);
  const block = knowledgeForModel("Epe local government");
  assert.match(block, /^CORE:/);
  assert.match(block, /Itamarun/);
  assert.ok(knowledgeForModel("Epe Itamarun Noforija Poka Ilara Ejinrin Itoikin Agbowa").length <= 4200);
  // Every place keeps its source tag, so the model knows what to double-check.
  for (const place of EPE_PLACES) assert.ok(place.c === "S" || place.c === "V", place.name);
});

test("knowledge base: known places get an answer, not a question back", () => {
  for (const name of ["Itamarun", "Epe local government", "Noforija"]) {
    const reply = clarifyingReply({ unsure: true, places: [{ name, query: name }] });
    assert.ok(!asksForStart(reply.answer), reply.answer);
    assert.doesNotMatch(reply.answer, /\[S|\[V|I'm not sure/);
  }
  const epe = clarifyingReply({ unsure: true, places: [{ name: "Epe", query: "Epe" }] });
  assert.match(epe.answer, /Epe Marina/);
  assert.deepEqual(epe.followUps, keySpots(EPE_PLACES.find((p) => p.name === "Epe town")));
  // Unknown towns still get the original clarifying question.
  assert.match(clarifyingReply({ places: [{ name: "Atlantis", query: "Atlantis" }] }).answer, /Are you looking for directions within Atlantis/);
  for (const place of EPE_PLACES) {
    const line = visitorSummary(place);
    assert.doesNotMatch(line, /\[S|\[V|give directions|usually mean|check the map/i, place.name);
    assert.match(line, /^[A-Z0-9]/, place.name);
  }
});

test("Map AI: the knowledge reaches the model and the needless questions are ruled out", () => {
  const ai = read("frontend/apps/main/lib/ai/map-assistant.ts");
  assert.match(ai, /import \{ knowledgeForModel \} from "\.\.\/epe-knowledge";/);
  assert.match(ai, /EPE_KNOWLEDGE \(EPE LAWA's reference guide; \[S\] sourced, \[V\] confirm first\)/);
  assert.match(ai, /"Epe local government" is the Epe Local Government Secretariat at Itamarun/);
  assert.match(ai, /A place listed there is known: never say you are not sure where it is/);
  assert.match(ai, /Never make up street names/);
  // A "Board at …" park only with a journey answer.
  assert.match(ai, /park: options\.length \? clean\(record\.park, 120\) : ""/);
  // Older cached answers (written without the knowledge base) are not replayed.
  assert.match(ai, /if \(row\.reply\.knowledge !== KNOWLEDGE_VERSION\) return null;/);
  assert.match(ai, /p_reply: \{ \.\.\.reply, knowledge: KNOWLEDGE_VERSION \}/);
  // The pinned T114 rules are still there.
  assert.match(ai, /Only when DATA has no DESTINATION and the visitor names only a town/);
  assert.match(ai, /return value && asksForStart\(value\.answer\) \? null : value;/);
  // Pick lists and offline aliases know the new names.
  for (const town of ["Itamarun", "Oke-Osho", "Ketu-Ereyun"]) {
    assert.match(read("frontend/apps/main/lib/map-location.ts"), new RegExp(`"${town}"`));
    assert.match(mobile("src/features/map-ai/areas.ts"), new RegExp(`"${town}"`));
  }
  assert.ok(matchAliases("epe local government").some((alias) => /Secretariat/.test(alias.means)));
});

test("rotation: a phone turned sideways fills the width; only tablets get the centred column", async () => {
  const source = mobile("src/lib/content-frame.ts");
  assert.match(source, /export const TABLET_MIN_SIDE = 600;/);
  assert.match(source, /const tablet = Math\.min\(windowWidth, windowHeight\) >= TABLET_MIN_SIDE;/);
  assert.match(mobile("app/_layout.tsx"), /contentFrame\(windowWidth, 0, windowHeight\)/);
  assert.match(mobile("app/(tabs)/_layout.tsx"), /contentFrame\(windowWidth, railPadding, windowHeight\)/);
  // The owner's screenshot: 784 × 344 dp landscape phone.
  const frame = (w, h, inset = 0) => {
    const available = Math.max(0, w - inset);
    const width = Math.min(w, h) >= 600 ? Math.min(available, 760) : available;
    return { width, gutter: Math.floor((available - width) / 2) };
  };
  assert.deepEqual(frame(784, 344), { width: 784, gutter: 0 });
  assert.deepEqual(frame(1194, 834), { width: 760, gutter: 217 });
});

test("sheets: long content scrolls and the buttons stay pinned; long forms are steps", () => {
  const sheet = mobile("src/components/ui/sheet.tsx");
  assert.match(sheet, /footer\?: ReactNode;/);
  assert.match(sheet, /\{footer \? <View style=\{styles\.footer\}>\{footer\}<\/View> : null\}/);
  assert.match(sheet, /body: \{ flexShrink: 1, minHeight: 0 \}/);
  const steps = mobile("src/components/ui/step-sheet.tsx");
  assert.match(steps, /subtitle=\{`Step \$\{at \+ 1\} of \$\{steps\.length\} · \$\{step\.label\}`\}/);
  assert.match(steps, /label=\{at < last \? "Next" : finishLabel\}/);
  const store = mobile("app/my-store.tsx");
  assert.match(store, /<StepSheet/);
  for (const label of ["Photo and name", "Price and stock", "Category and description"]) assert.match(store, new RegExp(`label: "${label}"`));
  assert.match(store, /finishLabel=\{existing \? "Save product" : "Add product"\}/);
  // Form sheets keep their action in the pinned footer.
  for (const [file, label] of [
    ["app/business/[slug].tsx", "Send claim"],
    ["app/my-businesses.tsx", "Start renewal"],
    ["app/my-businesses.tsx", "Save changes"],
    ["src/features/chat/components/composer.tsx", "Send poll"],
    ["src/features/news/comment-section.tsx", "Send private report"],
    ["src/features/news/correction-sheet.tsx", "Send correction report"],
    ["src/features/listings/gallery.tsx", "Send report"],
    ["src/features/settings/sections.tsx", "Turn on app lock"],
  ]) assert.match(mobile(file), new RegExp(`footer=\\{[^\\n]*${label}`), `${file}: ${label}`);
  // Checkout is two steps with the send buttons pinned.
  const page = mobile("app/stores/[slug].tsx");
  assert.match(page, /useState<"basket" \| "send">\("basket"\)/);
  assert.match(page, /label="Checkout on WhatsApp"/);
});

test("stores: browsing helpers sort, filter and summarise", () => {
  const p = (id, price, extra = {}) => ({ id, name: `Item ${id}`, description: null, price_kobo: price, stock: null, available: true, is_available: true, photo_key: null, category: null, sort_order: Number(id), hidden: false, updated_at: `2026-12-0${id}T00:00:00Z`, ...extra });
  const items = [p("1", 5000, { category: "Fish", name: "Croaker fish" }), p("2", 1000, { stock: 0 }), p("3", 3000, { stock: 2, category: "Fish" }), p("4", 9000, { hidden: true })];
  assert.equal(inStock(items[1]), false);
  assert.equal(stockNote(items[2]), "Only 2 left");
  assert.equal(stockNote(items[1]), "Out of stock");
  assert.deepEqual(sortProducts(items, "price_low").map((x) => x.id), ["2", "3", "1", "4"]);
  assert.deepEqual(sortProducts(items, "featured").map((x) => x.id), ["1", "3", "2", "4"], "sold out goes last");
  assert.deepEqual(filterProducts(items, { category: "Fish" }).map((x) => x.id), ["1", "3"]);
  assert.deepEqual(filterProducts(items, { search: "croaker" }).map((x) => x.id), ["1"]);
  assert.deepEqual(filterProducts(items, { inStockOnly: true }).map((x) => x.id), ["1", "3"]);
  assert.deepEqual(priceRange(items), { low: 1000, high: 5000 }, "hidden products don't count");
  const s = (id, categories, from) => ({ business_id: id, slug: id, name: id, area: null, logo_key: null, about: null, categories, whatsapp: null, phone: null, products: 1, from_kobo: from, cover_key: null });
  const stores = [s("a", ["Fish", "Food"], 5000), s("b", ["fish"], 1000), s("c", ["Phones"], null)];
  assert.equal(topCategories(stores)[0], "Fish");
  assert.deepEqual(arrangeStores(stores, { category: "FISH" }).map((x) => x.slug), ["a", "b"]);
  assert.deepEqual(arrangeStores(stores, { sort: "cheapest" }).map((x) => x.slug), ["b", "a", "c"]);
  const list = mobile("app/stores/index.tsx");
  assert.match(list, /\{ key: "cheapest", label: "Lowest price" \}/);
  assert.match(list, /const columns = width >= 900 \? 3 : width >= 600 \? 2 : 1;/);
  assert.match(mobile("app/my-store.tsx"), /<OwnerStat value=\{String\(inCount\)\} label="in stock" \/>/);
});
