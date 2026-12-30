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
  weight: ["600", "700", "900"],
});

const focusRing =
  "focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-sky-500";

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
    if (!name) return setError("Please enter your name.");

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
    <main className="flex min-h-screen flex-col items-center justify-center bg-red-600 p-5 text-black">
      <div className={`${displayFont.className} mb-4 text-3xl font-black uppercase italic text-white`}>
        Apex Pitwall <span className="text-yellow-300">GP</span>
      </div>

      <form
        onSubmit={handleJoin}
        className="w-full max-w-md border-4 border-black bg-white p-7 shadow-[10px_10px_0_#000]"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="bg-black px-2.5 py-1 text-xs font-black uppercase text-yellow-300">
            Race invite
          </span>
          <span className={`${displayFont.className} text-2xl font-black uppercase italic`}>
            Room {cleanCode}
          </span>
        </div>

        <h1 className={`${displayFont.className} mt-3 text-4xl font-black uppercase italic leading-none`}>
          Join the grid
        </h1>
        <p className="mt-1.5 text-sm font-medium text-neutral-600">
          No sign-up needed. Enter your name and jump straight into the lobby.
        </p>

        <label className="mt-5 block text-sm font-bold">
          Your driver name
          <input
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            maxLength={20}
            autoFocus
            placeholder="e.g. Alex"
            className={`mt-1 w-full border-2 border-black bg-white px-4 py-3 text-lg font-bold text-black ${focusRing}`}
          />
        </label>

        <div className="mt-4">
          <p className="mb-1 text-xs font-bold uppercase text-neutral-600">Graphics</p>
          <div className="grid grid-cols-3 gap-1.5">
            {(["LOW", "MEDIUM", "HIGH"] as GraphicsPreset[]).map((preset) => (
              <button
                key={preset}
                type="button"
                aria-pressed={graphicsPreset === preset}
                onClick={() => {
                  setGraphicsPreset(preset);
                  saveGraphicsPreset(preset);
                }}
                className={`border-2 border-black py-2 text-xs font-black uppercase ${focusRing} ${graphicsPreset === preset ? "bg-black text-yellow-300" : "bg-white hover:bg-neutral-100"
                  }`}
              >
                {preset.toLowerCase()}
              </button>
            ))}
          </div>
        </div>

        {error && (
          <p role="alert" className="mt-4 font-bold text-red-700">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={joining}
          className={`mt-6 block w-full -skew-x-6 bg-yellow-300 py-4 text-center text-2xl font-black uppercase italic text-black shadow-[6px_6px_0_#000] transition hover:bg-yellow-200 disabled:opacity-50 ${displayFont.className} ${focusRing}`}
        >
          {joining ? "Connecting…" : "Enter lobby"}
        </button>

        <div className="mt-6 flex items-center justify-between border-t-2 border-black pt-4 text-xs font-bold text-neutral-600">
          <span>WASD / Touch • Space Boost</span>
          <Link href="/" className={`underline hover:text-black ${focusRing}`}>
            Home
          </Link>
        </div>
      </form>
    </main>
  );
}