"use client";

import {
  Bookmark,
  Clock,
  Dna,
  Film,
  Loader2,
  Play,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Tv,
  Wand2,
  X,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { CatalogItemWithUserState } from "@/app/api/catalog/route";
import type {
  DecideApiResponse,
  DecideWinnerItem,
} from "@/app/api/decide/route";
import { MediaDetailModal } from "@/components/media/MediaDetailModal";
import { ProviderBadge } from "@/components/media/ProviderBadge";
import { QuickRateActions } from "@/components/media/QuickRateActions";
import type { MediaItem } from "@/db/schema";
import type { DecideTimeSlot } from "@/lib/ai-curator";
import {
  COLOMBIA_STREAMING_PLATFORMS,
  DEFAULT_CO_PROVIDER_IDS,
  getTmdbImageUrl,
} from "@/lib/providers-co";

const QUICK_MOOD_CHIPS = [
  "Thriller psicológico tenso, nada predecible",
  "Ciencia ficción cerebral y atmósfera oscura",
  "Drama humano profundo y grandes actuaciones",
  "Algo ágil, ingenioso y entretenido para desconectar",
  "Cine o serie coreana / europea aclamada",
  "Crimen, investigación o misterio absorbente",
];

const TIME_OPTIONS: Array<{
  id: DecideTimeSlot;
  label: string;
  hint: string;
}> = [
  { id: "any", label: "Sin límite", hint: "Cualquier duración" },
  { id: "under_100", label: "< 100 min", hint: "Corta y al grano" },
  { id: "under_120", label: "< 2 horas", hint: "Noche entre semana" },
  { id: "short_series", label: "Serie corta", hint: "Miniserie / 1–2 temp." },
];

interface DecideWizardProps {
  onLibraryChanged?: () => void;
}

export function DecideWizard({ onLibraryChanged }: DecideWizardProps) {
  const [mediaFilter, setMediaFilter] = useState<"all" | "movie" | "tv">("all");
  const [timeSlot, setTimeSlot] = useState<DecideTimeSlot>("any");
  const [selectedProviders, setSelectedProviders] = useState<number[]>(
    DEFAULT_CO_PROVIDER_IDS
  );
  const [moodPrompt, setMoodPrompt] = useState("");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<DecideApiResponse | null>(null);
  const [seenKeys, setSeenKeys] = useState<string[]>([]);
  const [selectedModalItem, setSelectedModalItem] =
    useState<CatalogItemWithUserState | null>(null);

  // Sincronizamos las plataformas activas guardadas en el perfil de gustos del usuario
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

  function toggleProvider(providerId: number) {
    setSelectedProviders((prev) => {
      if (prev.includes(providerId)) {
        return prev.length > 1 ? prev.filter((id) => id !== providerId) : prev;
      }
      return [...prev, providerId];
    });
  }

  async function runDecision(options?: { freshBatch?: boolean }) {
    const isFreshBatch = Boolean(options?.freshBatch);
    const excludeToPass = isFreshBatch ? seenKeys : [];

    setLoading(true);
    setError(null);

    try {
      const res = await fetch("/api/decide", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mediaFilter: timeSlot === "short_series" ? "tv" : mediaFilter,
          timeSlot,
          providers: selectedProviders,
          moodPrompt: moodPrompt.trim(),
          excludeKeys: excludeToPass,
        }),
      });

      const data = (await res.json()) as DecideApiResponse & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || "No pudimos generar tus recomendaciones.");
      }

      setResult(data);
      const newKeys = (data.picks ?? []).map(
        (p) => `${p.catalogItem.mediaType}:${p.catalogItem.tmdbId}`
      );
      setSeenKeys((prev) =>
        isFreshBatch
          ? Array.from(new Set([...prev, ...newKeys]))
          : newKeys
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Ocurrió un error al consultar recomendaciones."
      );
    } finally {
      setLoading(false);
    }
  }

  function handleWinnerLibrarySaved(
    tmdbId: number,
    mediaType: "movie" | "tv",
    updated: CatalogItemWithUserState["libraryEntry"],
    coProviders?: MediaItem["coProviders"]
  ) {
    setResult((prev) => {
      if (!prev) return prev;
      const updatedPicks: DecideWinnerItem[] = prev.picks
        .map((pick) => {
          if (
            pick.catalogItem.tmdbId === tmdbId &&
            pick.catalogItem.mediaType === mediaType
          ) {
            return {
              ...pick,
              inWatchlist: updated?.status === "watchlist",
              catalogItem: {
                ...pick.catalogItem,
                coProviders: coProviders ?? pick.catalogItem.coProviders,
                libraryEntry: updated,
              },
            };
          }
          return pick;
        })
        // Si acaba de descartarla o marcarla ya vista, la retiramos suavemente del podio activo
        .filter((pick) => {
          const st = pick.catalogItem.libraryEntry?.status;
          return st !== "dismissed" && st !== "watched";
        });

      return {
        ...prev,
        picks: updatedPicks,
      };
    });

    onLibraryChanged?.();
  }

  return (
    <section className="relative overflow-hidden rounded-3xl border border-amber-400/25 bg-gradient-to-br from-zinc-900/95 via-zinc-950 to-zinc-950 p-5 shadow-2xl sm:p-7">
      {/* Brillo ambiental editorial */}
      <div className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full bg-amber-400/10 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-24 -left-24 h-56 w-56 rounded-full bg-emerald-500/5 blur-3xl" />

      <div className="relative space-y-5">
        {/* Cabecera */}
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/30 bg-amber-400/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-amber-300">
              <Sparkles className="h-3.5 w-3.5" />
              Modo Anti-Parálisis · Streaming Colombia
            </div>
            <h1 className="mt-2.5 text-2xl font-bold tracking-tight text-zinc-50 sm:text-3xl">
              Decide por mí esta noche
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-zinc-400">
              Tres toques y cero scroll infinito: filtramos tus plataformas en
              Colombia excluyendo todo lo que ya viste o descartaste, cruzamos
              tu ADN de Letterboxd y elegimos{" "}
              <span className="font-medium text-zinc-200">
                3 apuestas ganadoras
              </span>
              .
            </p>
          </div>

          <Link
            href="/taste"
            className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-xl border border-zinc-800 bg-zinc-900/80 px-3 py-2 text-xs font-medium text-zinc-300 transition hover:border-amber-400/40 hover:text-amber-200"
          >
            <Dna className="h-3.5 w-3.5 text-amber-300" />
            Ajustar mi ADN
          </Link>
        </div>

        {/* Controles de 3 toques */}
        <div className="grid gap-4 rounded-2xl border border-zinc-800/90 bg-zinc-950/75 p-4 sm:p-5 lg:grid-cols-12">
          {/* 1. Formato */}
          <div className="min-w-0 space-y-2 lg:col-span-4">
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              1. ¿Qué formato buscas?
            </label>
            <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900/70 p-1">
              {[
                { id: "all", label: "Ambos", icon: SlidersHorizontal },
                { id: "movie", label: "Película", icon: Film },
                { id: "tv", label: "Serie", icon: Tv },
              ].map((opt) => {
                const Icon = opt.icon;
                const effectiveActive =
                  timeSlot === "short_series"
                    ? opt.id === "tv"
                    : mediaFilter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      const nextType = opt.id as "all" | "movie" | "tv";
                      setMediaFilter(nextType);
                      if (nextType === "movie" && timeSlot === "short_series") {
                        setTimeSlot("any");
                      }
                    }}
                    className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition ${
                      effectiveActive
                        ? "bg-amber-400 text-zinc-950 shadow"
                        : "text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Tiempo disponible */}
          <div className="min-w-0 space-y-2 lg:col-span-5">
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              2. Tiempo disponible
            </label>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
              {TIME_OPTIONS.map((t) => {
                const active = timeSlot === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setTimeSlot(t.id);
                      if (t.id === "short_series") {
                        setMediaFilter("tv");
                      }
                    }}
                    title={t.hint}
                    className={`flex flex-col items-center justify-center rounded-xl border px-2.5 py-2 text-center transition ${
                      active
                        ? "border-amber-400/70 bg-amber-400/15 text-amber-200"
                        : "border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                    }`}
                  >
                    <span className="text-xs font-semibold">{t.label}</span>
                    <span className="line-clamp-1 text-[10px] text-zinc-500">
                      {t.hint}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. Plataformas activas en Colombia */}
          <div className="min-w-0 space-y-2 lg:col-span-3">
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              3. Tus plataformas (CO)
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              {COLOMBIA_STREAMING_PLATFORMS.map((platform) => {
                const active = selectedProviders.includes(platform.id);
                const logoUrl = getTmdbImageUrl(platform.logoPath, "w92");
                return (
                  <button
                    key={platform.id}
                    type="button"
                    onClick={() => toggleProvider(platform.id)}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-medium transition ${
                      active
                        ? platform.activeRingClass
                        : "border-zinc-800 bg-zinc-900/40 text-zinc-500 opacity-55 hover:opacity-100"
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
                    <span>{platform.shortName}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 4. ¿Qué te provoca hoy? (Opcional + Chips rápidos) */}
          <div className="min-w-0 space-y-2.5 border-t border-zinc-800/80 pt-3.5 lg:col-span-12">
            <div className="flex flex-col gap-2.5 sm:flex-row">
              <div className="relative flex-1">
                <Wand2 className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-amber-300/80" />
                <input
                  type="text"
                  value={moodPrompt}
                  onChange={(e) => setMoodPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !loading) {
                      runDecision({ freshBatch: false });
                    }
                  }}
                  placeholder="¿Qué te provoca hoy? (Opcional: ej. thriller lento sin clichés, sci-fi seria, algo coreano...)"
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-900/80 py-3 pl-10 pr-9 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-amber-400/70 focus:outline-none"
                />
                {moodPrompt && (
                  <button
                    type="button"
                    onClick={() => setMoodPrompt("")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>

              <button
                type="button"
                disabled={loading}
                onClick={() => runDecision({ freshBatch: false })}
                className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-amber-400 px-6 py-3 text-sm font-bold text-zinc-950 shadow-lg shadow-amber-400/15 transition hover:bg-amber-300 disabled:opacity-60"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Analizando catálogo CO...
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" />
                    Decide por mí (3 opciones)
                  </>
                )}
              </button>
            </div>

            {/* Chips de inspiración en 1 toque (deslizables en móvil, wrap en desktop) */}
            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto py-0.5 sm:flex-wrap">
              <span className="mr-1 shrink-0 text-[11px] text-zinc-500">
                Ideas rápidas:
              </span>
              {QUICK_MOOD_CHIPS.map((chip) => {
                const selected = moodPrompt === chip;
                return (
                  <button
                    key={chip}
                    type="button"
                    onClick={() =>
                      setMoodPrompt((prev) => (prev === chip ? "" : chip))
                    }
                    className={`shrink-0 rounded-full border px-2.5 py-1 text-[11px] transition active:scale-95 ${
                      selected
                        ? "border-amber-400/60 bg-amber-400/15 text-amber-200"
                        : "border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                    }`}
                  >
                    {chip}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Error */}
        {error && (
          <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200">
            {error}
          </div>
        )}

        {/* Resultados: Las 3 Elecciones Ganadoras */}
        {result && !loading && (
          <div className="space-y-4 pt-1">
            <div className="flex flex-col justify-between gap-2 rounded-2xl border border-zinc-800/80 bg-zinc-900/50 px-4 py-3 sm:flex-row sm:items-center">
              <div className="space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-amber-300">
                    {result.usedGemini
                      ? "Curaduría ADN + Gemini AI"
                      : "Curaduría Matemática ADN"}
                  </span>
                  <span className="text-xs text-zinc-600">·</span>
                  <span className="text-xs text-zinc-400">
                    {result.totalCandidatesEvaluated} candidatos no vistos
                    verificados hoy en CO
                  </span>
                </div>
                <p className="text-sm font-medium text-zinc-100">
                  {result.curatorHeadline}
                </p>
              </div>

              <button
                type="button"
                disabled={loading}
                onClick={() => runDecision({ freshBatch: true })}
                className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-xl border border-zinc-700 bg-zinc-950 px-3.5 py-2 text-xs font-semibold text-zinc-200 transition hover:border-amber-400/50 hover:text-amber-200 sm:self-center"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Dame otras 3 distintas
              </button>
            </div>

            {result.picks.length === 0 ? (
              <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-8 text-center">
                <p className="text-sm font-medium text-zinc-200">
                  Agotaste los candidatos con esos filtros tan estrictos.
                </p>
                <p className="mt-1 text-xs text-zinc-400">
                  Prueba ampliando el tiempo disponible, activando otra
                  plataforma o limpiando los descartados de esta sesión.
                </p>
                {seenKeys.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setSeenKeys([]);
                      runDecision({ freshBatch: false });
                    }}
                    className="mt-4 rounded-xl bg-amber-400 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-amber-300"
                  >
                    Reiniciar opciones de esta sesión
                  </button>
                )}
              </div>
            ) : (
              <div className="grid gap-4 lg:grid-cols-3">
                {result.picks.map((pick) => {
                  const item = pick.catalogItem;
                  const backdropUrl = getTmdbImageUrl(
                    item.backdropPath ?? item.posterPath,
                    "w780"
                  );
                  const posterUrl = getTmdbImageUrl(item.posterPath, "w342");
                  const activeCoProviders = item.coProviders.filter((p) =>
                    selectedProviders.includes(p.providerId)
                  );

                  return (
                    <article
                      key={`${item.mediaType}-${item.tmdbId}`}
                      className="flex flex-col overflow-hidden rounded-2xl border border-zinc-800/90 bg-zinc-900/75 shadow-xl transition hover:border-amber-400/40"
                    >
                      {/* Cabecera visual */}
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => setSelectedModalItem(item)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setSelectedModalItem(item);
                          }
                        }}
                        className="relative h-44 w-full cursor-pointer overflow-hidden bg-zinc-950"
                      >
                        {backdropUrl && (
                          <Image
                            src={backdropUrl}
                            alt={item.title}
                            fill
                            sizes="(max-width: 1024px) 100vw, 33vw"
                            className="object-cover opacity-60 transition duration-300 hover:scale-105"
                          />
                        )}
                        <div className="absolute inset-0 bg-gradient-to-t from-zinc-950 via-zinc-950/55 to-transparent" />

                        {/* Top badges */}
                        <div className="absolute inset-x-3 top-3 flex items-start justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-amber-400 text-xs font-black text-zinc-950 shadow">
                              #{pick.rank}
                            </span>
                            <span className="rounded-full border border-amber-400/35 bg-zinc-950/85 px-2.5 py-0.5 text-[11px] font-semibold text-amber-200 backdrop-blur">
                              {pick.badgeLabel}
                            </span>
                          </div>

                          <span className="shrink-0 rounded-lg bg-emerald-500 px-2 py-0.5 text-xs font-extrabold text-zinc-950 shadow">
                            {pick.affinityPercent}% match
                          </span>
                        </div>

                        {/* Mini póster + Título sobre gradiente */}
                        <div className="absolute inset-x-3 bottom-3 flex items-end gap-3">
                          {posterUrl && (
                            <div className="relative h-20 w-14 shrink-0 overflow-hidden rounded-lg border border-zinc-700/90 shadow-lg">
                              <Image
                                src={posterUrl}
                                alt={item.title}
                                fill
                                sizes="56px"
                                className="object-cover"
                              />
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-300">
                              <span className="font-semibold uppercase tracking-wide text-amber-300">
                                {item.mediaType === "movie"
                                  ? "Película"
                                  : "Serie"}
                              </span>
                              {item.releaseYear && (
                                <>
                                  <span>·</span>
                                  <span>{item.releaseYear}</span>
                                </>
                              )}
                              {item.runtimeMinutes && (
                                <>
                                  <span>·</span>
                                  <span className="inline-flex items-center gap-0.5">
                                    <Clock className="h-3 w-3" />
                                    {item.runtimeMinutes}m
                                  </span>
                                </>
                              )}
                              {item.numberOfSeasons && (
                                <>
                                  <span>·</span>
                                  <span>
                                    {item.numberOfSeasons} temp.
                                  </span>
                                </>
                              )}
                            </div>
                            <h3 className="mt-0.5 line-clamp-2 text-base font-bold leading-snug text-zinc-50">
                              {item.title}
                            </h3>
                          </div>
                        </div>
                      </div>

                      {/* Cuerpo: Explicación personalizada + Plataformas + Acciones */}
                      <div className="flex flex-1 flex-col justify-between space-y-3.5 p-4">
                        <div className="space-y-3">
                          {pick.inWatchlist && (
                            <div className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/30 bg-amber-400/10 px-2.5 py-1 text-[11px] font-medium text-amber-200">
                              <Bookmark className="h-3 w-3 fill-amber-300 text-amber-300" />
                              En tu Watchlist de Letterboxd / App
                            </div>
                          )}

                          {/* Razón personalizada */}
                          <div className="rounded-xl border border-zinc-800/90 bg-zinc-950/70 p-3">
                            <p className="text-xs leading-relaxed text-zinc-200">
                              {pick.whyForYou}
                            </p>
                          </div>

                          {/* Plataformas en Colombia con enlace directo */}
                          <div>
                            <span className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                              Ver ahora en Colombia
                            </span>
                            <div className="mt-1.5 flex flex-wrap gap-1.5">
                              {activeCoProviders.map((provider) => (
                                <ProviderBadge
                                  key={provider.providerId}
                                  provider={provider}
                                  titleForLink={item.title}
                                />
                              ))}
                            </div>
                          </div>
                        </div>

                        <div className="space-y-2 border-t border-zinc-800/80 pt-3">
                          <button
                            type="button"
                            onClick={() => setSelectedModalItem(item)}
                            className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-zinc-700/80 bg-zinc-950 py-2 text-xs font-semibold text-zinc-200 transition hover:border-amber-400/50 hover:text-amber-300"
                          >
                            <Play className="h-3.5 w-3.5" />
                            Ver tráiler, sinopsis y detalles
                          </button>

                          <QuickRateActions
                            item={item}
                            onLibrarySaved={handleWinnerLibrarySaved}
                          />
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      <MediaDetailModal
        selected={selectedModalItem}
        onClose={() => setSelectedModalItem(null)}
        onLibrarySaved={handleWinnerLibrarySaved}
      />
    </section>
  );
}
