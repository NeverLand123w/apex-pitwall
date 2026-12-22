"use client";

import { use, useState } from "react";
import { useRouter } from "next/navigation";
import {
  getSocket,
  getStoredDisplayName,
  getTabPlayerId,
  setStoredDisplayName,
} from "@/lib/socket";

export default function JoinByLinkPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = use(params);
  const cleanCode = code.toUpperCase();
  const router = useRouter();

  const [displayName, setDisplayName] = useState(() => getStoredDisplayName() || "Engineer1");
  const [error, setError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);

  const handleJoin = (e: React.FormEvent) => {
    e.preventDefault();
    const name = displayName.trim();
    if (!name) return setError("Please enter a display name.");

    setError(null);
    setJoining(true);
    setStoredDisplayName(name);

    const socket = getSocket();
    socket.emit(
      "room:join",
      { code: cleanCode, displayName: name, playerId: getTabPlayerId() },
      (res) => {
        setJoining(false);
        if (!res.ok) return setError(res.error);
        router.push(`/room/${res.room.code}`);
      }
    );
  };

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-zinc-950 p-6 text-zinc-100">
      <form
        onSubmit={handleJoin}
        className="w-full max-w-sm rounded-2xl border border-zinc-800 bg-zinc-900 p-6"
      >
        <p className="text-xs font-semibold uppercase tracking-widest text-red-500">
          Pit-Wall Invite
        </p>
        <h1 className="mt-1 text-2xl font-bold">
          Join Room <span className="font-mono text-amber-400">{cleanCode}</span>
        </h1>
        <p className="mt-1 text-xs text-zinc-400">
          No sign-up needed—enter a name to step onto the pit wall.
        </p>

        <input
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
          maxLength={20}
          placeholder="Your display name"
          className="mt-5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3.5 py-2.5 text-sm text-white outline-none focus:border-red-500"
        />

        {error && (
          <div className="mt-3 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={joining}
          className="mt-4 w-full rounded-lg bg-red-600 py-2.5 text-sm font-bold text-white hover:bg-red-500 disabled:opacity-50"
        >
          {joining ? "Connecting..." : "Enter Room"}
        </button>
      </form>
    </main>
  );
}