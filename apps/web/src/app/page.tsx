"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { buildTrackById, TRACK_LIST, type TrackId } from "@/engine/tracks/circuits";
import {
  getSocket,
  getStoredDisplayName,
  getTabPlayerId,
  setStoredDisplayName,
} from "@/lib/socket";

const SERVER_URL = process.env.NEXT_PUBLIC_SERVER_URL ?? "http://localhost:4000";

function LiveCircuitPreview({ trackId }: { trackId: TrackId }) {
  const track = useMemo(() => buildTrackById(trackId), [trackId]);
  const [dotIdx, setDotIdx] = useState(0);

  useEffect(() => {
    setDotIdx(0);
    const id = setInterval(() => {
      setDotIdx((prev) => (prev + 3) % track.samples.length);
    }, 32);
    return () => clearInterval(id);
  }, [track]);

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
  const lengthKm = (track.totalLength / 4800).toFixed(2);

  return (
    <div className="flex h-full flex-col justify-between rounded-2xl border border-white/10 bg-zinc-900/60 p-6 backdrop-blur-md">
      <div className="flex items-start justify-between">
        <div>
          <span className="font-mono text-[10px] font-bold uppercase tracking-[0.25em] text-red-500">
            Selected Circuit
          </span>
          <h2 className="mt-0.5 text-2xl font-black text-white">{track.data.name}</h2>
          <p className="font-mono text-xs text-zinc-400">{track.data.country}</p>
        </div>
        <div className="text-right font-mono">
          <div className="text-lg font-black text-white">{lengthKm} KM</div>
          <div
            className={`text-[10px] font-bold uppercase ${
              track.data.difficulty === "Extreme"
                ? "text-red-400"
                : track.data.difficulty === "Hard"
                  ? "text-amber-400"
                  : "text-emerald-400"
            }`}
          >
            {track.data.difficulty}
          </div>
        </div>
      </div>

      <div className="my-4 flex flex-1 items-center justify-center">
        <svg viewBox={viewBox} className="h-64 w-full drop-shadow-[0_0_24px_rgba(239,68,68,0.2)]">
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
            stroke="#ef4444"
            strokeWidth="260"
            strokeLinejoin="round"
            opacity="0.14"
          />
          <polygon
            points={mainPoints}
            fill="none"
            stroke="#27272a"
            strokeWidth="170"
            strokeLinejoin="round"
          />
          <polygon
            points={mainPoints}
            fill="none"
            stroke="#f4f4f5"
            strokeWidth="44"
            strokeLinejoin="round"
          />
          <circle cx={sfPt.x} cy={sfPt.y} r="120" fill="#ffffff" />
          <circle cx={activePt.x} cy={activePt.y} r="230" fill="#ef4444" opacity="0.28" />
          <circle
            cx={activePt.x}
            cy={activePt.y}
            r="135"
            fill="#ef4444"
            stroke="#ffffff"
            strokeWidth="38"
          />
        </svg>
      </div>

      <p className="text-xs text-zinc-400">{track.data.description}</p>
    </div>
  );
}

export default function HomePage() {
  const router = useRouter();

  const [mode, setMode] = useState<"SOLO" | "MULTIPLAYER">("SOLO");
  const [displayName, setDisplayName] = useState("Racer");
  const [selectedTrack, setSelectedTrack] = useState<TrackId>("apex-gp");
  const [joinCode, setJoinCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [serverOnline, setServerOnline] = useState<boolean | null>(null);

  useEffect(() => {
    const saved = getStoredDisplayName();
    if (saved) setDisplayName(saved);

    let cancelled = false;
    fetch(`${SERVER_URL}/health`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(() => {
        if (!cancelled) setServerOnline(true);
      })
      .catch(() => {
        if (!cancelled) setServerOnline(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleNameChange = (val: string) => {
    setDisplayName(val);
    setStoredDisplayName(val.trim() || "Racer");
  };

  const handleCreateLobby = () => {
    const cleanName = displayName.trim();
    if (!cleanName) return setError("Enter your Driver Name first.");
    setError(null);
    setCreating(true);
    setStoredDisplayName(cleanName);

    getSocket().emit(
      "room:create",
      { displayName: cleanName, playerId: getTabPlayerId() },
      (res) => {
        setCreating(false);
        if (!res.ok) return setError(res.error);
        router.push(`/room/${res.room.code}`);
      }
    );
  };

  const handleJoinByCode = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = joinCode.trim().toUpperCase();
    if (cleanCode.length !== 4) return setError("Room code must be 4 characters (e.g. X9K2).");
    setError(null);
    setStoredDisplayName(displayName.trim() || "Racer");
    router.push(`/join/${cleanCode}`);
  };

  return (
    <div
      className="flex min-h-screen flex-col justify-between bg-[#09090c] text-zinc-100"
      style={{
        backgroundImage:
          "radial-gradient(ellipse at 75% 30%, rgba(220, 38, 38, 0.14), transparent 50%), linear-gradient(rgba(255,255,255,0.02) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.02) 1px, transparent 1px)",
        backgroundSize: "100% 100%, 48px 48px, 48px 48px",
      }}
    >
      {/* Clean Header */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 px-8 py-4">
        <div className="flex items-center gap-3">
          <div className="h-7 w-1.5 -skew-x-12 bg-red-600" />
          <div className="text-xl font-black tracking-tight text-white">
            APEX PITWALL <span className="text-red-500">GP</span>
          </div>
        </div>

        <div className="flex items-center gap-2 rounded-full border border-white/10 bg-zinc-900 px-3.5 py-1.5 font-mono text-[11px]">
          <span
            className={`h-2 w-2 rounded-full ${
              serverOnline === true
                ? "bg-emerald-400"
                : serverOnline === false
                  ? "bg-amber-400"
                  : "bg-zinc-600"
            }`}
          />
          <span className="text-zinc-300">
            {serverOnline === true
              ? "MULTIPLAYER ONLINE"
              : serverOnline === false
                ? "OFFLINE (SOLO ONLY)"
                : "CONNECTING..."}
          </span>
        </div>
      </header>

      {/* Main Centered Split Panel */}
      <main className="mx-auto grid w-full max-w-6xl flex-1 items-center gap-8 px-6 py-8 lg:grid-cols-12">
        {/* LEFT: Simple 2-Tab Mode Switcher (SOLO vs MULTIPLAYER) */}
        <div className="rounded-2xl border border-white/10 bg-zinc-900/85 p-6 shadow-2xl backdrop-blur-md lg:col-span-6">
          {/* Step 1: Big Clear Mode Selector */}
          <div className="grid grid-cols-2 gap-2 rounded-xl bg-zinc-950 p-1.5 font-mono">
            <button
              onClick={() => {
                setMode("SOLO");
                setError(null);
              }}
              className={`rounded-lg py-3 text-xs font-black uppercase tracking-wider transition ${
                mode === "SOLO"
                  ? "bg-red-600 text-white shadow-lg shadow-red-600/30"
                  : "text-zinc-400 hover:text-white"
              }`}
            >
              1. Solo Race
            </button>
            <button
              onClick={() => {
                setMode("MULTIPLAYER");
                setError(null);
              }}
              className={`rounded-lg py-3 text-xs font-black uppercase tracking-wider transition ${
                mode === "MULTIPLAYER"
                  ? "bg-sky-500 text-zinc-950 shadow-lg shadow-sky-500/30"
                  : "text-zinc-400 hover:text-white"
              }`}
            >
              2. Play With Friends
            </button>
          </div>

          {/* Driver Name (used in both modes) */}
          <div className="mt-5">
            <label className="block font-mono text-[10px] font-bold uppercase tracking-widest text-zinc-400">
              Your Driver Name
            </label>
            <input
              value={displayName}
              onChange={(e) => handleNameChange(e.target.value)}
              maxLength={18}
              placeholder="Enter your name..."
              className="mt-1.5 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-3 font-mono text-sm font-bold text-white outline-none focus:border-red-500"
            />
          </div>

          {/* SOLO MODE CONTENT */}
          {mode === "SOLO" ? (
            <div className="mt-5 space-y-5">
              <div>
                <div className="font-mono text-[10px] font-bold uppercase tracking-widest text-zinc-400">
                  Choose Circuit
                </div>
                <div className="mt-2 grid grid-cols-3 gap-2 font-mono">
                  {TRACK_LIST.map((t) => {
                    const active = t.id === selectedTrack;
                    return (
                      <button
                        key={t.id}
                        onClick={() => setSelectedTrack(t.id)}
                        className={`rounded-xl border-2 px-3 py-3 text-left transition ${
                          active
                            ? "border-red-500 bg-red-600/15 text-white"
                            : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-600"
                        }`}
                      >
                        <div className="text-xs font-black">
                          {t.id === "apex-gp"
                            ? "SILVERSTONE"
                            : t.id === "monza-temple"
                              ? "MONZA"
                              : "MONACO"}
                        </div>
                        <div className="mt-0.5 text-[10px] text-zinc-500">{t.difficulty}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2.5 pt-1">
                <Link
                  href={`/solo?go=1&track=${selectedTrack}&laps=10&grid=10&pits=1&diff=PRO`}
                  className="block w-full rounded-xl bg-red-600 py-4 text-center font-mono text-sm font-black uppercase tracking-widest text-white shadow-lg shadow-red-600/25 transition hover:bg-red-500"
                >
                  START 10-CAR GRAND PRIX →
                </Link>

                <div className="grid grid-cols-2 gap-2">
                  <Link
                    href={`/solo?track=${selectedTrack}`}
                    className="rounded-xl border border-zinc-700 bg-zinc-800/80 py-2.5 text-center font-mono text-xs font-bold text-zinc-200 hover:bg-zinc-700"
                  >
                    Custom Laps &amp; AI
                  </Link>
                  <Link
                    href={`/solo?go=1&track=${selectedTrack}&laps=10&grid=1&pits=0&diff=PRO`}
                    className="rounded-xl border border-zinc-800 bg-zinc-950 py-2.5 text-center font-mono text-xs font-bold text-emerald-400 hover:border-emerald-500/50"
                  >
                    Solo Practice (0 AI)
                  </Link>
                </div>
              </div>
            </div>
          ) : (
            /* MULTIPLAYER MODE CONTENT — Immediately Visible Create & Join! */
            <div className="mt-5 space-y-5">
              <div>
                <div className="font-mono text-[10px] font-bold uppercase tracking-widest text-zinc-400">
                  Option A — Host a New Room (Up to 8 Friends)
                </div>
                <button
                  onClick={handleCreateLobby}
                  disabled={creating}
                  className="mt-2 w-full rounded-xl bg-sky-500 py-4 font-mono text-sm font-black uppercase tracking-widest text-zinc-950 shadow-lg shadow-sky-500/25 transition hover:bg-sky-400 disabled:opacity-50"
                >
                  {creating ? "CREATING ROOM..." : "CREATE PRIVATE ROOM →"}
                </button>
              </div>

              <div className="flex items-center gap-3 font-mono text-[10px] text-zinc-500">
                <div className="h-px flex-1 bg-zinc-800" />
                <span>OR</span>
                <div className="h-px flex-1 bg-zinc-800" />
              </div>

              <form onSubmit={handleJoinByCode}>
                <div className="font-mono text-[10px] font-bold uppercase tracking-widest text-zinc-400">
                  Option B — Join a Friend&apos;s 4-Letter Code
                </div>
                <div className="mt-2 flex gap-2">
                  <input
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                    maxLength={4}
                    placeholder="X9K2"
                    className="w-32 rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-3 text-center font-mono text-base font-black tracking-widest text-white uppercase outline-none focus:border-sky-400"
                  />
                  <button
                    type="submit"
                    className="flex-1 rounded-xl border border-zinc-700 bg-zinc-800 py-3 font-mono text-xs font-black uppercase tracking-wider text-white hover:bg-zinc-700"
                  >
                    JOIN ROOM →
                  </button>
                </div>
              </form>

              {error && (
                <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 font-mono text-xs text-red-300">
                  {error}
                </div>
              )}
            </div>
          )}
        </div>

        {/* RIGHT: Live Animated Circuit Map Preview */}
        <div className="lg:col-span-6">
          <LiveCircuitPreview trackId={selectedTrack} />
        </div>
      </main>

      {/* Clean Minimal Controls Footer */}
      <footer className="border-t border-white/10 bg-zinc-950/90 px-8 py-3 font-mono text-[11px] text-zinc-400">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-4">
            <span><strong className="text-white">WASD</strong> Drive</span>
            <span><strong className="text-white">SPACE</strong> ERS</span>
            <span><strong className="text-white">C</strong> Camera</span>
            <span><strong className="text-white">L</strong> Braking Line</span>
            <span><strong className="text-white">N</strong> Minimap</span>
            <span><strong className="text-white">M</strong> Audio</span>
          </div>
          <span className="text-zinc-500">
            Pit Stop: Stop in Yellow Box + Hold <strong className="text-zinc-300">S</strong>
          </span>
        </div>
      </footer>
    </div>
  );
}