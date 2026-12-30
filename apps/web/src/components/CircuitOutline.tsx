// apps/web/src/components/CircuitOutline.tsx
"use client";

import { useEffect, useMemo, useState } from "react";
import { buildTrackById, type TrackId } from "@/engine/tracks/circuits";

export function CircuitOutline({
  trackId,
  accent = "#ffffff",
  dotColor = "#fde047",
  animated = false,
  onRedStage = true,
  className = "h-28 w-full",
}: {
  trackId: TrackId;
  accent?: string;
  dotColor?: string;
  animated?: boolean;
  onRedStage?: boolean;
  className?: string;
}) {
  const track = useMemo(() => buildTrackById(trackId), [trackId]);
  const [dotIdx, setDotIdx] = useState(0);

  useEffect(() => {
    if (!animated) return;
    setDotIdx(0);
    const id = setInterval(() => {
      setDotIdx((prev) => (prev + 4) % track.samples.length);
    }, 34);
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
      {/* Pit lane */}
      <polyline
        points={pitPoints}
        fill="none"
        stroke={onRedStage ? "#000000" : "#52525b"}
        strokeWidth="115"
        strokeLinecap="round"
        opacity={onRedStage ? 0.55 : 1}
      />
      {/* Hard-edged bold outer track ribbon */}
      <polygon
        points={mainPoints}
        fill="none"
        stroke="#000000"
        strokeWidth={onRedStage ? 270 : 210}
        strokeLinejoin="round"
      />
      {/* Crisp inner racing line */}
      <polygon
        points={mainPoints}
        fill="none"
        stroke={accent}
        strokeWidth="58"
        strokeLinejoin="round"
      />
      {/* Start / finish line marker */}
      <circle cx={sfPt.x} cy={sfPt.y} r="135" fill="#ffffff" stroke="#000000" strokeWidth="45" />
      {/* Animated car dot */}
      {animated && (
        <>
          <circle cx={activePt.x} cy={activePt.y} r="250" fill={dotColor} opacity="0.32" />
          <circle
            cx={activePt.x}
            cy={activePt.y}
            r="155"
            fill={dotColor}
            stroke="#000000"
            strokeWidth="44"
          />
        </>
      )}
    </svg>
  );
}