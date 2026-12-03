import type { Metadata, Viewport } from "next";
import "@fontsource/parisienne/400.css";
import "@fontsource-variable/dm-sans/index.css";
import "./globals.css";
import { SiteNav } from "@/components/SiteNav";

export const metadata: Metadata = {
  title: "Cloud Wine",
  description: "A household's wine list: what you have, and when to drink it.",
  applicationName: "Cloud Wine",
  appleWebApp: {
    capable: true,
    title: "Cloud Wine",
    statusBarStyle: "default",
  },
};

export const viewport: Viewport = {
  themeColor: "#6B1F3A",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className="flex min-h-dvh flex-col bg-canvas font-sans text-ink antialiased">
        <SiteNav />
        {children}
      </body>
    </html>
  );
}
