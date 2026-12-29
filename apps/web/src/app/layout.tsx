// apps/web/src/app/layout.tsx
import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
  themeColor: "#08090d",
};

export const metadata: Metadata = {
  title: "APEX PITWALL GP — Zero-Install 3D Multiplayer Browser Racing",
  description:
    "Instant 3D open-wheel multiplayer racing in your browser. Share a 4-letter lobby link, race 3-to-5-lap sprints with dynamic rain & pit strategy, or chase the Daily Circuit Ghost.",
  openGraph: {
    title: "APEX PITWALL GP — 3D Multiplayer Browser Racing",
    description:
      "Zero-install 3D racing with instant friend lobbies, dynamic weather, pit strategy, and Daily Time Trial leaderboards.",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "APEX PITWALL GP",
    description: "Zero-install 3D multiplayer racing in your browser.",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-[#08090d] text-zinc-100">{children}</body>
    </html>
  );
}