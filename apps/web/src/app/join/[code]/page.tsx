// apps/web/src/app/join/[code]/page.tsx
import type { Metadata } from "next";
import { JoinRoomClient } from "./JoinRoomClient";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ code: string }>;
}): Promise<Metadata> {
  const { code } = await params;
  const cleanCode = code.toUpperCase();
  const title = `Join my Race Lobby — Room ${cleanCode} | APEX PITWALL GP`;
  const description =
    "Click to jump straight onto the 3D starting grid. No install, no sign-up required.";

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      images: [
        {
          url: `/api/og/join/${cleanCode}`,
          width: 1200,
          height: 630,
          alt: `Join APEX PITWALL GP Room ${cleanCode}`,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [`/api/og/join/${cleanCode}`],
    },
  };
}

export default async function JoinByLinkPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  return <JoinRoomClient cleanCode={code.toUpperCase()} />;
}