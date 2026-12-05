import NextLink from "next/link";
import type { ComponentProps } from "react";

/**
 * Site links do not prefetch by default. Prefetching loads every page whose link
 * scrolls into view, which costs server time for pages nobody opens. Public
 * pages come from the CDN cache, so opening one on tap is quick anyway. Pass
 * prefetch explicitly for the rare link that should warm up early.
 */
export default function Link({ prefetch = false, ...props }: ComponentProps<typeof NextLink>) {
  return <NextLink prefetch={prefetch} {...props} />;
}
