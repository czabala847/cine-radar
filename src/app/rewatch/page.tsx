"use client";

import {
  Film,
  Loader2,
  RefreshCw,
  Repeat,
  SlidersHorizontal,
  Star,
  Tv,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { CatalogItemWithUserState } from "@/app/api/catalog/route";
import { MediaCard } from "@/components/media/MediaCard";
import { MediaDetailModal } from "@/components/media/MediaDetailModal";
import type { MediaItem, UserLibraryEntry } from "@/db/schema";
import {
  COLOMBIA_STREAMING_PLATFORMS,
  DEFAULT_CO_PROVIDER_IDS,
  getTmdbImageUrl,
} from "@/lib/providers-co";

interface LibraryRow extends UserLibraryEntry {
  mediaItem: MediaItem;
}

export default function RewatchPage() {
  const [rows, setRows] = useState<LibraryRow[]>([]);
  // Por defecto filtramos por las disponibles HOY en tus plataformas de Colombia
  const [onlyAvailableCo, setOnlyAvailableCo] = useState(true);
  const [platformFilter, setPlatformFilter] = useState<number | "all">("all");
  const [mediaFilter, setMediaFilter] = useState<"all" | "movie" | "tv">("all");
  const [includeFourStars, setIncludeFourStars] = useState(false);

  const [loading, setLoading] = useState(true);
  const [refreshingCo, setRefreshingCo] = useState(false);
  const [selected, setSelected] = useState<CatalogItemWithUserState | null>(
    null
  );

  const reloadRewatchCandidates = useCallback(async (forceRefreshCo = false) => {
    if (forceRefreshCo) {
      setRefreshingCo(true);
    }
    try {
      const qs = forceRefreshCo
        ? "/api/library?status=watched&refreshCo=true"
        : "/api/library?status=watched";
      const res = await fetch(qs);
      const data = await res.json();
      if (res.ok) {
        setRows(data.items ?? []);
      }
    } finally {
      setLoading(false);
      setRefreshingCo(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/library?status=watched")
      .then((res) => res.json().then((data) => ({ ok: res.ok, data })))
      .then(({ ok, data }) => {
        if (active && ok) {
          setRows(data.items ?? []);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const minRatingThreshold = includeFourStars ? 4.0 : 4.5;

  // Base de títulos dignos de repetir (marcados explícitamente como Rewatchable o calificados con 4.5★–5.0★)
  const baseRewatchRows = rows.filter((r) => {
    if (!r.mediaItem) return false;
    if (mediaFilter !== "all" && r.mediaItem.mediaType !== mediaFilter) {
      return false;
    }
    return (
      r.rewatchable ||
      (r.userRating !== null && r.userRating >= minRatingThreshold)
    );
  });

  const availableInCoRows = baseRewatchRows.filter((r) =>
    (r.mediaItem.coProviders ?? []).some((p) =>
      DEFAULT_CO_PROVIDER_IDS.includes(p.providerId)
    )
  );

  const activeRows = (onlyAvailableCo ? availableInCoRows : baseRewatchRows)
    .filter((r) => {
      if (!onlyAvailableCo || platformFilter === "all") return true;
      return (r.mediaItem.coProviders ?? []).some(
        (p) => p.providerId === platformFilter
      );
    })
    .sort((a, b) => {
      // 1. Marcadas explícitamente "Para volver a ver" van primero
      if (a.rewatchable !== b.rewatchable) return a.rewatchable ? -1 : 1;
      // 2. Mayor calificación personal (5.0★ -> 4.5★)
      if ((b.userRating ?? 0) !== (a.userRating ?? 0)) {
        return (b.userRating ?? 0) - (a.userRating ?? 0);
      }
      // 3. Si estamos viendo todas, priorizar las que sí están hoy en CO
      const aInCo = (a.mediaItem.coProviders ?? []).some((p) =>
        DEFAULT_CO_PROVIDER_IDS.includes(p.providerId)
      );
      const bInCo = (b.mediaItem.coProviders ?? []).some((p) =>
        DEFAULT_CO_PROVIDER_IDS.includes(p.providerId)
      );
      if (aInCo !== bInCo) return aInCo ? -1 : 1;
      return (
        (b.mediaItem.tmdbVoteAverage ?? 0) - (a.mediaItem.tmdbVoteAverage ?? 0)
      );
    });

  const rewatchItems: CatalogItemWithUserState[] = activeRows.map((row) => ({
    tmdbId: row.mediaItem.tmdbId,
    mediaType: row.mediaItem.mediaType,
    title: row.mediaItem.title,
    originalTitle: row.mediaItem.originalTitle,
    releaseYear: row.mediaItem.releaseYear,
    overview: row.mediaItem.overview,
    posterPath: row.mediaItem.posterPath,
    backdropPath: row.mediaItem.backdropPath,
    originalLanguage: row.mediaItem.originalLanguage,
    originCountries: row.mediaItem.originCountries ?? [],
    genreIds: (row.mediaItem.genres ?? []).map((g) => g.id),
    tmdbVoteAverage: row.mediaItem.tmdbVoteAverage,
    tmdbVoteCount: row.mediaItem.tmdbVoteCount,
    coProviders: row.mediaItem.coProviders ?? [],
    runtimeMinutes: row.mediaItem.runtimeMinutes,
    numberOfSeasons: row.mediaItem.numberOfSeasons,
    directorsOrCreators: row.mediaItem.directorsOrCreators ?? [],
    libraryEntry: {
      status: row.status,
      userRating: row.userRating,
      rewatchable: row.rewatchable,
      personalNotes: row.personalNotes,
    },
  }));

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      {/* Encabezado */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-violet-500/30 bg-violet-500/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-violet-200">
            <Repeat className="h-3.5 w-3.5" />
            Clásicos Personales · Streaming Colombia
          </div>
          <h1 className="mt-2.5 text-2xl font-bold tracking-tight text-zinc-50 sm:text-3xl">
            Para Volver a Ver (Disponibles hoy en CO)
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-zinc-400">
            Separadas por completo de las recomendaciones nuevas: aquí viven las
            películas y series que{" "}
            <span className="font-medium text-zinc-200">ya viste</span>{" "}
            (priorizando tus{" "}
            <span className="text-amber-300">4.5★ – 5.0★</span> y las marcadas{" "}
            <span className="text-violet-300">Para repetir</span>) disponibles
            hoy en Netflix, Prime Video, Max, Disney+ o Universal+ Colombia.
          </p>
        </div>

        <button
          type="button"
          disabled={refreshingCo || loading}
          onClick={() => reloadRewatchCandidates(true)}
          className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-200 transition hover:border-violet-400/50 hover:text-violet-200 disabled:opacity-50"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${refreshingCo ? "animate-spin" : ""}`}
          />
          {refreshingCo ? "Verificando CO..." : "Actualizar disponibilidad CO"}
        </button>
      </div>

      {/* Panel de Filtros */}
      <div className="space-y-3 rounded-2xl border border-zinc-800/90 bg-zinc-900/55 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Switch principal: Disponibles hoy en CO vs Todas */}
          <div className="inline-flex rounded-xl border border-zinc-800 bg-zinc-950 p-1">
            <button
              type="button"
              onClick={() => setOnlyAvailableCo(true)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                onlyAvailableCo
                  ? "bg-emerald-500 text-zinc-950 shadow"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              Disponibles hoy en CO ({availableInCoRows.length})
            </button>
            <button
              type="button"
              onClick={() => setOnlyAvailableCo(false)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                !onlyAvailableCo
                  ? "bg-violet-500 text-white shadow"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              Todas mis favoritas ({baseRewatchRows.length})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Formato */}
            <div className="inline-flex rounded-xl border border-zinc-800 bg-zinc-950 p-1">
              {[
                { id: "all", label: "Ambos", icon: SlidersHorizontal },
                { id: "movie", label: "Películas", icon: Film },
                { id: "tv", label: "Series", icon: Tv },
              ].map((tab) => {
                const Icon = tab.icon;
                const active = mediaFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() =>
                      setMediaFilter(tab.id as "all" | "movie" | "tv")
                    }
                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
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

            {/* Incluir también 4.0★ */}
            <button
              type="button"
              onClick={() => setIncludeFourStars((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                includeFourStars
                  ? "border-amber-400/50 bg-amber-400/15 text-amber-200"
                  : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <Star className="h-3.5 w-3.5" />
              {includeFourStars ? "Incluyendo ≥ 4.0★" : "Solo ≥ 4.5★ y Repetir"}
            </button>
          </div>
        </div>

        {/* Filtro por plataforma específica en CO */}
        {onlyAvailableCo && availableInCoRows.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-zinc-800/80 pt-3">
            <button
              type="button"
              onClick={() => setPlatformFilter("all")}
              className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                platformFilter === "all"
                  ? "border-emerald-500/45 bg-emerald-500/15 text-emerald-200"
                  : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200"
              }`}
            >
              Todas las plataformas ({availableInCoRows.length})
            </button>

            {COLOMBIA_STREAMING_PLATFORMS.map((platform) => {
              const count = availableInCoRows.filter((r) =>
                (r.mediaItem.coProviders ?? []).some(
                  (p) => p.providerId === platform.id
                )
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
      </div>

      {/* Grilla de resultados */}
      {loading ? (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-amber-400" />
        </div>
      ) : rewatchItems.length === 0 ? (
        <div className="rounded-2xl border border-zinc-800/80 bg-zinc-900/40 p-10 text-center">
          {onlyAvailableCo && baseRewatchRows.length > 0 ? (
            <>
              <p className="text-sm font-medium text-zinc-200">
                Tienes {baseRewatchRows.length} favoritas / marcadas para
                repetir, pero ninguna figura hoy en{" "}
                {platformFilter === "all"
                  ? "tus 4 suscripciones principales de Colombia"
                  : "esa plataforma seleccionada"}
                .
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => setOnlyAvailableCo(false)}
                  className="rounded-xl bg-violet-500 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-400"
                >
                  Ver las {baseRewatchRows.length} de todos modos
                </button>
                <button
                  type="button"
                  onClick={() => reloadRewatchCandidates(true)}
                  className="rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-2 text-xs font-semibold text-zinc-200 hover:border-zinc-600"
                >
                  Re-verificar disponibilidad CO
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="text-sm font-medium text-zinc-200">
                Todavía no hay títulos marcados para volver a ver.
              </p>
              <p className="mt-1 text-xs text-zinc-500">
                Califica cualquier película o serie con 4.5★ / 5.0★, activa el
                botón «Para repetir» en cualquier tarjeta o importa tu
                Letterboxd desde Mi Biblioteca.
              </p>
              <div className="mt-4">
                <Link
                  href="/library"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-amber-300"
                >
                  Ir a Mi Biblioteca
                </Link>
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
          {rewatchItems.map((item) => (
            <MediaCard
              key={`${item.mediaType}-${item.tmdbId}`}
              item={item}
              onSelect={setSelected}
              onLibrarySaved={() => reloadRewatchCandidates(false)}
            />
          ))}
        </div>
      )}

      <MediaDetailModal
        selected={selected}
        onClose={() => setSelected(null)}
        onLibrarySaved={() => reloadRewatchCandidates(false)}
      />
    </main>
  );
}
