import type { Metadata, Viewport } from "next";
import { PwaManager } from "@/components/PwaManager";
import "./globals.css";

export const metadata: Metadata = {
  title: "ShalaVaani — Voice-First School Communication",
  description:
    "Two-way voice-first multilingual communication between teachers and parents in India.",
  manifest: "/manifest.webmanifest",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#1d6fe8",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="mr">
      <body className="min-h-screen bg-slate-100 text-slate-900 antialiased">
        <div className="mx-auto min-h-screen w-full max-w-md bg-white shadow-md flex flex-col">
          <PwaManager />
          {children}
        </div>
      </body>
    </html>
  );
}
