// apps/web/src/lib/shareCard.ts
import type { TyreCompound } from "@apex/shared";
import { formatLapTime } from "@/engine/raceControl";

export interface ShareCardData {
  driverName: string;
  trackName: string;
  position: number;
  totalCars: number;
  bestLapMs: number | null;
  totalRaceMs: number;
  compoundsUsed: TyreCompound[];
  penaltySec: number;
  challengeUrl: string;
  isDaily?: boolean;
}

const COMPOUND_COLOR: Record<TyreCompound, string> = {
  SOFT: "#ef4444",
  MEDIUM: "#facc15",
  HARD: "#e4e4e7",
  WET: "#38bdf8",
};

export function downloadRaceShareCard(data: ShareCardData): void {
  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = 630;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  // Dark carbon gradient backdrop
  const bg = ctx.createLinearGradient(0, 0, 1200, 630);
  bg.addColorStop(0, "#090a0e");
  bg.addColorStop(1, "#161922");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1200, 630);

  // Subtle racing accent glow
  const glow = ctx.createRadialGradient(940, 180, 40, 940, 180, 480);
  glow.addColorStop(0, "rgba(220, 38, 38, 0.28)");
  glow.addColorStop(1, "rgba(220, 38, 38, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 1200, 630);

  // Top racing stripe
  ctx.fillStyle = "#dc2626";
  ctx.fillRect(0, 0, 1200, 10);

  // Brand Header
  ctx.fillStyle = "#dc2626";
  ctx.fillRect(64, 58, 12, 46);
  ctx.fillStyle = "#ffffff";
  ctx.font = "900 36px monospace";
  ctx.fillText("APEX PITWALL GP", 92, 92);

  ctx.fillStyle = "#94a3b8";
  ctx.font = "700 20px monospace";
  ctx.fillText(
    (data.isDaily ? "DAILY CIRCUIT TIME TRIAL" : "OFFICIAL RACE CLASSIFICATION").toUpperCase(),
    92,
    124
  );

  // Track & Driver Name
  ctx.fillStyle = "#e2e8f0";
  ctx.font = "900 54px sans-serif";
  ctx.fillText(data.driverName.toUpperCase().slice(0, 18), 64, 232);

  ctx.fillStyle = "#f59e0b";
  ctx.font = "700 24px monospace";
  ctx.fillText(data.trackName.toUpperCase(), 64, 272);

  // Big Finishing Position Badge (Right)
  const badgeColor =
    data.position === 1
      ? "#facc15"
      : data.position === 2
        ? "#e4e4e7"
        : data.position === 3
          ? "#f97316"
          : "#38bdf8";

  ctx.strokeStyle = badgeColor;
  ctx.lineWidth = 4;
  ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
  ctx.beginPath();
  ctx.roundRect(860, 110, 276, 195, 18);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = badgeColor;
  ctx.font = "900 104px monospace";
  ctx.textAlign = "center";
  ctx.fillText(`P${data.position}`, 998, 234);

  ctx.fillStyle = "#94a3b8";
  ctx.font = "700 22px monospace";
  ctx.fillText(`OUT OF ${data.totalCars} CARS`, 998, 278);
  ctx.textAlign = "left";

  // Telemetry Stat Cards
  const stats = [
    { label: "FASTEST LAP", value: formatLapTime(data.bestLapMs), color: "#c084fc" },
    { label: "TOTAL TIME", value: formatLapTime(data.totalRaceMs), color: "#ffffff" },
    {
      label: "PENALTIES",
      value: data.penaltySec > 0 ? `+${data.penaltySec}s` : "CLEAN RACE",
      color: data.penaltySec > 0 ? "#f87171" : "#34d399",
    },
  ];

  stats.forEach((st, idx) => {
    const x = 64 + idx * 368;
    ctx.fillStyle = "rgba(255, 255, 255, 0.04)";
    ctx.strokeStyle = "rgba(255, 255, 255, 0.12)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x, 332, 344, 120, 14);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#94a3b8";
    ctx.font = "700 18px monospace";
    ctx.fillText(st.label, x + 24, 372);

    ctx.fillStyle = st.color;
    ctx.font = "900 34px monospace";
    ctx.fillText(st.value, x + 24, 424);
  });

  // Tyre Strategy Pills
  ctx.fillStyle = "#94a3b8";
  ctx.font = "700 18px monospace";
  ctx.fillText("TYRE STRATEGY:", 64, 514);

  let pillX = 248;
  data.compoundsUsed.forEach((comp, idx) => {
    const col = COMPOUND_COLOR[comp];
    ctx.fillStyle = "rgba(255,255,255,0.06)";
    ctx.strokeStyle = col;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(pillX, 484, 120, 40, 20);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = col;
    ctx.font = "900 18px monospace";
    ctx.textAlign = "center";
    ctx.fillText(comp, pillX + 60, 510);
    ctx.textAlign = "left";

    pillX += 136;
    if (idx < data.compoundsUsed.length - 1) {
      ctx.fillStyle = "#64748b";
      ctx.fillText("→", pillX - 10, 511);
      pillX += 20;
    }
  });

  // Footer "Beat My Time" Invite Bar
  ctx.fillStyle = "rgba(220, 38, 38, 0.16)";
  ctx.fillRect(0, 558, 1200, 72);
  ctx.fillStyle = "#fca5a5";
  ctx.font = "900 22px monospace";
  ctx.fillText(`BEAT MY TIME →  ${data.challengeUrl}`, 64, 602);

  const link = document.createElement("a");
  link.download = `apex-pitwall-${data.driverName.toLowerCase().replace(/[^a-z0-9]/g, "")}-p${data.position}.png`;
  link.href = canvas.toDataURL("image/png");
  link.click();
}