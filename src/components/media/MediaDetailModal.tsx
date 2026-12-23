"use client";

import {
  Bookmark,
  Check,
  Clapperboard,
  Clock,
  Dna,
  ExternalLink,
  EyeOff,
  Film,
  Globe2,
  Loader2,
  Play,
  Repeat,
  Search,
  Star,
  Trash2,
  Tv,
  User,
  X,
} from "lucide-react";
import Image from "next/image";
import { useEffect, useState } from "react";
import type { CatalogItemWithUserState } from "@/app/api/catalog/route";
import { ProviderBadge } from "@/components/media/ProviderBadge";
import { StarRatingInput } from "@/components/media/StarRatingInput";
import type { LibraryStatus, MediaItem } from "@/db/schema";
import {
  COLOMBIA_STREAMING_PLATFORMS,
  DEFAULT_CO_PROVIDER_IDS,
  getTmdbImageUrl,
} from "@/lib/providers-co";

interface MediaDetailModalProps {
  selected: CatalogItemWithUserState | null;
  onClose: () => void;
  onLibrarySaved: (
    tmdbId: number,
    mediaType: "movie" | "tv",
    updated: CatalogItemWithUserState["libraryEntry"],
    coProviders?: MediaItem["coProviders"]
  ) => void;
}

export function MediaDetailModal({
  selected,
  onClose,
  onLibrarySaved,
}: MediaDetailModalProps) {
  if (!selected) return null;

  return (
    <MediaDetailModalContent
      key={`${selected.mediaType}-${selected.tmdbId}`}
      selected={selected}
      onClose={onClose}
      onLibrarySaved={onLibrarySaved}
    />
  );
}

function MediaDetailModalContent({
  selected,
  onClose,
  onLibrarySaved,
}: {
  selected: CatalogItemWithUserState;
  onClose: () => void;
  onLibrarySaved: MediaDetailModalProps["onLibrarySaved"];
}) {
  const [loadingDetails, setLoadingDetails] = useState(true);
  const [saving, setSaving] = useState(false);
  const [detailedItem, setDetailedItem] = useState<MediaItem | null>(null);
  const [trailerKey, setTrailerKey] = useState<string | null>(null);
  const [playingTrailer, setPlayingTrailer] = useState(false);
  const [justWatchCoLink, setJustWatchCoLink] = useState<string | null>(null);
  const [expandSynopsis, setExpandSynopsis] = useState(false);

  const [affinityPercent, setAffinityPercent] = useState<number | null>(
    selected.affinityPercent ?? null
  );
  const [affinityReasons, setAffinityReasons] = useState<string[]>(
    selected.affinityReasons ?? []
  );

  const [status, setStatus] = useState<LibraryStatus | null>(
    selected.libraryEntry?.status ?? null
  );
  const [rating, setRating] = useState<number | null>(
    selected.libraryEntry?.userRating ?? null
  );
  const [rewatchable, setRewatchable] = useState(
    selected.libraryEntry?.rewatchable ?? false
  );
  const [notes, setNotes] = useState(
    selected.libraryEntry?.personalNotes ?? ""
  );

  // Cerrar con tecla Escape y bloquear scroll del body en móvil/escritorio
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        onClose();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose]);

  useEffect(() => {
    let active = true;

    fetch(
      `/api/catalog?mode=detail&tmdbId=${selected.tmdbId}&mediaType=${selected.mediaType}`
    )
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        if (data.item) {
          setDetailedItem(data.item);
        }
        if (data.trailerYoutubeKey) {
          setTrailerKey(data.trailerYoutubeKey);
        }
        if (data.justWatchCoLink) {
          setJustWatchCoLink(data.justWatchCoLink);
        }
        if (data.affinity) {
          if (typeof data.affinity.affinityPercent === "number") {
            setAffinityPercent(data.affinity.affinityPercent);
          }
          if (Array.isArray(data.affinity.matchedReasons)) {
            setAffinityReasons(data.affinity.matchedReasons);
          }
        }
        if (data.libraryEntry) {
          setStatus(data.libraryEntry.status);
          setRating(data.libraryEntry.userRating);
          setRewatchable(data.libraryEntry.rewatchable);
          setNotes(data.libraryEntry.personalNotes ?? "");
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingDetails(false);
      });

    return () => {
      active = false;
    };
  }, [selected.tmdbId, selected.mediaType]);

  const backdropUrl = getTmdbImageUrl(
    detailedItem?.backdropPath ?? selected.backdropPath ?? selected.posterPath,
    "w780"
  );
  const posterUrl = getTmdbImageUrl(
    detailedItem?.posterPath ?? selected.posterPath,
    "w342"
  );
  const coProviders = detailedItem?.coProviders ?? selected.coProviders ?? [];
  const userCoProviders = coProviders.filter((p) =>
    DEFAULT_CO_PROVIDER_IDS.includes(p.providerId)
  );
  const otherCoProviders = coProviders.filter(
    (p) => !DEFAULT_CO_PROVIDER_IDS.includes(p.providerId)
  );

  const tmdbScore =
    detailedItem?.tmdbVoteAverage ?? selected.tmdbVoteAverage ?? null;
  const tmdbVotes =
    detailedItem?.tmdbVoteCount ?? selected.tmdbVoteCount ?? null;
  const tmdbPercentBar = tmdbScore ? Math.min(100, Math.round(tmdbScore * 10)) : 0;

  const fullOverview = (detailedItem?.overview || selected.overview || "").trim();
  const isLongSynopsis = fullOverview.length > 320;
  const displayedOverview =
    isLongSynopsis && !expandSynopsis
      ? `${fullOverview.slice(0, 320).trimEnd()}…`
      : fullOverview;

  const fallbackYoutubeSearchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(
    `${selected.title} ${selected.releaseYear ?? ""} trailer subtitulado`
  )}`;

  async function saveLibraryState(
    nextStatus: LibraryStatus,
    overrides?: { rating?: number | null; rewatch?: boolean }
  ) {
    if (!selected) return;
    setSaving(true);

    const payloadRating =
      overrides?.rating !== undefined ? overrides.rating : rating;
    const payloadRewatch =
      overrides?.rewatch !== undefined ? overrides.rewatch : rewatchable;

    try {
      const res = await fetch("/api/library", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tmdbId: selected.tmdbId,
          mediaType: selected.mediaType,
          status: nextStatus,
          userRating: payloadRating,
          rewatchable: payloadRewatch,
          personalNotes: notes,
        }),
      });
      const data = await res.json();
      if (res.ok && data.entry) {
        setStatus(data.entry.status);
        setRating(data.entry.userRating);
        setRewatchable(data.entry.rewatchable);
        onLibrarySaved(
          selected.tmdbId,
          selected.mediaType,
          {
            status: data.entry.status,
            userRating: data.entry.userRating,
            rewatchable: data.entry.rewatchable,
            personalNotes: data.entry.personalNotes,
          },
          data.mediaItem?.coProviders
        );
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleRemoveFromLibrary() {
    if (!selected) return;
    setSaving(true);
    try {
      const res = await fetch(
        `/api/library?tmdbId=${selected.tmdbId}&mediaType=${selected.mediaType}`,
        { method: "DELETE" }
      );
      if (res.ok) {
        setStatus(null);
        setRating(null);
        setRewatchable(false);
        setNotes("");
        onLibrarySaved(selected.tmdbId, selected.mediaType, null);
      }
    } finally {
      setSaving(false);
    }
  }

  const originCountries =
    detailedItem?.originCountries?.length
      ? detailedItem.originCountries
      : selected.originCountries;
  const originalLanguage =
    detailedItem?.originalLanguage ?? selected.originalLanguage;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Detalles de ${selected.title}`}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/85 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative max-h-[93vh] w-full max-w-2xl overflow-y-auto rounded-t-3xl border border-zinc-800/90 bg-zinc-950 shadow-2xl sm:rounded-3xl"
      >
        {/* Indicador superior tipo sheet en móvil */}
        <div className="sticky top-0 z-20 flex justify-center bg-gradient-to-b from-zinc-950/90 to-transparent pb-1 pt-2.5 sm:hidden">
          <span className="h-1.5 w-11 rounded-full bg-zinc-700/90" />
        </div>

        {/* Cabecera visual: Tráiler embebido o Backdrop */}
        {playingTrailer && trailerKey ? (
          <div className="relative aspect-video w-full bg-black">
            <iframe
              src={`https://www.youtube-nocookie.com/embed/${trailerKey}?autoplay=1&rel=0`}
              title={`Tráiler de ${selected.title}`}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
              className="h-full w-full border-0"
            />
            <div className="absolute right-3 top-3 flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPlayingTrailer(false)}
                className="rounded-full bg-zinc-950/90 px-3 py-1.5 text-xs font-semibold text-zinc-200 ring-1 ring-zinc-700 backdrop-blur hover:bg-zinc-900"
              >
                Cerrar tráiler
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Cerrar ventana"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-zinc-950/90 text-zinc-200 ring-1 ring-zinc-700 hover:bg-zinc-900"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        ) : (
          <div className="relative -mt-4 h-48 w-full overflow-hidden bg-zinc-900 sm:mt-0 sm:h-60">
            {backdropUrl && (
              <Image
                src={backdropUrl}
                alt={selected.title}
                fill
                sizes="(max-width: 768px) 100vw, 672px"
                className="object-cover opacity-55"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-zinc-950 via-zinc-950/55 to-transparent" />

            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar detalle"
              className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-full bg-zinc-950/85 text-zinc-200 ring-1 ring-zinc-700/80 transition hover:bg-zinc-900"
            >
              <X className="h-4 w-4" />
            </button>

            <div className="absolute bottom-3.5 right-4 z-10 flex items-center gap-2">
              {trailerKey ? (
                <>
                  <button
                    type="button"
                    onClick={() => setPlayingTrailer(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-3.5 py-1.5 text-xs font-bold text-zinc-950 shadow-lg transition hover:bg-amber-300"
                  >
                    <Play className="h-3.5 w-3.5 fill-zinc-950" />
                    Reproducir tráiler
                  </button>
                  <a
                    href={`https://www.youtube.com/watch?v=${trailerKey}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Abrir tráiler en YouTube"
                    className="inline-flex items-center gap-1 rounded-xl bg-zinc-950/85 px-2.5 py-1.5 text-xs font-medium text-zinc-200 ring-1 ring-zinc-700/80 backdrop-blur hover:bg-zinc-900"
                  >
                    YouTube
                    <ExternalLink className="h-3 w-3 opacity-75" />
                  </a>
                </>
              ) : (
                !loadingDetails && (
                  <a
                    href={fallbackYoutubeSearchUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-950/85 px-3 py-1.5 text-xs font-semibold text-amber-300 ring-1 ring-amber-400/35 backdrop-blur hover:bg-zinc-900"
                  >
                    <Play className="h-3.5 w-3.5 fill-amber-300" />
                    Buscar tráiler en YouTube
                  </a>
                )
              )}
            </div>
          </div>
        )}

        {/* Cuerpo del Modal */}
        <div className="pb-safe px-4 pb-8 pt-2 sm:px-7">
          <div
            className={`flex gap-4 ${
              playingTrailer ? "mt-2" : "-mt-14 sm:-mt-20"
            }`}
          >
            {posterUrl ? (
              <div className="relative h-28 w-20 shrink-0 overflow-hidden rounded-xl border border-zinc-700/80 bg-zinc-900 shadow-xl sm:h-36 sm:w-24">
                <Image
                  src={posterUrl}
                  alt={selected.title}
                  fill
                  sizes="96px"
                  className="object-cover"
                />
              </div>
            ) : (
              <div className="flex h-28 w-20 shrink-0 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-zinc-600 sm:h-36 sm:w-24">
                {selected.mediaType === "movie" ? (
                  <Film className="h-7 w-7" />
                ) : (
                  <Tv className="h-7 w-7" />
                )}
              </div>
            )}

            <div
              className={`min-w-0 flex-1 ${
                playingTrailer ? "pt-1" : "pt-10 sm:pt-14"
              }`}
            >
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-zinc-400">
                <span className="rounded-md bg-zinc-800 px-2 py-0.5 font-semibold text-zinc-200">
                  {selected.mediaType === "movie" ? "Película" : "Serie"}
                </span>
                {selected.releaseYear && <span>{selected.releaseYear}</span>}
                {(detailedItem?.runtimeMinutes ?? selected.runtimeMinutes) && (
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3 w-3 text-zinc-500" />
                    {detailedItem?.runtimeMinutes ?? selected.runtimeMinutes} min
                  </span>
                )}
                {(detailedItem?.numberOfSeasons ?? selected.numberOfSeasons) && (
                  <span>
                    {detailedItem?.numberOfSeasons ?? selected.numberOfSeasons}{" "}
                    {(detailedItem?.numberOfSeasons ??
                      selected.numberOfSeasons) === 1
                      ? "temporada"
                      : "temporadas"}
                  </span>
                )}
                {originCountries && originCountries.length > 0 && (
                  <span className="inline-flex items-center gap-1 text-zinc-400">
                    <Globe2 className="h-3 w-3 text-zinc-500" />
                    {originCountries.slice(0, 2).join("/")}
                    {originalLanguage
                      ? ` · ${originalLanguage.toUpperCase()}`
                      : ""}
                  </span>
                )}
              </div>

              <h2 className="mt-1.5 text-xl font-bold leading-tight tracking-tight text-zinc-50 sm:text-2xl">
                {selected.title}
              </h2>
              {selected.originalTitle &&
                selected.originalTitle !== selected.title && (
                  <p className="mt-0.5 truncate text-xs text-zinc-500">
                    Título original: {selected.originalTitle}
                  </p>
                )}
            </div>
          </div>

          {/* Comparativa: Nota TMDB vs Tu Afinidad Estimada (+ Tu Nota si existe) */}
          <div className="mt-5 grid grid-cols-2 gap-2.5">
            {/* Tarjeta 1: Nota TMDB */}
            <div className="rounded-2xl border border-zinc-800/90 bg-zinc-900/55 p-3.5">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  Nota Global TMDB
                </span>
                <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
              </div>
              <div className="mt-1.5 flex items-baseline gap-1.5">
                <span className="text-xl font-extrabold text-zinc-50 sm:text-2xl">
                  {tmdbScore ? tmdbScore.toFixed(1) : "—"}
                </span>
                {tmdbScore ? (
                  <span className="text-xs text-zinc-500">/ 10</span>
                ) : null}
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-zinc-950">
                <div
                  className="h-full rounded-full bg-amber-400 transition-all"
                  style={{ width: `${tmdbPercentBar}%` }}
                />
              </div>
              <p className="mt-1.5 text-[11px] text-zinc-500">
                {tmdbVotes
                  ? `${tmdbVotes.toLocaleString("es-CO")} votos globales`
                  : "Puntuación de la comunidad"}
              </p>
            </div>

            {/* Tarjeta 2: Tu Afinidad Estimada (ADN) */}
            <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/5 p-3.5">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-300">
                  Tu Afinidad ADN
                </span>
                <Dna className="h-3.5 w-3.5 text-emerald-400" />
              </div>
              <div className="mt-1.5 flex items-baseline gap-2">
                <span className="text-xl font-extrabold text-emerald-300 sm:text-2xl">
                  {typeof affinityPercent === "number"
                    ? `${affinityPercent}%`
                    : loadingDetails
                      ? "…"
                      : "Base"}
                </span>
                {rating !== null && (
                  <span className="rounded-md bg-amber-400/20 px-1.5 py-0.5 text-[11px] font-bold text-amber-300">
                    Tu nota: {rating.toFixed(1)}★
                  </span>
                )}
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-zinc-950">
                <div
                  className="h-full rounded-full bg-emerald-400 transition-all"
                  style={{
                    width: `${
                      typeof affinityPercent === "number" ? affinityPercent : 55
                    }%`,
                  }}
                />
              </div>
              <p className="mt-1.5 line-clamp-1 text-[11px] text-zinc-400">
                {typeof affinityPercent === "number"
                  ? affinityPercent >= 82
                    ? "Altísima compatibilidad contigo"
                    : affinityPercent >= 68
                      ? "Buena sintonía con tu perfil"
                      : "Exploración fuera de tu zona habitual"
                  : "Califica títulos para afinar tu % match"}
              </p>
            </div>
          </div>

          {affinityReasons.length > 0 && (
            <div className="mt-2.5 rounded-2xl border border-emerald-500/20 bg-emerald-500/5 px-3.5 py-2.5">
              <p className="text-[11px] leading-relaxed text-emerald-100/90">
                <span className="font-semibold text-emerald-300">
                  Conexión con tu ADN:{" "}
                </span>
                {affinityReasons.join(" · ")}
              </p>
            </div>
          )}

          {/* Disponibilidad hoy en Colombia + Enlaces de búsqueda directa */}
          <div className="mt-4 rounded-2xl border border-zinc-800/90 bg-zinc-900/50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                Dónde ver hoy en Colombia
              </span>
              <div className="flex items-center gap-2">
                {loadingDetails && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-zinc-500" />
                )}
                {justWatchCoLink && (
                  <a
                    href={justWatchCoLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-400 hover:text-amber-300"
                  >
                    Ficha JustWatch CO
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            </div>

            {userCoProviders.length > 0 ? (
              <div className="mt-2.5 flex flex-wrap gap-2">
                {userCoProviders.map((provider) => (
                  <ProviderBadge
                    key={provider.providerId}
                    provider={provider}
                    titleForLink={selected.title}
                  />
                ))}
              </div>
            ) : (
              <p className="mt-2 text-xs text-zinc-400">
                {loadingDetails
                  ? "Verificando catálogo en Colombia..."
                  : otherCoProviders.length > 0
                    ? `No figura hoy en tus suscripciones principales (en CO aparece en ${otherCoProviders
                        .map((p) => p.providerName)
                        .join(", ")}).`
                    : "Actualmente no figura en suscripción activa indexada en Netflix, Prime Video, Max, Disney+ ni Universal+ Colombia."}
              </p>
            )}

            {/* Accesos rápidos de búsqueda directa en cada app de streaming */}
            <div className="mt-3 border-t border-zinc-800/80 pt-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 inline-flex items-center gap-1 text-[11px] text-zinc-500">
                  <Search className="h-3 w-3" />
                  Buscar directo en app:
                </span>
                {COLOMBIA_STREAMING_PLATFORMS.map((platform) => {
                  const isConfirmedHere = userCoProviders.some(
                    (p) => p.providerId === platform.id
                  );
                  return (
                    <a
                      key={platform.id}
                      href={platform.buildSearchUrl(selected.title)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition ${
                        isConfirmedHere
                          ? `${platform.badgeClass} hover:brightness-125`
                          : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                      }`}
                    >
                      <span>{platform.shortName}</span>
                      <ExternalLink className="h-2.5 w-2.5 opacity-70" />
                    </a>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Sinopsis oficial sin spoilers */}
          {fullOverview && (
            <div className="mt-4 space-y-1.5">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                Sinopsis oficial (sin spoilers)
              </h3>
              <p className="text-sm leading-relaxed text-zinc-200">
                {displayedOverview}
              </p>
              {isLongSynopsis && (
                <button
                  type="button"
                  onClick={() => setExpandSynopsis((v) => !v)}
                  className="text-xs font-semibold text-amber-300 hover:underline"
                >
                  {expandSynopsis ? "Mostrar menos" : "Leer sinopsis completa"}
                </button>
              )}
            </div>
          )}

          {/* Géneros, Dirección/Creación y Carrusel de Reparto */}
          {detailedItem && (
            <div className="mt-5 space-y-4">
              {detailedItem.genres.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {detailedItem.genres.map((g) => (
                    <span
                      key={g.id}
                      className="rounded-full border border-zinc-800 bg-zinc-900/90 px-2.5 py-0.5 text-[11px] font-medium text-zinc-300"
                    >
                      {g.name}
                    </span>
                  ))}
                  {detailedItem.keywords.slice(0, 4).map((kw) => (
                    <span
                      key={`kw-${kw.id}`}
                      className="rounded-full border border-zinc-800/60 bg-zinc-950 px-2.5 py-0.5 text-[11px] text-zinc-500"
                    >
                      #{kw.name}
                    </span>
                  ))}
                </div>
              )}

              {detailedItem.directorsOrCreators.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                  <span className="inline-flex items-center gap-1 font-semibold text-zinc-200">
                    <Clapperboard className="h-3.5 w-3.5 text-amber-300" />
                    {selected.mediaType === "movie"
                      ? "Dirección:"
                      : "Creación:"}
                  </span>
                  {detailedItem.directorsOrCreators.map((d) => (
                    <span
                      key={d.id}
                      className="rounded-lg border border-zinc-800 bg-zinc-900/70 px-2.5 py-0.5 text-zinc-200"
                    >
                      {d.name}
                    </span>
                  ))}
                </div>
              )}

              {/* Reparto con fotos y personajes */}
              {detailedItem.castTop.length > 0 && (
                <div>
                  <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    Reparto principal
                  </h3>
                  <div className="no-scrollbar flex gap-2.5 overflow-x-auto pb-1">
                    {detailedItem.castTop.slice(0, 8).map((actor) => {
                      const avatarUrl = getTmdbImageUrl(
                        actor.profilePath,
                        "w185"
                      );
                      return (
                        <div
                          key={`${actor.id}-${actor.name}`}
                          className="flex w-28 shrink-0 items-center gap-2 rounded-xl border border-zinc-800/80 bg-zinc-900/45 p-2 sm:w-36"
                        >
                          <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded-full border border-zinc-700/70 bg-zinc-950">
                            {avatarUrl ? (
                              <Image
                                src={avatarUrl}
                                alt={actor.name}
                                fill
                                sizes="40px"
                                className="object-cover"
                              />
                            ) : (
                              <User className="m-auto h-4 w-4 text-zinc-600" />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-semibold text-zinc-100">
                              {actor.name}
                            </p>
                            {actor.character && (
                              <p className="truncate text-[10px] text-zinc-400">
                                {actor.character}
                              </p>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Panel de Tu Biblioteca Personal */}
          <div className="mt-6 rounded-2xl border border-zinc-800 bg-zinc-900/40 p-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                Tu registro personal
              </h3>
              {status && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleRemoveFromLibrary}
                  className="inline-flex items-center gap-1 text-xs text-zinc-500 hover:text-rose-300"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Quitar registro
                </button>
              )}
            </div>

            {/* Botones de estado */}
            <div className="mt-3 grid grid-cols-3 gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => saveLibraryState("watched")}
                className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-semibold transition active:scale-95 ${
                  status === "watched"
                    ? "bg-emerald-500 text-zinc-950 shadow"
                    : "border border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700"
                }`}
              >
                <Check className="h-4 w-4" />
                Ya la vi
              </button>

              <button
                type="button"
                disabled={saving}
                onClick={() => saveLibraryState("watchlist")}
                className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-semibold transition active:scale-95 ${
                  status === "watchlist"
                    ? "bg-amber-400 text-zinc-950 shadow"
                    : "border border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700"
                }`}
              >
                <Bookmark className="h-4 w-4" />
                Watchlist
              </button>

              <button
                type="button"
                disabled={saving}
                onClick={() => saveLibraryState("dismissed")}
                className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-semibold transition active:scale-95 ${
                  status === "dismissed"
                    ? "bg-rose-500 text-white shadow"
                    : "border border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700"
                }`}
              >
                <EyeOff className="h-4 w-4" />
                Descartar
              </button>
            </div>

            {/* Estrellas 0.5 a 5.0 + Para volver a ver */}
            <div className="mt-4 flex flex-col gap-3 border-t border-zinc-800/80 pt-4 sm:flex-row sm:items-center sm:justify-between">
              <StarRatingInput
                value={rating}
                disabled={saving}
                onChange={(newRating) => {
                  setRating(newRating);
                  saveLibraryState("watched", { rating: newRating });
                }}
              />

              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  const next = !rewatchable;
                  setRewatchable(next);
                  saveLibraryState(status ?? "watched", { rewatch: next });
                }}
                className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition active:scale-95 ${
                  rewatchable
                    ? "border-violet-400/50 bg-violet-500/20 text-violet-200"
                    : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                }`}
              >
                <Repeat className="h-3.5 w-3.5" />
                Para volver a ver
              </button>
            </div>

            {/* Nota rápida personal */}
            <div className="mt-3 flex gap-2">
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !saving) {
                    saveLibraryState(status ?? "watched");
                  }
                }}
                placeholder="Nota personal opcional (ej. obra maestra, final increíble...)"
                className="flex-1 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-200 placeholder:text-zinc-600 focus:border-amber-400/60 focus:outline-none"
              />
              {notes !== (selected.libraryEntry?.personalNotes ?? "") && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => saveLibraryState(status ?? "watched")}
                  className="rounded-xl bg-amber-400 px-3 py-2 text-xs font-semibold text-zinc-950 hover:bg-amber-300"
                >
                  Guardar
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
