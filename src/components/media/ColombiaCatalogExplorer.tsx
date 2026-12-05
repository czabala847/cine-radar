"use client";

import {
  ChevronDown,
  Clock,
  Dna,
  Eye,
  EyeOff,
  Film,
  Loader2,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Tv,
  X,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type {
  CatalogItemWithUserState,
  CatalogSortOption,
  QuickGenreFilterSlug,
} from "@/app/api/catalog/route";
import { MediaCard } from "@/components/media/MediaCard";
import { MediaDetailModal } from "@/components/media/MediaDetailModal";
import type { MediaItem } from "@/db/schema";
import {
  COLOMBIA_STREAMING_PLATFORMS,
  DEFAULT_CO_PROVIDER_IDS,
  getTmdbImageUrl,
} from "@/lib/providers-co";

const QUICK_GENRE_PILLS: Array<{
  id: QuickGenreFilterSlug;
  label: string;
}> = [
  { id: "all", label: "Todos los géneros" },
  { id: "thriller", label: "Suspenso y Misterio" },
  { id: "scifi", label: "Ciencia ficción" },
  { id: "drama", label: "Drama" },
  { id: "crime", label: "Crimen" },
  { id: "comedy", label: "Comedia" },
  { id: "action", label: "Acción y Aventura" },
  { id: "animation", label: "Animación" },
  { id: "horror", label: "Terror" },
  { id: "documentary", label: "Documental" },
  { id: "romance", label: "Romance" },
];

interface ColombiaCatalogExplorerProps {
  initialTitle?: string;
  initialSubtitle?: string;
  autoFocusSearch?: boolean;
  autoFocusSearchDesktop?: boolean;
  defaultSortBy?: CatalogSortOption;
  onLibraryChanged?: () => void;
}

export function ColombiaCatalogExplorer({
  initialTitle = "Catálogo Streaming Colombia + Buscador",
  initialSubtitle = "Explora lo disponible hoy en tus suscripciones de Colombia ordenado por afinidad contigo o busca cualquier película o serie.",
  autoFocusSearch = false,
  autoFocusSearchDesktop = false,
  defaultSortBy = "affinity.desc",
  onLibraryChanged,
}: ColombiaCatalogExplorerProps) {
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [mediaFilter, setMediaFilter] = useState<"all" | "movie" | "tv">("all");
  const [genreSlug, setGenreSlug] = useState<QuickGenreFilterSlug>("all");
  const [underTwoHours, setUnderTwoHours] = useState(false);
  const [selectedProviders, setSelectedProviders] = useState<number[]>(
    DEFAULT_CO_PROVIDER_IDS
  );
  const [sortBy, setSortBy] = useState<CatalogSortOption>(defaultSortBy);
  const [hideWatched, setHideWatched] = useState(true);
  const [hasTasteWeights, setHasTasteWeights] = useState<boolean | null>(null);

  const [items, setItems] = useState<CatalogItemWithUserState[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [resolvedKey, setResolvedKey] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const [selectedModalItem, setSelectedModalItem] =
    useState<CatalogItemWithUserState | null>(null);

  // Autofocus solo en escritorio si se solicita, evitando abrir teclado virtual en celular al entrar
  useEffect(() => {
    if (autoFocusSearch) {
      searchInputRef.current?.focus();
      return;
    }
    if (
      autoFocusSearchDesktop &&
      typeof window !== "undefined" &&
      window.matchMedia("(min-width: 768px)").matches
    ) {
      searchInputRef.current?.focus();
    }
  }, [autoFocusSearch, autoFocusSearchDesktop]);

  // Sincroniza plataformas activas configuradas en el perfil de usuario
  useEffect(() => {
    let active = true;
    fetch("/api/taste")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data?.profile?.activeProviders?.length) return;
        setSelectedProviders(data.profile.activeProviders);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Debounce del buscador unificado
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(query.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [query]);

  const requestKey =
    debouncedQuery.length > 0
      ? `search:${mediaFilter}:${debouncedQuery}`
      : `discover:${mediaFilter}:${genreSlug}:${underTwoHours ? "120" : "any"}:${selectedProviders.join(",")}:${sortBy}:${hideWatched}`;

  const loading = resolvedKey !== requestKey;

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams();

    if (debouncedQuery.length > 0) {
      params.set("mode", "search");
      params.set("q", debouncedQuery);
      params.set("type", mediaFilter);
      params.set("page", "1");
    } else {
      params.set("mode", "discover");
      params.set("type", mediaFilter);
      params.set("providers", selectedProviders.join(","));
      params.set("sort", sortBy);
      params.set("hideWatched", String(hideWatched));
      params.set("page", "1");
      if (genreSlug !== "all") {
        params.set("genre", genreSlug);
      }
      if (underTwoHours) {
        params.set("maxRuntime", "120");
      }
    }

    fetch(`/api/catalog?${params.toString()}`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "No se pudo cargar el catálogo");
        }
        if (active) {
          setError(null);
          setItems(data.results ?? []);
          setPage(1);
          setHasMore(Boolean(data.hasMore));
          if (typeof data.hasTasteWeights === "boolean") {
            setHasTasteWeights(data.hasTasteWeights);
          }
          setResolvedKey(requestKey);
        }
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof Error ? err.message : "Error cargando el catálogo"
          );
          setResolvedKey(requestKey);
        }
      });

    return () => {
      active = false;
    };
  }, [
    debouncedQuery,
    mediaFilter,
    genreSlug,
    underTwoHours,
    selectedProviders,
    sortBy,
    hideWatched,
    requestKey,
  ]);

  async function handleLoadMore() {
    if (loadingMore || loading) return;
    const nextPage = page + 1;
    setLoadingMore(true);

    try {
      const params = new URLSearchParams();
      if (debouncedQuery.length > 0) {
        params.set("mode", "search");
        params.set("q", debouncedQuery);
        params.set("type", mediaFilter);
        params.set("page", String(nextPage));
      } else {
        params.set("mode", "discover");
        params.set("type", mediaFilter);
        params.set("providers", selectedProviders.join(","));
        params.set("sort", sortBy);
        params.set("hideWatched", String(hideWatched));
        params.set("page", String(nextPage));
        if (genreSlug !== "all") {
          params.set("genre", genreSlug);
        }
        if (underTwoHours) {
          params.set("maxRuntime", "120");
        }
      }

      const res = await fetch(`/api/catalog?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) return;

      const incoming: CatalogItemWithUserState[] = data.results ?? [];
      setItems((prev) => {
        const existingKeys = new Set(
          prev.map((i) => `${i.mediaType}:${i.tmdbId}`)
        );
        const deduped = incoming.filter(
          (i) => !existingKeys.has(`${i.mediaType}:${i.tmdbId}`)
        );
        return [...prev, ...deduped];
      });
      setPage(nextPage);
      setHasMore(Boolean(data.hasMore) && incoming.length > 0);
    } finally {
      setLoadingMore(false);
    }
  }

  function toggleProvider(id: number) {
    setSelectedProviders((prev) => {
      if (prev.includes(id)) {
        return prev.length > 1 ? prev.filter((p) => p !== id) : prev;
      }
      return [...prev, id];
    });
  }

  function resetAllFilters() {
    setQuery("");
    setDebouncedQuery("");
    setMediaFilter("all");
    setGenreSlug("all");
    setUnderTwoHours(false);
    setSelectedProviders(DEFAULT_CO_PROVIDER_IDS);
    setSortBy(defaultSortBy);
    setHideWatched(true);
  }

  function handleLocalLibraryUpdate(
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
        .filter((item) => {
          if (debouncedQuery.length === 0 && hideWatched && updated) {
            if (
              item.tmdbId === tmdbId &&
              item.mediaType === mediaType &&
              (updated.status === "watched" || updated.status === "dismissed")
            ) {
              return false;
            }
          }
          return true;
        })
    );

    onLibraryChanged?.();
  }

  const isSearching = debouncedQuery.length > 0;
  const hasActiveQuickFilters =
    genreSlug !== "all" ||
    underTwoHours ||
    mediaFilter !== "all" ||
    selectedProviders.length < DEFAULT_CO_PROVIDER_IDS.length;

  return (
    <section className="space-y-5">
      {/* Encabezado */}
      <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-zinc-50 sm:text-2xl">
            {initialTitle}
          </h2>
          <p className="mt-1 text-sm text-zinc-400">{initialSubtitle}</p>
        </div>

        {!isSearching &&
          sortBy === "affinity.desc" &&
          hasTasteWeights === false && (
            <Link
              href="/library"
              className="inline-flex items-center gap-1.5 self-start rounded-xl border border-amber-400/30 bg-amber-400/10 px-3 py-1.5 text-xs font-medium text-amber-200 transition hover:border-amber-400/60"
            >
              <Dna className="h-3.5 w-3.5" />
              Importa Letterboxd o califica títulos para activar % match
            </Link>
          )}
      </div>

      {/* Buscador Unificado + Barra de Filtros Rápidos */}
      <div className="rounded-2xl border border-zinc-800/90 bg-zinc-900/55 p-3.5 shadow-xl sm:p-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
          <input
            ref={searchInputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Busca cualquier película o serie (ej. Severance, The Bear, Dune, Succession, Dark...)"
            className="w-full rounded-xl border border-zinc-800 bg-zinc-950 py-3 pl-10 pr-10 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-amber-400/70 focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Limpiar búsqueda"
              className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Fila 1: Formato + Plataformas CO + Orden + Ocultar vistas */}
        <div className="mt-3.5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          {/* Selector Todo / Películas / Series */}
          <div className="inline-flex self-start rounded-xl border border-zinc-800 bg-zinc-950 p-1">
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
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                    active
                      ? "bg-amber-400 text-zinc-950 shadow-sm"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Plataformas CO y Orden (cuando no se está buscando por texto) */}
          {!isSearching && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="grid w-full grid-cols-2 gap-1.5 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
                {COLOMBIA_STREAMING_PLATFORMS.map((platform) => {
                  const active = selectedProviders.includes(platform.id);
                  const logoUrl = getTmdbImageUrl(platform.logoPath, "w92");
                  return (
                    <button
                      key={platform.id}
                      type="button"
                      onClick={() => toggleProvider(platform.id)}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition active:scale-95 ${
                        active
                          ? platform.activeRingClass
                          : "border-zinc-800 bg-zinc-950 text-zinc-500 opacity-60 hover:opacity-100"
                      }`}
                    >
                      {logoUrl && (
                        <Image
                          src={logoUrl}
                          alt={platform.shortName}
                          width={15}
                          height={15}
                          className="rounded-[4px]"
                        />
                      )}
                      {platform.shortName}
                    </button>
                  );
                })}
              </div>

              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as CatalogSortOption)}
                aria-label="Ordenar catálogo"
                className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs font-medium text-zinc-200 focus:border-amber-400/60 focus:outline-none"
              >
                <option value="affinity.desc">% de afinidad contigo</option>
                <option value="popularity.desc">Populares hoy en CO</option>
                <option value="vote_average.desc">Mejor valoradas en CO</option>
                <option value="primary_release_date.desc">Más recientes</option>
              </select>

              <button
                type="button"
                onClick={() => setHideWatched((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                  hideWatched
                    ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-300"
                    : "border-zinc-800 bg-zinc-950 text-zinc-400"
                }`}
              >
                {hideWatched ? (
                  <EyeOff className="h-3.5 w-3.5" />
                ) : (
                  <Eye className="h-3.5 w-3.5" />
                )}
                {hideWatched ? "Ocultando vistas" : "Mostrando todo"}
              </button>
            </div>
          )}
        </div>

        {/* Fila 2: Tira deslizable de Filtros Rápidos (Géneros + Duración < 2h) */}
        {!isSearching && (
          <div className="mt-3 flex items-center gap-2 border-t border-zinc-800/75 pt-3">
            <div className="no-scrollbar flex flex-1 items-center gap-1.5 overflow-x-auto py-0.5">
              <button
                type="button"
                onClick={() => setUnderTwoHours((v) => !v)}
                className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-3 py-1 text-xs font-medium transition active:scale-95 ${
                  underTwoHours
                    ? "border-amber-400/70 bg-amber-400/15 text-amber-200"
                    : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                }`}
              >
                <Clock className="h-3 w-3" />
                &lt; 2 horas
              </button>

              <span className="h-4 w-px shrink-0 bg-zinc-800" />

              {QUICK_GENRE_PILLS.map((pill) => {
                const active = genreSlug === pill.id;
                return (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() =>
                      setGenreSlug((prev) =>
                        prev === pill.id && pill.id !== "all" ? "all" : pill.id
                      )
                    }
                    className={`shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition active:scale-95 ${
                      active
                        ? "border-amber-400/70 bg-amber-400 text-zinc-950 font-semibold shadow-sm"
                        : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                    }`}
                  >
                    {pill.label}
                  </button>
                );
              })}
            </div>

            {hasActiveQuickFilters && (
              <button
                type="button"
                onClick={resetAllFilters}
                title="Restablecer filtros"
                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-zinc-300 hover:border-amber-400/40 hover:text-amber-200"
              >
                <RotateCcw className="h-3 w-3" />
                <span className="hidden sm:inline">Limpiar</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Estado de Resultados */}
      {error && (
        <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex flex-col items-center justify-center gap-3 py-16 text-zinc-400">
          <Loader2 className="h-6 w-6 animate-spin text-amber-400" />
          <p className="text-center text-sm">
            {isSearching
              ? `Buscando "${debouncedQuery}" en TMDB y verificando disponibilidad en Colombia...`
              : sortBy === "affinity.desc"
                ? "Cruzando el catálogo activo en Colombia con tu ADN de gustos..."
                : "Consultando catálogo activo en Colombia..."}
          </p>
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-zinc-800/80 bg-zinc-900/40 p-10 text-center">
          <p className="text-sm font-medium text-zinc-200">
            No encontramos resultados con esos filtros.
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            Prueba activando más plataformas, quitando el filtro de género o
            mostrando vistas.
          </p>
          {hasActiveQuickFilters && (
            <button
              type="button"
              onClick={resetAllFilters}
              className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-amber-300"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Restablecer filtros
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
            <span>
              {isSearching
                ? `Resultados para "${debouncedQuery}" (${items.length}) — toca una tarjeta para ver tráiler, reparto o calificar`
                : sortBy === "affinity.desc"
                  ? `Ordenadas por mayor afinidad contigo en suscripción Colombia (${items.length})`
                  : `Disponibles hoy en suscripción Colombia (${items.length})`}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-3.5 md:grid-cols-4 lg:grid-cols-5">
            {items.map((item) => (
              <MediaCard
                key={`${item.mediaType}-${item.tmdbId}`}
                item={item}
                onSelect={setSelectedModalItem}
                onLibrarySaved={handleLocalLibraryUpdate}
              />
            ))}
          </div>

          {!isSearching && hasMore && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                disabled={loadingMore}
                onClick={handleLoadMore}
                className="inline-flex items-center gap-2 rounded-2xl border border-zinc-800 bg-zinc-900/80 px-5 py-2.5 text-xs font-semibold text-zinc-200 transition hover:border-amber-400/50 hover:text-amber-200 disabled:opacity-50"
              >
                {loadingMore ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-400" />
                    Cargando más títulos de Colombia...
                  </>
                ) : (
                  <>
                    <ChevronDown className="h-4 w-4 text-amber-300" />
                    Cargar más del catálogo Colombia
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      )}

      <MediaDetailModal
        selected={selectedModalItem}
        onClose={() => setSelectedModalItem(null)}
        onLibrarySaved={handleLocalLibraryUpdate}
      />
    </section>
  );
}
