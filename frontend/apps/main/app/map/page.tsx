import type { Metadata, Viewport } from "next";
import MapAssistant from "./map-assistant";

export const metadata: Metadata = {
  title: "Map & Navigation",
  description: "Ask the EPE LAWA directions assistant about any road, market or landmark in Epe Division: routes, bike, cab and bus fares, and Google Maps directions you can share on WhatsApp.",
  alternates: { canonical: "/map" },
};

/** The on-screen keyboard shrinks the layout (and 100dvh) instead of covering the composer. */
export const viewport: Viewport = { themeColor: "#F1F4FA", interactiveWidget: "resizes-content" };

/**
 * Find-your-way (owner brief, 2026-11-28 and 2026-11-29): the page IS the
 * assistant chat. No map opens on arrival; the empty state is one line of
 * intro and four suggestion cards. Corrections and manual directions live on
 * /map/contribute.
 */
export default function MapPage() {
  return <MapAssistant />;
}
