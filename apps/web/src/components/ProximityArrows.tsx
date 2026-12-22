"use client";

export interface ProximityBlip {
  id: string;
  name: string;
  color: string;
  forward: number; // + ahead, - behind (world units; 10 units = 1m)
  side: number;    // + right, - left
  dist: number;
}

interface ProximityArrowsProps {
  blips: ProximityBlip[];
}

export function ProximityArrows({ blips }: ProximityArrowsProps) {
  if (blips.length === 0) return null;

  // Closest threats on Left, Right, and directly Behind
  let closestLeft: ProximityBlip | null = null;
  let closestRight: ProximityBlip | null = null;
  let closestBehind: ProximityBlip | null = null;

  for (const b of blips) {
    // Side-by-side or diagonal flank zones
    if (b.side < -10 && b.forward > -95 && b.forward < 85) {
      if (!closestLeft || b.dist < closestLeft.dist) closestLeft = b;
    }
    if (b.side > 10 && b.forward > -95 && b.forward < 85) {
      if (!closestRight || b.dist < closestRight.dist) closestRight = b;
    }
    // Directly behind rear wing
    if (b.forward < -18 && Math.abs(b.side) < 65) {
      if (!closestBehind || b.dist < closestBehind.dist) closestBehind = b;
    }
  }

  const fmtMeters = (units: number) => `${Math.max(1, Math.round(units / 10))}m`;

  return (
    <div className="pointer-events-none fixed inset-0 z-10 overflow-hidden font-mono">
      {/* LEFT BLIND-SPOT ARROW */}
      {closestLeft && (
        <div
          className={`absolute top-1/2 left-[24%] flex -translate-y-1/2 items-center gap-2 rounded-xl border-2 px-3.5 py-2 shadow-2xl backdrop-blur-xs transition-all ${
            closestLeft.dist < 68
              ? "animate-pulse border-red-500 bg-red-600/35 text-red-100"
              : "border-amber-400/90 bg-amber-500/25 text-amber-100"
          }`}
        >
          <span className="text-2xl font-black leading-none">◀</span>
          <div>
            <div className="text-[10px] font-black tracking-widest">CAR LEFT</div>
            <div className="text-xs font-bold">
              {closestLeft.name} • {fmtMeters(closestLeft.dist)}
            </div>
          </div>
        </div>
      )}

      {/* RIGHT BLIND-SPOT ARROW */}
      {closestRight && (
        <div
          className={`absolute top-1/2 right-[24%] flex -translate-y-1/2 items-center gap-2 rounded-xl border-2 px-3.5 py-2 text-right shadow-2xl backdrop-blur-xs transition-all ${
            closestRight.dist < 68
              ? "animate-pulse border-red-500 bg-red-600/35 text-red-100"
              : "border-amber-400/90 bg-amber-500/25 text-amber-100"
          }`}
        >
          <div>
            <div className="text-[10px] font-black tracking-widest">CAR RIGHT</div>
            <div className="text-xs font-bold">
              {closestRight.name} • {fmtMeters(closestRight.dist)}
            </div>
          </div>
          <span className="text-2xl font-black leading-none">▶</span>
        </div>
      )}

      {/* REAR BUMPER / MIRROR ARROW */}
      {closestBehind && (
        <div
          className={`absolute bottom-36 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-xl border-2 px-4 py-1.5 shadow-2xl backdrop-blur-xs ${
            closestBehind.dist < 65
              ? "animate-pulse border-red-500 bg-red-600/35 text-red-100"
              : "border-amber-400/90 bg-amber-500/25 text-amber-100"
          }`}
        >
          <span className="text-lg font-black leading-none">▼</span>
          <span className="text-xs font-black tracking-wider">
            BEHIND: {closestBehind.name} ({fmtMeters(closestBehind.dist)})
          </span>
          <span className="text-lg font-black leading-none">▼</span>
        </div>
      )}

      {/* COMPACT AUTO-SHOW PROXIMITY RADAR (above rear arrow, only visible when cars are near) */}
      <div className="absolute bottom-48 left-1/2 -translate-x-1/2 rounded-full border border-zinc-700/80 bg-zinc-950/65 p-1.5 backdrop-blur-xs">
        <svg viewBox="-180 -180 360 360" className="h-24 w-24">
          {/* Range rings (8m & 16m) */}
          <circle cx="0" cy="0" r="165" fill="none" stroke="#3f3f46" strokeWidth="4" />
          <circle
            cx="0"
            cy="0"
            r="85"
            fill="none"
            stroke="#52525b"
            strokeWidth="3"
            strokeDasharray="10 10"
          />

          {/* Player car silhouette in center (always pointing UP) */}
          <rect x="-11" y="-22" width="22" height="44" rx="5" fill="#ffffff" />

          {/* Nearby cars mapped into local car space (X = side, Y = -forward) */}
          {blips.map((b) => {
            const rx = Math.max(-155, Math.min(155, b.side));
            const ry = Math.max(-155, Math.min(155, -b.forward));
            const danger = b.dist < 70;
            return (
              <g key={b.id} transform={`translate(${rx}, ${ry})`}>
                <rect
                  x="-11"
                  y="-20"
                  width="22"
                  height="40"
                  rx="5"
                  fill={danger ? "#ef4444" : b.color}
                  stroke={danger ? "#fef08a" : "#ffffff"}
                  strokeWidth="4"
                />
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}