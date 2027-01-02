import { useQuery } from "@tanstack/react-query";
import { Platform } from "react-native";
import type { ManagedContentKind } from "@epelawa/managed-content";
import { APP_VERSION } from "../../lib/config";
import { useAuth } from "../../stores/auth";
import { fetchManagedContent, type ManagedContentQueryOptions } from "./api";

export function useManagedContent(kind?: ManagedContentKind, options: Omit<ManagedContentQueryOptions, "kind" | "member" | "platform" | "version"> = {}) {
  const session = useAuth((state) => state.session);
  const member = Boolean(session);
  const platform = Platform.OS === "ios" ? "ios" : "android";
  const featured = Boolean(options.featured);
  const limit = options.limit ?? 20;
  return useQuery({
    queryKey: ["managed-content", kind ?? "all", member ? "members" : "public", platform, featured ? "featured" : "all", limit],
    queryFn: () => fetchManagedContent({ ...options, kind, member, platform, version: APP_VERSION }),
    staleTime: 5 * 60_000,
    enabled: options.enabled ?? true,
  });
}
