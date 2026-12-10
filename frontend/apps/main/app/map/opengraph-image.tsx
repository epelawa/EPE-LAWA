import { ImageResponse } from "next/og";

export const alt = "EPE LAWA Map & Directions — find your way around Epe Division";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** WhatsApp/Facebook/X preview for /map links. Text only, no third-party fonts or map tiles. */
export default function MapOpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "72px 80px",
          background: "linear-gradient(135deg, #17264A 0%, #24407A 60%, #2F5AA8 100%)",
          color: "#FFFFFF",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", fontSize: 30, fontWeight: 700, letterSpacing: 4, color: "#A7C5F5" }}>EPE LAWA</div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", fontSize: 76, fontWeight: 800, lineHeight: 1.05 }}>Find your way around Epe</div>
          <div style={{ display: "flex", marginTop: 26, fontSize: 34, color: "#D5DEEE", lineHeight: 1.3 }}>
            Routes, bike, cab and bus fares, and Google Maps directions for Epe Division.
          </div>
        </div>
        <div style={{ display: "flex", fontSize: 28, color: "#AEBBD2" }}>epelawa.com/map</div>
      </div>
    ),
    size,
  );
}
