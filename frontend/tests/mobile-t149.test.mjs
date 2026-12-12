// T149: delete a store completely (owner + stores admin), store names that are
// never buried under the cover, and Telegram-style chat selection in the Square.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";

const repo = fileURLToPath(new URL("../../", import.meta.url));
const read = (path) => readFileSync(`${repo}${path}`, "utf8");
const mobile = (path) => read(`frontend/apps/mobile/${path}`);

test("delete store: migration, API wrappers, owner danger zone and admin control", () => {
  const sql = read("backend/supabase/migrations/20270202090000_store_delete.sql");
  assert.match(sql, /create or replace function public\.store_delete\(p_business uuid\)/);
  assert.match(sql, /perform public\.store_owned\(p_business\)/, "owner check");
  assert.match(sql, /message = 'store_suspended'/, "owners can't undo a suspension by deleting");
  assert.match(sql, /create or replace function public\.staff_store_delete\(p_business uuid, p_reason text\)/);
  assert.match(sql, /if not public\.staff_can_stores\(\)/);
  assert.match(sql, /message = 'reason_required'/);
  assert.match(sql, /revoke all on function public\.store_purge\(uuid\) from public, anon, authenticated;/, "the purge helper is internal");
  assert.match(sql, /o\.status <> 'paid'/, "paid fee orders stay as the record");
  assert.match(sql, /exists \(select 1 from public\.order_items i where i\.product_id = p\.id\)/, "products tied to an order line are hidden, not hard-deleted");

  const api = mobile("src/features/stores/api.ts");
  assert.match(api, /export const deleteStore = \(businessId: string\) => storeRpc<StoreDeleteResult>\("store_delete"/);
  assert.match(api, /export const staffDeleteStore = \(businessId: string, reason: string\) => storeRpc<StoreDeleteResult>\("staff_store_delete"/);
  assert.match(mobile("src/features/stores/checkout.ts"), /reason_required:/);

  const mine = mobile("app/my-store.tsx");
  assert.match(mine, /<DeleteStoreCard business=\{business\}/);
  assert.match(mine, /confirmLabel: "Delete store",\s*destructive: true/);
  assert.match(mine, /variant="danger" onPress=\{\(\) => void remove\(\)\}/);

  const admin = mobile("app/admin/stores.tsx");
  assert.match(admin, /<ReasonAction label="Delete store"/);
  assert.match(admin, /await staffDeleteStore\(businessId, reason\)/);
});

test("stores: only the logo overlaps the cover; the name sits below it in full", () => {
  const list = mobile("app/stores/index.tsx");
  assert.doesNotMatch(list, /cardBody/, "the old row that pulled the name up over the cover is gone");
  assert.match(list, /logo: \{ marginTop: -30,/);
  assert.match(list, /<AppText variant="title" numberOfLines=\{2\} style=\{styles\.name\}>\{item\.name\}<\/AppText>/);
  assert.match(list, /nameBlock: \{ gap: 2, paddingHorizontal: spacing\.md, marginTop: spacing\.sm \}/);

  const page = mobile("app/stores/[slug].tsx");
  assert.doesNotMatch(page, /heroCard: \{[^}]*marginTop: -/, "the name block no longer climbs onto the banner");
  assert.match(page, /logoRing: \{ marginTop: -40,/);
  assert.match(page, /<AppText variant="headline" numberOfLines=\{3\} style=\{styles\.heroName\} accessibilityRole="header">\{data\.name\}<\/AppText>/);
  assert.match(page, /contact: \{ flexDirection: "row", flexWrap: "wrap", gap: spacing\.sm \}/, "contact buttons wrap; none hide off-screen");
  assert.doesNotMatch(page, /<Button label="Share" icon="share-social-outline"/, "Share is in the top bar only, not twice");
});

test("Square: Telegram-style selection bar and top-right dropdown menus", () => {
  const square = mobile("app/(tabs)/square/index.tsx");
  assert.doesNotMatch(square, /rowMenu/, "no more centred long-press dialog");
  assert.match(square, /const header = selecting \? \(\s*<SelectionBar/);
  assert.match(square, /<BarIcon icon="close" label="Cancel selection" onPress=\{onClose\} \/>/);
  assert.match(square, /label=\{muted \? "Unmute" : "Mute"\}/);
  assert.match(square, /label=\{archived \? "Unarchive" : "Archive"\}/);
  assert.match(square, /<BarIcon icon="trash-outline" label="Delete" onPress=\{onDelete\} \/>/);
  assert.match(square, /<BarIcon icon="ellipsis-vertical" label="More actions" onPress=\{onMore\} \/>/);
  assert.match(square, /BackHandler\.addEventListener\("hardwareBackPress"/);
  assert.match(square, /const pressRow = \(row: InboxRow\) => \(selecting \? toggleSelect\(row\) : open\(row\)\);/);
  assert.match(square, /Promise\.allSettled\(targets\.map\(run\)\)/);
  // Every action from the old long-press menu is still there.
  for (const id of ["pin", "read", "unread", "lock", "info", "clear", "select-all"]) assert.match(square, new RegExp(`id: "${id}"`));
  assert.match(square, /if \(row\.kind === "group" \|\| row\.kind === "channel"\) return leave\(row\.id\);/, "delete leaves groups");
  assert.match(square, /await deleteChat\(row\.id\);/);
  assert.match(square, /visible=\{menu === "mute"\}/);
  assert.match(square, /<TopMenu visible=\{menu === "square"\}/, "the Square ⋮ menu drops from the top-right too");

  const item = mobile("src/features/chat/components/inbox-item.tsx");
  assert.match(item, /selected\?: boolean;/);
  assert.match(item, /accessibilityRole=\{selected === undefined \? "button" : "checkbox"\}/);
  assert.match(item, /\{selected \? <View style=\{styles\.check\}><Ionicons name="checkmark"/);

  const menu = mobile("src/components/ui/top-menu.tsx");
  assert.match(menu, /export function TopMenu/);
  assert.match(menu, /position: "absolute", right: spacing\.sm/, "anchored at the top-right");
  assert.match(menu, /accessibilityRole="menuitem"/);
  assert.match(menu, /useReduceMotion\(\)/);
});
