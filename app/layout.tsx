import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "NovelDx — Clinical & Pilot Ops Console",
  description: "Internal console for clinical studies and pilot instrument deployments. Synthetic data only.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}