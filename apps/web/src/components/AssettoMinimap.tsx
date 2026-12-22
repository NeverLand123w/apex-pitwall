"use client";

import { useMemo, useState } from "react";
import type { BuiltTrack } from "@/engine/tracks/circuits";

export type MinimapMode = "FOLLOW" | "FULL" | "HIDDEN";

export interface MinimapDot {
  id: string;
  name: string;
  x: number;
  y: number;
  color: string;
}

interface AssettoMinimapProps {
  track: BuiltTrack;
  carX: number;
  carY: number;
  carAngle: number;
  playerColor: string;
  rivals: MinimapDot[];
  mode: MinimapMode;
  onCycleMode: () => void;
}

export function AssettoMinimap({
  track,
  carX,
  carY,
  carAngle,
  playerColor,
  rivals,
  mode,
  onCycleMode,
}: AssettoMinimapProps) {
  const [zoomSpan, setZoomSpan] = useState(1150);

  const { fullViewBox, mainPoints, pitPoints, amberCornerPath, redCornerPath, sfPt, pitBoxPt } =
    useMemo(() => {
      const xs = track.samples.map((s) => s.x);
      const ys = track.samples.map((s) => s.y);
      const pad = 340;
      const minX = Math.min(...xs) - pad;
      const maxX = Math.max(...xs) + pad;
      const minY = Math.min(...ys) - pad;
      const maxY = Math.max(...ys) + pad;

      // Batch all corner segments into just TWO lightweight SVG <path> strings!
      let amberD = "";
      let redD = "";
      const n = track.samples.length;
      for (let i = 0; i < n; i += 2) {
        const s = track.samples[i];
        const next = track.samples[(i + 2) % n];
        const curv = Math.abs(s.curvature);
        if (curv >= 0.045) {
          redD += `M${s.x.toFixed(0)} ${s.y.toFixed(0)}L${next.x.toFixed(0)} ${next.y.toFixed(0)}`;
        } else if (curv >= 0.028) {
          amberD += `M${s.x.toFixed(0)} ${s.y.toFixed(0)}L${next.x.toFixed(0)} ${next.y.toFixed(0)}`;
        }
      }

      return {
        fullViewBox: `${minX} ${minY} ${maxX - minX} ${maxY - minY}`,
        mainPoints: track.samples.map((s) => `${s.x.toFixed(0)},${s.y.toFixed(0)}`).join(" "),
        pitPoints: track.pitSamples.map((s) => `${s.x.toFixed(0)},${s.y.toFixed(0)}`).join(" "),
        amberCornerPath: amberD,
        redCornerPath: redD,
        sfPt: track.samples[track.startFinishIndex],
        pitBoxPt: track.pitBoxPoint,
      };
    }, [track]);

  if (mode === "HIDDEN") {
    return (
      <button
        onClick={onCycleMode}
        className="absolute bottom-4 left-4 z-20 rounded-lg border border-zinc-800 bg-zinc-950/85 px-3 py-1.5 font-mono text-[11px] font-bold text-zinc-300 backdrop-blur-md hover:border-zinc-600 hover:text-white"
      >
        MAP OFF (N)
      </button>
    );
  }

  const rotateDeg = -((carAngle * 180) / Math.PI) - 90;
  const followViewBox = `${-zoomSpan} ${-zoomSpan * 1.15} ${zoomSpan * 2} ${zoomSpan * 1.75}`;

  return (
    <div className="absolute bottom-4 left-4 z-20 w-56 overflow-hidden rounded-xl border border-zinc-800/90 bg-zinc-950/85 font-mono shadow-2xl backdrop-blur-md">
      <div className="flex items-center justify-between border-b border-zinc-800/80 px-2.5 py-1.5 text-[10px]">
        <button
          onClick={onCycleMode}
          className="font-bold tracking-wider text-zinc-200 hover:text-emerald-400"
          title="Switch Minimap Mode (N)"
        >
          {mode === "FOLLOW" ? "RADAR • CAR-UP (N)" : "CIRCUIT • FULL (N)"}
        </button>

        {mode === "FOLLOW" ? (
          <div className="flex items-center gap-1">
            <button
              onClick={() => setZoomSpan((z) => Math.max(650, z - 200))}
              className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-bold text-zinc-200 hover:bg-zinc-700"
              title="Zoom In"
            >
              +
            </button>
            <button
              onClick={() => setZoomSpan((z) => Math.min(2000, z + 200))}
              className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-bold text-zinc-200 hover:bg-zinc-700"
              title="Zoom Out"
            >
              −
            </button>
          </div>
        ) : (
          <span className="text-[9px] text-zinc-500">CLICK MAP</span>
        )}
      </div>

      <div onClick={onCycleMode} className="cursor-pointer p-1.5">
        {mode === "FOLLOW" ? (
          <svg viewBox={followViewBox} className="h-44 w-full">
            <g transform={`rotate(${rotateDeg}) translate(${-carX}, ${-carY})`}>
              <polyline
                points={pitPoints}
                fill="none"
                stroke="#52525b"
                strokeWidth="44"
                strokeLinecap="round"
              />
              <circle cx={pitBoxPt.x} cy={pitBoxPt.y} r="42" fill="#facc15" />

              <polygon
                points={mainPoints}
                fill="none"
                stroke="#3f3f46"
                strokeWidth="128"
                strokeLinejoin="round"
              />
              <polygon
                points={mainPoints}
                fill="none"
                stroke="#a1a1aa"
                strokeWidth="22"
                strokeLinejoin="round"
              />

              {amberCornerPath && (
                <path
                  d={amberCornerPath}
                  fill="none"
                  stroke="#f59e0b"
                  strokeWidth="36"
                  strokeLinecap="round"
                />
              )}
              {redCornerPath && (
                <path
                  d={redCornerPath}
                  fill="none"
                  stroke="#ef4444"
                  strokeWidth="36"
                  strokeLinecap="round"
                />
              )}

              <circle cx={sfPt.x} cy={sfPt.y} r="36" fill="#ffffff" />

              {rivals.map((r) => (
                <circle
                  key={r.id}
                  cx={r.x}
                  cy={r.y}
                  r="44"
                  fill={r.color}
                  stroke="#09090b"
                  strokeWidth="12"
                />
              ))}
            </g>

            <g>
              <circle r="64" fill={playerColor} opacity="0.22" />
              <polygon
                points="0,-58 -36,36 0,16 36,36"
                fill={playerColor}
                stroke="#ffffff"
                strokeWidth="12"
                strokeLinejoin="round"
              />
            </g>
          </svg>
        ) : (
          <svg viewBox={fullViewBox} className="h-44 w-full">
            <polyline
              points={pitPoints}
              fill="none"
              stroke="#52525b"
              strokeWidth="85"
              strokeLinecap="round"
            />
            <circle cx={pitBoxPt.x} cy={pitBoxPt.y} r="95" fill="#facc15" />

            <polygon
              points={mainPoints}
              fill="none"
              stroke="#3f3f46"
              strokeWidth="170"
              strokeLinejoin="round"
            />
            <polygon
              points={mainPoints}
              fill="none"
              stroke="#d4d4d8"
              strokeWidth="36"
              strokeLinejoin="round"
            />

            {amberCornerPath && (
              <path
                d={amberCornerPath}
                fill="none"
                stroke="#f59e0b"
                strokeWidth="55"
                strokeLinecap="round"
              />
            )}
            {redCornerPath && (
              <path
                d={redCornerPath}
                fill="none"
                stroke="#ef4444"
                strokeWidth="55"
                strokeLinecap="round"
              />
            )}

            <circle cx={sfPt.x} cy={sfPt.y} r="80" fill="#ffffff" />

            {rivals.map((r) => (
              <g key={r.id} transform={`translate(${r.x}, ${r.y})`}>
                <circle r="105" fill={r.color} stroke="#09090b" strokeWidth="26" />
                <text
                  y="-140"
                  textAnchor="middle"
                  fill="#e4e4e7"
                  fontSize="140"
                  fontWeight="bold"
                >
                  {r.name.slice(0, 3)}
                </text>
              </g>
            ))}

            <circle
              cx={carX}
              cy={carY}
              r="140"
              fill={playerColor}
              stroke="#ffffff"
              strokeWidth="38"
            />
          </svg>
        )}
      </div>
    </div>
  );
}