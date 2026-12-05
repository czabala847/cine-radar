import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { AppNav } from "@/components/layout/AppNav";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "CineRadar — Sala Privada",
  description:
    "Recomendador personal privado para streaming en Colombia cruzado con Letterboxd y ADN cinematográfico.",
  robots: {
    index: false,
    follow: false,
    nocache: true,
    googleBot: {
      index: false,
      follow: false,
      noimageindex: true,
    },
  },
};

export const viewport: Viewport = {
  themeColor: "#09090b",
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="es"
      className={`${geistSans.variable} ${geistMono.variable} dark h-full antialiased`}
    >
      <body className="cinema-bg min-h-full flex flex-col bg-zinc-950 text-zinc-100 selection:bg-amber-400/30 selection:text-amber-200">
        <AppNav />
        <div className="flex flex-1 flex-col pb-24 md:pb-0 md:pl-60">
          {children}
        </div>
      </body>
    </html>
  );
}
