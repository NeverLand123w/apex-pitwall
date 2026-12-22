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
  nearestSampleIndex: number;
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
  nearestSampleIndex,
  playerColor,
  rivals,
  mode,
  onCycleMode,
}: AssettoMinimapProps) {
  const [zoomSpan, setZoomSpan] = useState(1250);

  const { fullViewBox, mainPoints, pitPoints, amberCornerPath, redCornerPath, sfPt, pitBoxPt } =
    useMemo(() => {
      const xs = track.samples.map((s) => s.x);
      const ys = track.samples.map((s) => s.y);
      const pad = 420;
      const minX = Math.min(...xs) - pad;
      const maxX = Math.max(...xs) + pad;
      const minY = Math.min(...ys) - pad;
      const maxY = Math.max(...ys) + pad;

      let amberD = "";
      let redD = "";
      const n = track.samples.length;
      for (let i = 0; i < n; i += 2) {
        const s = track.samples[i];
        const next = track.samples[(i + 2) % n];
        const curv = Math.abs(s.curvature);
        if (curv >= 0.042) {
          redD += `M${s.x.toFixed(0)} ${s.y.toFixed(0)}L${next.x.toFixed(0)} ${next.y.toFixed(0)}`;
        } else if (curv >= 0.024) {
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

  const upcomingCallout = useMemo(() => {
    const n = track.samples.length;
    let peak = 0;
    let peakSigned = 0;
    for (let k = 4; k <= 18; k++) {
      const c = track.samples[(nearestSampleIndex + k) % n].curvature;
      if (Math.abs(c) > peak) {
        peak = Math.abs(c);
        peakSigned = c;
      }
    }
    const dir = peakSigned > 0 ? "RIGHT ↱" : "LEFT ↰";
    if (peak >= 0.05) return { label: `HAIRPIN ${dir}`, tone: "text-red-400" };
    if (peak >= 0.032) return { label: `TIGHT ${dir}`, tone: "text-amber-300" };
    if (peak >= 0.018) return { label: `FAST ${dir}`, tone: "text-emerald-300" };
    return { label: "FLAT OUT ↑", tone: "text-zinc-400" };
  }, [track, nearestSampleIndex]);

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
    <div className="absolute bottom-4 left-4 z-20 w-60 overflow-hidden rounded-xl border border-zinc-800/90 bg-zinc-950/85 font-mono shadow-2xl backdrop-blur-md">
      <div className="flex items-center justify-between border-b border-zinc-800/80 px-2.5 py-1.5 text-[10px]">
        <button
          onClick={onCycleMode}
          className="font-bold tracking-wider text-zinc-200 hover:text-emerald-400"
          title="Switch Minimap Mode (N)"
        >
          {mode === "FOLLOW" ? "RADAR (N)" : "CIRCUIT (N)"}
        </button>

        <span className={`font-black tracking-wider ${upcomingCallout.tone}`}>
          {upcomingCallout.label}
        </span>

        {mode === "FOLLOW" && (
          <div className="flex items-center gap-1">
            <button
              onClick={() => setZoomSpan((z) => Math.max(700, z - 200))}
              className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-bold text-zinc-200 hover:bg-zinc-700"
            >
              +
            </button>
            <button
              onClick={() => setZoomSpan((z) => Math.min(2400, z + 200))}
              className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-bold text-zinc-200 hover:bg-zinc-700"
            >
              −
            </button>
          </div>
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
              <circle cx={pitBoxPt.x} cy={pitBoxPt.y} r="44" fill="#facc15" />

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
                  strokeWidth="38"
                  strokeLinecap="round"
                />
              )}
              {redCornerPath && (
                <path
                  d={redCornerPath}
                  fill="none"
                  stroke="#ef4444"
                  strokeWidth="38"
                  strokeLinecap="round"
                />
              )}

              <circle cx={sfPt.x} cy={sfPt.y} r="38" fill="#ffffff" />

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
              strokeWidth="105"
              strokeLinecap="round"
            />
            <circle cx={pitBoxPt.x} cy={pitBoxPt.y} r="120" fill="#facc15" />

            <polygon
              points={mainPoints}
              fill="none"
              stroke="#3f3f46"
              strokeWidth="210"
              strokeLinejoin="round"
            />
            <polygon
              points={mainPoints}
              fill="none"
              stroke="#d4d4d8"
              strokeWidth="44"
              strokeLinejoin="round"
            />

            {amberCornerPath && (
              <path
                d={amberCornerPath}
                fill="none"
                stroke="#f59e0b"
                strokeWidth="70"
                strokeLinecap="round"
              />
            )}
            {redCornerPath && (
              <path
                d={redCornerPath}
                fill="none"
                stroke="#ef4444"
                strokeWidth="70"
                strokeLinecap="round"
              />
            )}

            <circle cx={sfPt.x} cy={sfPt.y} r="105" fill="#ffffff" />

            {rivals.map((r) => (
              <circle
                key={r.id}
                cx={r.x}
                cy={r.y}
                r="115"
                fill={r.color}
                stroke="#09090b"
                strokeWidth="28"
              />
            ))}

            <circle
              cx={carX}
              cy={carY}
              r="165"
              fill={playerColor}
              stroke="#ffffff"
              strokeWidth="42"
            />
          </svg>
        )}
      </div>
    </div>
  );
}
