// apps/web/src/app/api/og/join/[code]/route.tsx
import { ImageResponse } from "next/og";

export const runtime = "edge";

export async function GET(
  _req: Request,
  context: { params: Promise<{ code: string }> }
) {
  const { code } = await context.params;
  const cleanCode = code.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4) || "RACE";

  return new ImageResponse(
    (
      <div
        style={{
          width: "1200px",
          height: "630px",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "56px 68px",
          background: "linear-gradient(135deg, #090a0e 0%, #171923 100%)",
          color: "#f4f4f5",
          fontFamily: "sans-serif",
          borderTop: "12px solid #dc2626",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "18px" }}>
          <div style={{ width: "12px", height: "48px", background: "#dc2626" }} />
          <div style={{ fontSize: "34px", fontWeight: 900, letterSpacing: "2px" }}>
            APEX PITWALL <span style={{ color: "#ef4444" }}>GP</span>
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
          <div
            style={{
              fontSize: "24px",
              fontWeight: 700,
              color: "#38bdf8",
              letterSpacing: "4px",
              textTransform: "uppercase",
            }}
          >
            PRIVATE MULTIPLAYER RACE INVITE
          </div>
          <div style={{ fontSize: "66px", fontWeight: 900, lineHeight: 1.05 }}>
            JOIN ROOM <span style={{ color: "#facc15" }}>{cleanCode}</span>
          </div>
          <div style={{ fontSize: "28px", color: "#a1a1aa", marginTop: "8px" }}>
            No download • No sign-up • Click to take your spot on the starting grid
          </div>
        </div>

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            borderTop: "2px solid rgba(255,255,255,0.12)",
            paddingTop: "24px",
            fontSize: "22px",
            color: "#d4d4d8",
          }}
        >
          <span>3D Browser Racing • Up to 8 Friends + AI Backfill</span>
          <span
            style={{
              background: "#dc2626",
              color: "#ffffff",
              padding: "10px 26px",
              borderRadius: "10px",
              fontWeight: 900,
            }}
          >
            ENTER LOBBY →
          </span>
        </div>
      </div>
    ),
    { width: 1200, height: 630 }
  );
}