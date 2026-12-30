// apps/web/src/app/api/server-health/route.ts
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
    const res = await fetch(`${SERVER_URL}/health`, {
      cache: "no-store",
      signal: controller.signal,
    });
    clearTimeout(timeout);
    if (!res.ok) {
      return NextResponse.json({ online: false, status: res.status }, { status: 502 });
    }
    const data = await res.json();
    return NextResponse.json({ online: true, ...data });
  } catch {
    clearTimeout(timeout);
    return NextResponse.json({ online: false }, { status: 503 });
  }
}