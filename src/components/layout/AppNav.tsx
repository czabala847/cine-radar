"use client";

import {
  BookmarkCheck,
  Compass,
  Dna,
  Film,
  Lock,
  Repeat,
  Search,
  Sparkles,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";

const NAV_ITEMS = [
  {
    href: "/",
    label: "Decide hoy",
    shortLabel: "Decide",
    icon: Sparkles,
  },
  {
    href: "/explore",
    label: "Catálogo CO",
    shortLabel: "Explorar",
    icon: Compass,
  },
  {
    href: "/rewatch",
    label: "Para repetir",
    shortLabel: "Repetir",
    icon: Repeat,
  },
  {
    href: "/library",
    label: "Mi Biblioteca",
    shortLabel: "Biblioteca",
    icon: BookmarkCheck,
  },
  {
    href: "/taste",
    label: "ADN de Gustos",
    shortLabel: "Mi ADN",
    icon: Dna,
  },
];

export function AppNav() {
  const pathname = usePathname();
  const router = useRouter();
  const [locking, setLocking] = useState(false);

  if (pathname === "/unlock") {
    return null;
  }

  async function handleLockSession() {
    if (locking) return;
    setLocking(true);
    try {
      const res = await fetch("/api/auth/pin", { method: "DELETE" });
      const data = (await res.json().catch(() => ({}))) as {
        pinEnabled?: boolean;
      };
      if (data.pinEnabled !== false) {
        router.replace("/unlock");
        router.refresh();
      }
    } finally {
      setLocking(false);
    }
  }

  return (
    <>
      {/* Sidebar Desktop */}
      <aside className="hidden md:fixed md:inset-y-0 md:left-0 md:z-40 md:flex md:w-60 md:flex-col md:border-r md:border-zinc-800/80 md:bg-zinc-950/90 md:px-4 md:py-6 md:backdrop-blur-xl">
        <Link href="/" className="group flex items-center gap-3 px-2">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-400/15 text-amber-300 ring-1 ring-amber-400/30 transition group-hover:bg-amber-400/25">
            <Film className="h-5 w-5" />
          </div>
          <div>
            <span className="block text-base font-semibold tracking-tight text-zinc-100">
              CineRadar
            </span>
            <span className="block text-[10px] font-semibold uppercase tracking-widest text-amber-300/80">
              Sala Personal · CO
            </span>
          </div>
        </Link>

        <nav className="mt-8 flex flex-1 flex-col gap-1.5" aria-label="Navegación principal">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === "/"
                ? pathname === "/"
                : pathname === item.href || pathname.startsWith(`${item.href}/`);

            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                  active
                    ? "bg-amber-400/15 text-amber-200 ring-1 ring-amber-400/30 shadow-sm shadow-amber-400/5"
                    : "text-zinc-400 hover:bg-zinc-900/90 hover:text-zinc-100"
                }`}
              >
                {active && (
                  <span className="absolute left-0 top-1/2 h-4 w-1 -translate-y-1/2 rounded-r-full bg-amber-400" />
                )}
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    active ? "text-amber-300" : "text-zinc-500"
                  }`}
                />
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="space-y-2 rounded-2xl border border-zinc-800/80 bg-zinc-900/45 p-3.5 text-xs text-zinc-400">
          <div className="flex items-center justify-between">
            <p className="font-semibold text-zinc-200">Streaming Colombia</p>
            <span className="h-2 w-2 rounded-full bg-emerald-400" title="Catálogo CO activo" />
          </div>
          <div className="flex flex-wrap gap-1 pt-0.5 text-[10px] font-medium">
            <span className="rounded-md border border-red-500/25 bg-red-500/10 px-1.5 py-0.5 text-red-200">
              Netflix
            </span>
            <span className="rounded-md border border-sky-400/25 bg-sky-500/10 px-1.5 py-0.5 text-sky-200">
              Prime
            </span>
            <span className="rounded-md border border-indigo-400/25 bg-indigo-500/10 px-1.5 py-0.5 text-indigo-200">
              Max
            </span>
            <span className="rounded-md border border-cyan-400/25 bg-cyan-500/10 px-1.5 py-0.5 text-cyan-200">
              Disney+
            </span>
          </div>
          <button
            type="button"
            onClick={handleLockSession}
            disabled={locking}
            className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-950/80 px-2.5 py-1.5 text-[11px] font-medium text-zinc-400 transition hover:border-amber-400/40 hover:text-amber-200 disabled:opacity-50"
          >
            <Lock className="h-3 w-3" />
            {locking ? "Cerrando..." : "Bloquear sala"}
          </button>
        </div>
      </aside>

      {/* Top Header Mobile */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-zinc-800/80 bg-zinc-950/90 px-4 py-2.5 backdrop-blur-xl md:hidden">
        <Link href="/" className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-400/15 text-amber-300 ring-1 ring-amber-400/30">
            <Film className="h-4 w-4" />
          </div>
          <div>
            <span className="text-sm font-bold tracking-tight text-zinc-100">
              CineRadar
            </span>
            <span className="ml-1.5 rounded bg-zinc-900 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300 ring-1 ring-zinc-800">
              CO
            </span>
          </div>
        </Link>

        <div className="flex items-center gap-2">
          {pathname !== "/explore" && (
            <Link
              href="/explore"
              aria-label="Buscar película o serie"
              className="inline-flex items-center gap-1.5 rounded-full border border-zinc-800 bg-zinc-900/90 px-3 py-1 text-xs font-medium text-zinc-300 active:scale-95"
            >
              <Search className="h-3.5 w-3.5 text-amber-300" />
              <span>Buscar</span>
            </Link>
          )}
          <button
            type="button"
            onClick={handleLockSession}
            disabled={locking}
            aria-label="Bloquear sala"
            title="Bloquear sala"
            className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-zinc-800 bg-zinc-900/90 text-zinc-400 transition hover:text-amber-300 active:scale-95 disabled:opacity-50"
          >
            <Lock className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      {/* Bottom Navigation Mobile (Thumb-friendly + Safe Area) */}
      <nav
        aria-label="Navegación móvil"
        className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-zinc-800/90 bg-zinc-950/95 px-1.5 pt-1.5 backdrop-blur-xl md:hidden"
      >
        <div className="mx-auto grid max-w-md grid-cols-5 gap-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === "/"
                ? pathname === "/"
                : pathname === item.href || pathname.startsWith(`${item.href}/`);

            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`flex flex-col items-center justify-center gap-0.5 rounded-2xl py-1.5 text-[10px] font-semibold transition active:scale-95 ${
                  active
                    ? "text-amber-300"
                    : "text-zinc-500 hover:text-zinc-300"
                }`}
              >
                <span
                  className={`flex h-7 w-11 items-center justify-center rounded-full transition ${
                    active
                      ? "bg-amber-400/15 ring-1 ring-amber-400/30"
                      : "bg-transparent"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                </span>
                <span className="truncate">{item.shortLabel}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </>
  );
}
