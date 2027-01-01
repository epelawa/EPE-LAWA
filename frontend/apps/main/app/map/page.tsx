import type { Metadata, Viewport } from "next";
import { pageMetadata } from "../../lib/metadata";
import MapAssistant from "./map-assistant";

// Route-specific title, description, canonical and Open Graph/Twitter cards, so a
// /map link shared on WhatsApp previews as the directions assistant, not the homepage.
// The preview image is app/map/opengraph-image.tsx (file-based, overrides share.png).
export const metadata: Metadata = pageMetadata({
  title: "Map & Directions in Epe",
  description: "Ask the EPE LAWA directions assistant about roads, markets and landmarks in Epe Division: routes, bike, cab and bus fares, and Google Maps directions you can share on WhatsApp.",
  path: "/map",
});

/** The on-screen keyboard shrinks the layout (and 100dvh) instead of covering the composer. */
export const viewport: Viewport = { themeColor: "#F1F4FA", interactiveWidget: "resizes-content" };

/**
 * Find-your-way (owner brief, 2026-11-28 and 2026-11-29): the page IS the
 * interactive map and assistant. The empty state has no prefilled questions;
 * visitors can choose points and routes directly. Corrections and manual directions live on
 * /map/contribute.
 */
export default function MapPage() {
  return <MapAssistant />;
}
