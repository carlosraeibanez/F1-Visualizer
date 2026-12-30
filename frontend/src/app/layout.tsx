import type { Metadata } from "next";
import { ReplayPlaybackProvider } from "@/components/ReplayPlaybackProvider";
import "./globals.css";

export const metadata: Metadata = {
  title: "F1 Pit-Wall | Telemetry & Strategy Hub",
  description:
    "Interactive Formula 1 telemetry visualizer and race strategy application powered by FastF1.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-pit-bg text-slate-100 antialiased">
        <ReplayPlaybackProvider>{children}</ReplayPlaybackProvider>
      </body>
    </html>
  );
}
