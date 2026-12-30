// apps/web/src/app/api/daily/route.ts
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const SERVER_URL = (process.env.NEXT_PUBLIC_SERVER_URL ?? "http://localhost:4000").replace(
  /\/+$/,
  ""
);

export async function GET() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const res = await fetch(`${SERVER_URL}/api/daily`, {
      cache: "no-store",
      signal: controller.signal,
    });
    clearTimeout(timeout);
    const data = await res.json();
    return NextResponse.json(data, { status: res.status });
  } catch {
    clearTimeout(timeout);
    return NextResponse.json({ error: "Leaderboard unavailable" }, { status: 503 });
  }
}

export async function POST(req: Request) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const body = await req.json();
    const res = await fetch(`${SERVER_URL}/api/daily/submit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    clearTimeout(timeout);
    const data = await res.json();
    return NextResponse.json(data, { status: res.status });
  } catch {
    clearTimeout(timeout);
    return NextResponse.json({ ok: false, error: "Leaderboard unavailable" }, { status: 503 });
  }
}