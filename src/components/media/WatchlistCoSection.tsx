"use client";

import {
  BookmarkCheck,
  ChevronRight,
  FileArchive,
  Loader2,
  RefreshCw,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { CatalogItemWithUserState } from "@/app/api/catalog/route";
import { MediaCard } from "@/components/media/MediaCard";
import { MediaDetailModal } from "@/components/media/MediaDetailModal";
import type { MediaItem } from "@/db/schema";
import {
  COLOMBIA_STREAMING_PLATFORMS,
  getTmdbImageUrl,
} from "@/lib/providers-co";

interface WatchlistCoSectionProps {
  maxItems?: number;
  refreshSignal?: number;
  onLibraryChanged?: () => void;
}

export function WatchlistCoSection({
  maxItems,
  refreshSignal = 0,
  onLibraryChanged,
}: WatchlistCoSectionProps) {
  const [items, setItems] = useState<CatalogItemWithUserState[]>([]);
  const [totalWatchlistCount, setTotalWatchlistCount] = useState(0);
  const [platformFilter, setPlatformFilter] = useState<number | "all">("all");
  const [resolvedSignal, setResolvedSignal] = useState<number | null>(null);
  const [refreshingCo, setRefreshingCo] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [selectedModalItem, setSelectedModalItem] =
    useState<CatalogItemWithUserState | null>(null);

  const loading = resolvedSignal === null;

  useEffect(() => {
    let active = true;
    fetch("/api/catalog?mode=watchlist-co")
      .then((res) => res.json().then((data) => ({ ok: res.ok, data })))
      .then(({ ok, data }) => {
        if (!active) return;
        if (ok) {
          setItems(data.results ?? []);
          setTotalWatchlistCount(data.totalWatchlistCount ?? 0);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) {
          setResolvedSignal(refreshSignal);
        }
      });

    return () => {
      active = false;
    };
  }, [refreshSignal]);

  const handleManualRefreshCo = useCallback(async () => {
    setRefreshingCo(true);
    try {
      const res = await fetch("/api/catalog?mode=watchlist-co&refresh=true");
      const data = await res.json();
      if (res.ok) {
        setItems(data.results ?? []);
        setTotalWatchlistCount(data.totalWatchlistCount ?? 0);
      }
    } catch {
      // Silencioso para no bloquear la vista principal
    } finally {
      setRefreshingCo(false);
    }
  }, []);

  function handleLocalUpdate(
    tmdbId: number,
    mediaType: "movie" | "tv",
    updated: CatalogItemWithUserState["libraryEntry"],
    coProviders?: MediaItem["coProviders"]
  ) {
    setItems((prev) =>
      prev
        .map((item) => {
          if (item.tmdbId === tmdbId && item.mediaType === mediaType) {
            return {
              ...item,
              coProviders: coProviders ?? item.coProviders,
              libraryEntry: updated,
            };
          }
          return item;
        })
        // Si ya la vio, la quitó de watchlist o la descartó, sale de este carril de pendientes
        .filter((item) => item.libraryEntry?.status === "watchlist")
    );

    onLibraryChanged?.();
  }

  const filteredItems =
    platformFilter === "all"
      ? items
      : items.filter((item) =>
          item.coProviders.some((p) => p.providerId === platformFilter)
        );

  const visibleItems =
    maxItems && !expanded ? filteredItems.slice(0, maxItems) : filteredItems;

  return (
    <section className="rounded-3xl border border-zinc-800/90 bg-zinc-900/45 p-5 sm:p-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-emerald-300">
            <BookmarkCheck className="h-4 w-4" />
            Cruce Directo · Oro de tu Watchlist
          </div>
          <h2 className="mt-1 text-lg font-bold tracking-tight text-zinc-50 sm:text-xl">
            De tu Watchlist → Disponibles hoy en tus plataformas de Colombia
          </h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            Películas y series que ya querías ver (en Letterboxd o CineRadar) y
            que están incluidas hoy mismo en tus suscripciones.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {totalWatchlistCount > 0 && (
            <button
              type="button"
              disabled={refreshingCo || loading}
              onClick={handleManualRefreshCo}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-emerald-500/40 hover:text-emerald-300 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshingCo ? "animate-spin" : ""}`}
              />
              {refreshingCo ? "Verificando CO..." : "Actualizar CO"}
            </button>
          )}

          <Link
            href="/library"
            className="inline-flex items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-amber-400/40 hover:text-amber-200"
          >
            Ver Watchlist ({totalWatchlistCount})
            <ChevronRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>

      {/* Filtro rápido por plataforma cuando hay resultados */}
      {items.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setPlatformFilter("all")}
            className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
              platformFilter === "all"
                ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-200"
                : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Todas en CO ({items.length})
          </button>

          {COLOMBIA_STREAMING_PLATFORMS.map((platform) => {
            const count = items.filter((i) =>
              i.coProviders.some((p) => p.providerId === platform.id)
            ).length;
            if (count === 0) return null;

            const active = platformFilter === platform.id;
            const logoUrl = getTmdbImageUrl(platform.logoPath, "w92");

            return (
              <button
                key={platform.id}
                type="button"
                onClick={() =>
                  setPlatformFilter((prev) =>
                    prev === platform.id ? "all" : platform.id
                  )
                }
                className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition ${
                  active
                    ? platform.activeRingClass
                    : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {logoUrl && (
                  <Image
                    src={logoUrl}
                    alt={platform.shortName}
                    width={14}
                    height={14}
                    className="rounded-[3px]"
                  />
                )}
                {platform.shortName} ({count})
              </button>
            );
          })}
        </div>
      )}

      {/* Contenido */}
      <div className="mt-4">
        {loading ? (
          <div className="flex items-center justify-center gap-2.5 py-10 text-xs text-zinc-400">
            <Loader2 className="h-5 w-5 animate-spin text-emerald-400" />
            Cruzando tu Watchlist con los catálogos de Colombia...
          </div>
        ) : totalWatchlistCount === 0 ? (
          <div className="flex flex-col items-start justify-between gap-3 rounded-2xl border border-dashed border-zinc-800 bg-zinc-950/60 p-5 sm:flex-row sm:items-center">
            <div className="space-y-1">
              <p className="text-sm font-medium text-zinc-200">
                Tu Watchlist aún está vacía
              </p>
              <p className="text-xs text-zinc-400">
                Importa el `.zip` de tu cuenta de Letterboxd (incluye{" "}
                `watchlist.csv`) o guarda películas y series con el botón{" "}
                <span className="text-amber-300">Watchlist</span> para detectar
                al instante cuáles están en Netflix, Prime, Max, Disney+ o Universal+ CO.
              </p>
            </div>
            <Link
              href="/library"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-amber-400 px-3.5 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-amber-300"
            >
              <FileArchive className="h-3.5 w-3.5" />
              Importar Letterboxd
            </Link>
          </div>
        ) : visibleItems.length === 0 ? (
          <div className="rounded-2xl border border-zinc-800/80 bg-zinc-950/60 p-6 text-center">
            <p className="text-sm font-medium text-zinc-200">
              Ninguno de los {totalWatchlistCount} títulos de tu Watchlist
              figura hoy en{" "}
              {platformFilter === "all"
                ? "tus 4 suscripciones principales de Colombia"
                : "esa plataforma específica"}
              .
            </p>
            <p className="mt-1 text-xs text-zinc-500">
              Puedes pulsar «Actualizar CO» para re-consultar proveedores o
              agregar nuevas series y películas al explorar.
            </p>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
              {visibleItems.map((item) => (
                <MediaCard
                  key={`${item.mediaType}-${item.tmdbId}`}
                  item={item}
                  onSelect={setSelectedModalItem}
                  onLibrarySaved={handleLocalUpdate}
                />
              ))}
            </div>

            {maxItems && filteredItems.length > maxItems && (
              <div className="mt-4 flex justify-center">
                <button
                  type="button"
                  onClick={() => setExpanded((v) => !v)}
                  className="rounded-xl border border-zinc-800 bg-zinc-950 px-4 py-2 text-xs font-medium text-zinc-300 transition hover:border-zinc-700 hover:text-zinc-100"
                >
                  {expanded
                    ? "Mostrar menos"
                    : `Ver las ${filteredItems.length} disponibles de tu Watchlist`}
                </button>
              </div>
            )}
          </>
        )}
      </div>

      <MediaDetailModal
        selected={selectedModalItem}
        onClose={() => setSelectedModalItem(null)}
        onLibrarySaved={handleLocalUpdate}
      />
    </section>
  );
}
