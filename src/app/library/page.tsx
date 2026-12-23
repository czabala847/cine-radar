"use client";

import {
  Bookmark,
  Check,
  EyeOff,
  FileArchive,
  Film,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Tv,
  X,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { CatalogItemWithUserState } from "@/app/api/catalog/route";
import { LetterboxdImportModal } from "@/components/letterboxd/LetterboxdImportModal";
import { LetterboxdRssBar } from "@/components/letterboxd/LetterboxdRssBar";
import { MediaCard } from "@/components/media/MediaCard";
import { MediaDetailModal } from "@/components/media/MediaDetailModal";
import type { LibraryStatus, MediaItem, UserLibraryEntry } from "@/db/schema";
import { DEFAULT_CO_PROVIDER_IDS } from "@/lib/providers-co";

interface LibraryRow extends UserLibraryEntry {
  mediaItem: MediaItem;
}

function toCatalogItem(row: LibraryRow): CatalogItemWithUserState {
  const m = row.mediaItem;
  return {
    tmdbId: m.tmdbId,
    mediaType: m.mediaType,
    title: m.title,
    originalTitle: m.originalTitle,
    releaseYear: m.releaseYear,
    overview: m.overview,
    posterPath: m.posterPath,
    backdropPath: m.backdropPath,
    originalLanguage: m.originalLanguage,
    originCountries: m.originCountries ?? [],
    genreIds: (m.genres ?? []).map((g) => g.id),
    tmdbVoteAverage: m.tmdbVoteAverage,
    tmdbVoteCount: m.tmdbVoteCount,
    coProviders: m.coProviders ?? [],
    runtimeMinutes: m.runtimeMinutes,
    numberOfSeasons: m.numberOfSeasons,
    directorsOrCreators: m.directorsOrCreators ?? [],
    libraryEntry: {
      status: row.status,
      userRating: row.userRating,
      rewatchable: row.rewatchable,
      personalNotes: row.personalNotes,
    },
  };
}

export default function LibraryPage() {
  const [statusTab, setStatusTab] = useState<LibraryStatus>("watched");
  const [typeFilter, setTypeFilter] = useState<"all" | "movie" | "tv">("all");
  const [onlyAvailableCo, setOnlyAvailableCo] = useState(false);
  const [sortBy, setSortBy] = useState<"recent" | "rating" | "year">("recent");
  const [localQuery, setLocalQuery] = useState("");

  const [rows, setRows] = useState<LibraryRow[]>([]);
  const [counts, setCounts] = useState({
    total: 0,
    watched: 0,
    watchlist: 0,
    dismissed: 0,
  });
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<CatalogItemWithUserState | null>(
    null
  );
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [detectedUsernameHint, setDetectedUsernameHint] = useState<
    string | null
  >(null);

  const reloadLibrary = useCallback(async () => {
    try {
      const res = await fetch("/api/library");
      const data = await res.json();
      if (res.ok) {
        setRows(data.items ?? []);
        if (data.counts) setCounts(data.counts);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/library")
      .then((res) => res.json().then((data) => ({ ok: res.ok, data })))
      .then(({ ok, data }) => {
        if (!active) return;
        if (ok) {
          setRows(data.items ?? []);
          if (data.counts) setCounts(data.counts);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const cleanSearch = localQuery.trim().toLowerCase();

  const watchlistCoCount = rows.filter(
    (r) =>
      r.status === "watchlist" &&
      (r.mediaItem.coProviders ?? []).some((p) =>
        DEFAULT_CO_PROVIDER_IDS.includes(p.providerId)
      )
  ).length;

  const filtered = rows
    .filter((r) => r.status === statusTab)
    .filter((r) =>
      typeFilter === "all" ? true : r.mediaItem.mediaType === typeFilter
    )
    .filter((r) => {
      if (!onlyAvailableCo) return true;
      return (r.mediaItem.coProviders ?? []).some((p) =>
        DEFAULT_CO_PROVIDER_IDS.includes(p.providerId)
      );
    })
    .filter((r) => {
      if (!cleanSearch) return true;
      return (
        r.mediaItem.title.toLowerCase().includes(cleanSearch) ||
        (r.mediaItem.originalTitle?.toLowerCase().includes(cleanSearch) ??
          false)
      );
    })
    .sort((a, b) => {
      if (sortBy === "rating") {
        return (b.userRating ?? -1) - (a.userRating ?? -1);
      }
      if (sortBy === "year") {
        return (b.mediaItem.releaseYear ?? 0) - (a.mediaItem.releaseYear ?? 0);
      }
      const dateA = new Date(a.watchedDate ?? a.updatedAt).getTime();
      const dateB = new Date(b.watchedDate ?? b.updatedAt).getTime();
      return dateB - dateA;
    })
    .map(toCatalogItem);

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-zinc-50 sm:text-3xl">
            Mi Biblioteca Personal
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Historial unificado de Letterboxd + series y películas ({counts.total}{" "}
            en total).
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setImportModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-xs font-semibold text-zinc-100 transition hover:border-amber-400/50 hover:text-amber-300"
          >
            <FileArchive className="h-4 w-4 text-amber-300" />
            Importar Letterboxd
          </button>

          <Link
            href="/explore"
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-3.5 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-amber-300"
          >
            <Plus className="h-4 w-4" />
            Buscar serie o película
          </Link>
        </div>
      </div>

      {/* Puente con Letterboxd: Sincronización RSS 1-clic + Importador ZIP */}
      <LetterboxdRssBar
        onOpenZipModal={() => setImportModalOpen(true)}
        onSynced={() => reloadLibrary()}
        externalUsernameHint={detectedUsernameHint}
      />

      {/* Destacado rápido si hay Watchlist disponible hoy en Colombia */}
      {watchlistCoCount > 0 && (
        <div className="flex flex-col justify-between gap-3 rounded-2xl border border-emerald-500/25 bg-emerald-500/10 p-4 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2.5 text-xs text-emerald-200">
            <Sparkles className="h-4 w-4 shrink-0 text-emerald-300" />
            <span>
              Tienes <strong>{watchlistCoCount}</strong> título(s) de tu{" "}
              <strong>Watchlist</strong> disponibles hoy mismo en Netflix, Prime
              Video, Max, Disney+ o Universal+ Colombia.
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setStatusTab("watchlist");
              setOnlyAvailableCo(true);
            }}
            className="shrink-0 rounded-xl bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400"
          >
            Ver Watchlist disponible en CO
          </button>
        </div>
      )}

      {/* Pestañas de estado + Tipo + Disponibilidad CO + Buscador interno */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-xl border border-zinc-800 bg-zinc-900/80 p-1">
            {[
              {
                id: "watched" as const,
                label: `Vistas (${counts.watched})`,
                icon: Check,
              },
              {
                id: "watchlist" as const,
                label: `Watchlist (${counts.watchlist})`,
                icon: Bookmark,
              },
              {
                id: "dismissed" as const,
                label: `Descartadas (${counts.dismissed})`,
                icon: EyeOff,
              },
            ].map((tab) => {
              const Icon = tab.icon;
              const active = statusTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                    active
                      ? "bg-amber-400 text-zinc-950"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl border border-zinc-800 bg-zinc-900/80 p-1">
              {[
                { id: "all" as const, label: "Todo" },
                { id: "movie" as const, label: "Películas", icon: Film },
                { id: "tv" as const, label: "Series", icon: Tv },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTypeFilter(t.id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                    typeFilter === t.id
                      ? "bg-zinc-800 text-zinc-100"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setOnlyAvailableCo((v) => !v)}
              className={`rounded-xl border px-3 py-2 text-xs font-medium transition ${
                onlyAvailableCo
                  ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                  : "border-zinc-800 bg-zinc-900/80 text-zinc-400 hover:text-zinc-200"
              }`}
            >
              {onlyAvailableCo ? "✓ Hoy en mis 4 apps CO" : "Filtrar hoy en CO"}
            </button>
          </div>
        </div>

        {/* Buscador rápido en tu biblioteca + Orden */}
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              value={localQuery}
              onChange={(e) => setLocalQuery(e.target.value)}
              placeholder="Filtrar por título en tu biblioteca..."
              className="w-full rounded-xl border border-zinc-800 bg-zinc-900/60 py-2 pl-9 pr-8 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-amber-400/60 focus:outline-none"
            />
            {localQuery && (
              <button
                type="button"
                onClick={() => setLocalQuery("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <select
            value={sortBy}
            onChange={(e) =>
              setSortBy(e.target.value as "recent" | "rating" | "year")
            }
            className="rounded-xl border border-zinc-800 bg-zinc-900/80 px-3 py-2 text-xs text-zinc-300 focus:border-amber-400/60 focus:outline-none"
          >
            <option value="recent">Orden: Más recientes</option>
            <option value="rating">Orden: Tu calificación ★</option>
            <option value="year">Orden: Año de estreno</option>
          </select>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-16 text-zinc-400">
          <Loader2 className="h-6 w-6 animate-spin text-amber-400" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-zinc-800/80 bg-zinc-900/40 p-10 text-center">
          <p className="text-sm font-medium text-zinc-200">
            {counts.total === 0
              ? "Tu biblioteca aún está vacía."
              : "No hay títulos que coincidan con estos filtros."}
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            {counts.total === 0
              ? "Importa tu archivo .zip de Letterboxd arriba o busca cualquier serie/película para empezar."
              : "Prueba desactivando el filtro de plataformas CO o cambiando de pestaña."}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
          {filtered.map((item) => (
            <MediaCard
              key={`${item.mediaType}-${item.tmdbId}`}
              item={item}
              onSelect={setSelected}
              onLibrarySaved={() => {
                reloadLibrary();
              }}
            />
          ))}
        </div>
      )}

      <MediaDetailModal
        selected={selected}
        onClose={() => setSelected(null)}
        onLibrarySaved={() => {
          reloadLibrary();
        }}
      />

      <LetterboxdImportModal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        onImportCompleted={(username) => {
          if (username) setDetectedUsernameHint(username);
          reloadLibrary();
        }}
      />
    </main>
  );
}
