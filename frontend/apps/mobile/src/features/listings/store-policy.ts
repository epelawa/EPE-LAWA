/**
 * Store-policy switch for paid listings (phase F, migration 20270121090000).
 *
 * Admin Settings → App Store payments writes app_settings 'store.policy'
 * { ios_listing_prices }. While it is false (the default), iPhones never show
 * plan prices, amounts paid or bank details: the owner sends the listing, and
 * the admin agrees the plan and any price with them outside the app. Android
 * and the website are never affected. While the setting loads, or when it
 * cannot be read, iPhones stay on the safe side (no prices).
 */
import { Platform } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "../../lib/supabase";

export type StorePolicy = { iosListingPrices: boolean };

export const DEFAULT_STORE_POLICY: StorePolicy = { iosListingPrices: false };

export function parseStorePolicy(value: unknown): StorePolicy {
  if (!value || typeof value !== "object" || Array.isArray(value)) return DEFAULT_STORE_POLICY;
  return { iosListingPrices: (value as { ios_listing_prices?: unknown }).ios_listing_prices === true };
}

/** Prices, payments and bank details may show on this platform. */
export function listingPricesAllowed(os: string, policy: StorePolicy | null | undefined): boolean {
  if (os !== "ios") return true;
  return Boolean(policy?.iosListingPrices);
}

export async function fetchStorePolicy(): Promise<StorePolicy> {
  const { data, error } = await supabase().from("app_settings").select("value").eq("key", "store.policy").maybeSingle();
  if (error) return DEFAULT_STORE_POLICY;
  return parseStorePolicy((data as { value?: unknown } | null)?.value);
}

export const STORE_POLICY_KEY = ["app-settings", "store.policy"] as const;

export function useListingPrices(): boolean {
  const policy = useQuery({ queryKey: STORE_POLICY_KEY, queryFn: fetchStorePolicy, staleTime: 10 * 60_000, enabled: Platform.OS === "ios" });
  return listingPricesAllowed(Platform.OS, policy.data);
}

/** The words the owner sees instead of a price on iPhone. */
export const AGREED_WITH_ADMIN = "Agreed with the admin";
export const IOS_PLAN_NOTE = "Plan to be agreed with the admin.";
