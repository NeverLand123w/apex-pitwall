// apps/web/src/components/CircuitOutline.tsx
"use client";

import { useEffect, useMemo, useState } from "react";
import { buildTrackById, type TrackId } from "@/engine/tracks/circuits";

export function CircuitOutline({
  trackId,
  accent = "#ef4444",
  animated = false,
  className = "h-28 w-full",
}: {
  trackId: TrackId;
  accent?: string;
  animated?: boolean;
  className?: string;
}) {
  const track = useMemo(() => buildTrackById(trackId), [trackId]);
  const [dotIdx, setDotIdx] = useState(0);

  useEffect(() => {
    if (!animated) return;
    setDotIdx(0);
    const id = setInterval(() => {
      setDotIdx((prev) => (prev + 4) % track.samples.length);
    }, 36);
    return () => clearInterval(id);
  }, [track, animated]);

  const { viewBox, mainPoints, pitPoints, sfPt } = useMemo(() => {
    const xs = track.samples.map((s) => s.x);
    const ys = track.samples.map((s) => s.y);
    const pad = 620;
    const minX = Math.min(...xs) - pad;
    const maxX = Math.max(...xs) + pad;
    const minY = Math.min(...ys) - pad;
    const maxY = Math.max(...ys) + pad;
    return {
      viewBox: `${minX} ${minY} ${maxX - minX} ${maxY - minY}`,
      mainPoints: track.samples.map((s) => `${s.x.toFixed(0)},${s.y.toFixed(0)}`).join(" "),
      pitPoints: track.pitSamples.map((s) => `${s.x.toFixed(0)},${s.y.toFixed(0)}`).join(" "),
      sfPt: track.samples[track.startFinishIndex],
    };
  }, [track]);

  const activePt = track.samples[dotIdx % track.samples.length];

  return (
    <svg viewBox={viewBox} className={className} aria-hidden="true">
      <polyline
        points={pitPoints}
        fill="none"
        stroke="#52525b"
        strokeWidth="120"
        strokeLinecap="round"
      />
      <polygon
        points={mainPoints}
        fill="none"
        stroke={accent}
        strokeWidth="260"
        strokeLinejoin="round"
        opacity="0.16"
      />
      <polygon
        points={mainPoints}
        fill="none"
        stroke="#27272a"
        strokeWidth="175"
        strokeLinejoin="round"
      />
      <polygon
        points={mainPoints}
        fill="none"
        stroke="#e4e4e7"
        strokeWidth="46"
        strokeLinejoin="round"
      />
      <circle cx={sfPt.x} cy={sfPt.y} r="120" fill="#ffffff" />
      {animated && (
        <>
          <circle cx={activePt.x} cy={activePt.y} r="240" fill={accent} opacity="0.28" />
          <circle
            cx={activePt.x}
            cy={activePt.y}
            r="140"
            fill={accent}
            stroke="#ffffff"
            strokeWidth="36"
          />
        </>
      )}
    </svg>
  );
}