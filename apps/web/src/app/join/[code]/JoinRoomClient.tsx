// apps/web/src/app/join/[code]/JoinRoomClient.tsx
"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Saira_Semi_Condensed } from "next/font/google";
import type { GraphicsPreset } from "@apex/shared";
import { getSavedGraphicsPreset, saveGraphicsPreset } from "@/engine/graphicsConfig";
import {
  getReconnectToken,
  getSocket,
  getStoredDisplayName,
  getTabPlayerId,
  setReconnectToken,
  setStoredDisplayName,
} from "@/lib/socket";

const displayFont = Saira_Semi_Condensed({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
});

export function JoinRoomClient({ cleanCode }: { cleanCode: string }) {
  const router = useRouter();
  const [displayName, setDisplayName] = useState("Racer");
  const [graphicsPreset, setGraphicsPreset] = useState<GraphicsPreset>("MEDIUM");
  const [error, setError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);

  useEffect(() => {
    const saved = getStoredDisplayName();
    if (saved) setDisplayName(saved);
    setGraphicsPreset(getSavedGraphicsPreset());
  }, []);

  const handleJoin = (e: React.FormEvent) => {
    e.preventDefault();
    const name = displayName.trim();
    if (!name) return setError("Please enter a driver name.");

    setError(null);
    setJoining(true);
    setStoredDisplayName(name);

    const socket = getSocket();
    socket.emit(
      "room:join",
      {
        code: cleanCode,
        displayName: name,
        playerId: getTabPlayerId(),
        reconnectToken: getReconnectToken(cleanCode),
      },
      (res) => {
        setJoining(false);
        if (!res.ok) return setError(res.error);
        setReconnectToken(res.room.code, res.reconnectToken);
        router.push(`/room/${res.room.code}`);
      }
    );
  };

  return (
    <main
      className="flex min-h-screen flex-col items-center justify-center bg-[#08090d] p-6 text-zinc-100"
      style={{
        backgroundImage:
          "radial-gradient(ellipse at 50% 20%, rgba(14, 165, 233, 0.16), transparent 55%), linear-gradient(rgba(255,255,255,0.02) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.02) 1px, transparent 1px)",
        backgroundSize: "100% 100%, 56px 56px, 56px 56px",
      }}
    >
      <div className="mb-5 flex items-center gap-2.5">
        <div className="h-6 w-1.5 -skew-x-12 bg-red-600" />
        <span className={`${displayFont.className} text-xl font-bold tracking-wide text-white`}>
          APEX PITWALL <span className="text-red-500">GP</span>
        </span>
      </div>

      <form
        onSubmit={handleJoin}
        className="w-full max-w-md rounded-2xl border border-white/10 bg-[#11141c]/95 p-7 shadow-2xl"
      >
        <div className="flex items-center justify-between">
          <span className="rounded bg-sky-500/15 px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-widest text-sky-400">
            Friend Race Invite
          </span>
          <span className="rounded-lg border border-amber-400/40 bg-amber-400/10 px-3 py-1 font-mono text-sm font-black tracking-widest text-amber-300">
            ROOM {cleanCode}
          </span>
        </div>

        <h1 className={`${displayFont.className} mt-3 text-3xl font-bold text-white`}>
          Take your place on the grid
        </h1>
        <p className="mt-1 text-xs text-zinc-400">
          No sign-up or download needed — enter your name and you&apos;re in the lobby in 3 seconds.
        </p>

        <div className="mt-5">
          <label
            htmlFor="join-name"
            className="block font-mono text-[10px] font-bold uppercase tracking-widest text-zinc-400"
          >
            Your Driver Name
          </label>
          <input
            id="join-name"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            maxLength={20}
            autoFocus
            placeholder="e.g. Alex"
            className="mt-1.5 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-3 font-mono text-sm font-bold text-white outline-none focus:border-sky-400"
          />
        </div>

        <div className="mt-4">
          <div className="font-mono text-[10px] font-bold uppercase tracking-widest text-zinc-400">
            Graphics Quality (Pick LOW for older laptops)
          </div>
          <div className="mt-1.5 grid grid-cols-3 gap-1.5 font-mono text-xs">
            {(["LOW", "MEDIUM", "HIGH"] as GraphicsPreset[]).map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => {
                  setGraphicsPreset(preset);
                  saveGraphicsPreset(preset);
                }}
                className={`rounded-lg py-2 font-bold transition ${
                  graphicsPreset === preset
                    ? "bg-zinc-200 text-zinc-950"
                    : "border border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-white"
                }`}
              >
                {preset}
              </button>
            ))}
          </div>
        </div>

        {error && (
          <div className="mt-4 rounded-xl border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 font-mono text-xs text-red-300">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={joining}
          className="mt-5 w-full rounded-xl bg-red-600 py-3.5 font-mono text-sm font-black uppercase tracking-widest text-white shadow-lg shadow-red-600/30 transition hover:bg-red-500 disabled:opacity-50"
        >
          {joining ? "ENTERING LOBBY..." : "JOIN RACE LOBBY →"}
        </button>

        <div className="mt-5 flex items-center justify-between border-t border-white/10 pt-4 font-mono text-[11px] text-zinc-500">
          <span>Controls: WASD / Gamepad • Space: ERS</span>
          <Link href="/" className="font-bold text-zinc-300 hover:text-white">
            Home
          </Link>
        </div>
      </form>
    </main>
  );
}