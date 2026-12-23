"use client";

import {
  AlertCircle,
  Ban,
  Check,
  Clapperboard,
  Clock,
  Dna,
  FileArchive,
  Film,
  Globe2,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Star,
  ThumbsDown,
  TrendingUp,
  Tv,
  X,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { TasteAnchorItem } from "@/app/api/taste/route";
import type { TasteProfile, WeightedSignal } from "@/db/schema";
import {
  COLOMBIA_STREAMING_PLATFORMS,
  DEFAULT_CO_PROVIDER_IDS,
  getTmdbImageUrl,
} from "@/lib/providers-co";

const COMMON_TMDB_GENRES = [
  "Terror",
  "Comedia",
  "Romance",
  "Familia",
  "Música",
  "Reality",
  "Acción",
  "Aventura",
  "Animación",
  "Ciencia ficción",
  "Fantasía",
  "Documental",
  "Western",
  "Bélica",
  "Telenovela",
];

const QUICK_RULE_SNIPPETS = [
  "Amo los thrillers psicológicos lentos, atmósferas tensas y giros inteligentes.",
  "Prioriza cine de autor, producciones coreanas, japonesas, europeas o latinoamericanas.",
  "Me fascina la ciencia ficción seria, distopías y dilemas morales complejos.",
  "Evita comedias bobas, humor pasteloso y blockbusters genéricos predecibles.",
  "Rechazo terror de jump-scares baratos; solo terror psicológico o elevado.",
  "Prefiero miniseries cerradas de 1 temporada antes que series eternas con relleno.",
];

function getRaterPersonality(avg: number, totalRated: number): string {
  if (totalRated === 0) return "Aún sin calificaciones";
  if (avg < 3.1) return "Crítico implacable";
  if (avg < 3.55) return "Curador exigente";
  if (avg < 3.95) return "Espectador equilibrado";
  return "Entusiasta selectivo";
}

function getRuntimeBucketShortLabel(
  bucket?: "short" | "medium" | "long" | "any"
): string {
  if (bucket === "short") return "Cortas (< 100 min)";
  if (bucket === "medium") return "Estándar (100–135 min)";
  if (bucket === "long") return "Épicas (> 135 min)";
  return "Versátil (cualquier duración)";
}

export default function TastePage() {
  const [loading, setLoading] = useState(true);
  const [recomputing, setRecomputing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  const [profile, setProfile] = useState<TasteProfile | null>(null);
  const [topAnchors, setTopAnchors] = useState<TasteAnchorItem[]>([]);

  // Estado editable del formulario de reglas y filtros
  const [customPrompt, setCustomPrompt] = useState("");
  const [blockedGenres, setBlockedGenres] = useState<string[]>([]);
  const [blockedKeywords, setBlockedKeywords] = useState<string[]>([]);
  const [activeProviders, setActiveProviders] = useState<number[]>(
    DEFAULT_CO_PROVIDER_IDS
  );
  const [keywordInput, setKeywordInput] = useState("");
  const [genreInput, setGenreInput] = useState("");
  const [isDirty, setIsDirty] = useState(false);

  function hydrateFormFromProfile(nextProfile: TasteProfile) {
    setProfile(nextProfile);
    setCustomPrompt(nextProfile.customTastePrompt ?? "");
    setBlockedGenres(nextProfile.blockedGenres ?? []);
    setBlockedKeywords(nextProfile.blockedKeywords ?? []);
    setActiveProviders(
      nextProfile.activeProviders && nextProfile.activeProviders.length > 0
        ? nextProfile.activeProviders
        : DEFAULT_CO_PROVIDER_IDS
    );
    setIsDirty(false);
  }

  useEffect(() => {
    let active = true;

    fetch("/api/taste")
      .then((res) => res.json().then((data) => ({ ok: res.ok, data })))
      .then(({ ok, data }) => {
        if (!active) return;
        if (!ok) {
          setError(data.error || "No pudimos cargar tu perfil de gustos.");
          return;
        }
        if (data.profile) {
          hydrateFormFromProfile(data.profile);
        }
        if (Array.isArray(data.topAnchors)) {
          setTopAnchors(data.topAnchors);
        }
      })
      .catch(() => {
        if (active) setError("Error de red cargando tu ADN Cinematográfico.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  async function handleRecompute() {
    setRecomputing(true);
    setError(null);
    try {
      const res = await fetch("/api/taste?recompute=true");
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Error recalculando tu ADN.");
      }
      if (data.profile) {
        setProfile(data.profile);
      }
      if (Array.isArray(data.topAnchors)) {
        setTopAnchors(data.topAnchors);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "No se pudo recalcular tu ADN."
      );
    } finally {
      setRecomputing(false);
    }
  }

  async function handleSavePreferences() {
    setSaving(true);
    setError(null);
    setSavedNotice(false);

    try {
      const res = await fetch("/api/taste", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customTastePrompt: customPrompt,
          blockedGenres,
          blockedKeywords,
          activeProviders,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Error guardando tus reglas personales.");
      }
      if (data.profile) {
        hydrateFormFromProfile(data.profile);
      }
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 3500);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "No se pudieron guardar los cambios."
      );
    } finally {
      setSaving(false);
    }
  }

  function toggleBlockedGenre(genreName: string) {
    const clean = genreName.trim();
    if (!clean) return;
    const exists = blockedGenres.some(
      (g) => g.toLowerCase() === clean.toLowerCase()
    );
    const next = exists
      ? blockedGenres.filter((g) => g.toLowerCase() !== clean.toLowerCase())
      : [...blockedGenres, clean];
    setBlockedGenres(next);
    setIsDirty(true);
  }

  function addCustomBlockedGenre() {
    const clean = genreInput.trim();
    if (!clean) return;
    if (!blockedGenres.some((g) => g.toLowerCase() === clean.toLowerCase())) {
      setBlockedGenres([...blockedGenres, clean]);
      setIsDirty(true);
    }
    setGenreInput("");
  }

  function addBlockedKeyword(rawKeyword: string) {
    const clean = rawKeyword.trim();
    if (!clean) return;
    if (!blockedKeywords.some((k) => k.toLowerCase() === clean.toLowerCase())) {
      setBlockedKeywords([...blockedKeywords, clean]);
      setIsDirty(true);
    }
  }

  function removeBlockedKeyword(target: string) {
    setBlockedKeywords(
      blockedKeywords.filter((k) => k.toLowerCase() !== target.toLowerCase())
    );
    setIsDirty(true);
  }

  function toggleProvider(providerId: number) {
    const isSelected = activeProviders.includes(providerId);
    if (isSelected && activeProviders.length === 1) {
      // Mantener al menos 1 plataforma activa
      return;
    }
    const next = isSelected
      ? activeProviders.filter((id) => id !== providerId)
      : [...activeProviders, providerId];
    setActiveProviders(next);
    setIsDirty(true);
  }

  function appendSnippetToPrompt(snippet: string) {
    if (customPrompt.includes(snippet)) return;
    const next = customPrompt.trim()
      ? `${customPrompt.trim()}\n• ${snippet}`
      : `• ${snippet}`;
    setCustomPrompt(next);
    setIsDirty(true);
  }

  const weights = profile?.computedWeights ?? null;
  const totalRated = weights?.totalRated ?? 0;
  const totalWatched = weights?.totalWatched ?? 0;

  if (loading) {
    return (
      <main className="mx-auto flex w-full max-w-6xl flex-1 items-center justify-center px-4 py-20">
        <div className="flex flex-col items-center gap-3 text-zinc-400">
          <Loader2 className="h-7 w-7 animate-spin text-amber-400" />
          <p className="text-xs font-medium">
            Decodificando tu ADN Cinematográfico...
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 space-y-7 px-4 py-6 sm:px-6 sm:py-8">
      {/* Cabecera Principal */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/25 bg-amber-400/10 px-3 py-1 text-xs font-medium text-amber-300">
            <Dna className="h-3.5 w-3.5" />
            Perfil Matemático + Reglas Personales
          </div>
          <h1 className="mt-3 text-2xl font-bold tracking-tight text-zinc-50 sm:text-3xl">
            Mi ADN de Gustos
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-zinc-400">
            Analizamos tus calificaciones altas (≥ 4.0★) frente a las bajas (≤
            2.5★) cruzadas con keywords profundas de TMDB, directores, idiomas y
            décadas para alimentar tus recomendaciones en Colombia.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={recomputing}
            onClick={handleRecompute}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-xs font-semibold text-zinc-100 transition hover:border-amber-400/50 hover:text-amber-300 disabled:opacity-60"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 text-amber-300 ${
                recomputing ? "animate-spin" : ""
              }`}
            />
            {recomputing ? "Recalculando..." : "Recalcular ADN"}
          </button>

          {isDirty && (
            <button
              type="button"
              disabled={saving}
              onClick={handleSavePreferences}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-4 py-2 text-xs font-bold text-zinc-950 shadow-lg shadow-amber-400/10 transition hover:bg-amber-300 disabled:opacity-60"
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              Guardar cambios
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2.5 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-200">
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      {savedNotice && (
        <div className="flex items-center gap-2.5 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs text-emerald-200">
          <Check className="h-4 w-4 shrink-0 text-emerald-400" />
          <span>
            ¡Tus reglas personales, bloqueos y plataformas quedaron guardados en
            Neon!
          </span>
        </div>
      )}

      {/* Métricas de Resumen */}
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border border-zinc-800/80 bg-zinc-900/50 p-4">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
            Obras Calificadas
          </span>
          <p className="mt-1.5 text-2xl font-bold text-zinc-50">{totalRated}</p>
          <p className="mt-1 text-xs text-zinc-400">
            <span className="text-emerald-300">
              {weights?.highRatedCount ?? 0} joyas ≥4★
            </span>{" "}
            ·{" "}
            <span className="text-rose-300">
              {weights?.lowRatedCount ?? 0} bajas ≤2.5★
            </span>
          </p>
        </div>

        <div className="rounded-2xl border border-zinc-800/80 bg-zinc-900/50 p-4">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
            Promedio Personal
          </span>
          <p className="mt-1.5 flex items-center gap-1.5 text-2xl font-bold text-amber-300">
            {totalRated > 0 ? weights?.averageRating.toFixed(2) : "—"}
            {totalRated > 0 && (
              <Star className="h-5 w-5 fill-amber-300 text-amber-300" />
            )}
          </p>
          <p className="mt-1 text-xs text-zinc-400">
            {getRaterPersonality(weights?.averageRating ?? 0, totalRated)}
          </p>
        </div>

        <div className="rounded-2xl border border-zinc-800/80 bg-zinc-900/50 p-4">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
            Ritmo / Duración
          </span>
          <p className="mt-1.5 text-lg font-bold text-zinc-100 sm:text-xl">
            {weights?.preferredRuntimeAvgMinutes
              ? `~${weights.preferredRuntimeAvgMinutes} min`
              : "Flexible"}
          </p>
          <p className="mt-1 text-xs text-zinc-400">
            {getRuntimeBucketShortLabel(weights?.preferredRuntimeBucket)}
          </p>
        </div>

        <div className="rounded-2xl border border-zinc-800/80 bg-zinc-900/50 p-4">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
            Historial Visto
          </span>
          <p className="mt-1.5 text-2xl font-bold text-zinc-50">
            {totalWatched}
          </p>
          <p className="mt-1 text-xs text-zinc-400">
            {weights?.moviesWatched ?? 0} películas ·{" "}
            {weights?.seriesWatched ?? 0} series
          </p>
        </div>
      </section>

      {/* Si aún no tiene calificaciones, llamada clara a poblar el ADN */}
      {totalRated === 0 ? (
        <section className="rounded-3xl border border-amber-400/25 bg-gradient-to-br from-amber-500/10 via-zinc-900/70 to-zinc-950 p-6 sm:p-8">
          <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-center">
            <div className="max-w-xl space-y-2">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-300">
                <Sparkles className="h-4 w-4" />
                Alimenta tu analizador matemático
              </div>
              <h2 className="text-lg font-bold text-zinc-50 sm:text-xl">
                Aún no hay suficientes calificaciones para extraer señales
                automáticas
              </h2>
              <p className="text-xs leading-relaxed text-zinc-300 sm:text-sm">
                Importa tu archivo <code>.zip</code> o usuario RSS de Letterboxd,
                o califica un par de series y películas con estrellas. Mientras
                tanto, ya puedes configurar abajo tus{" "}
                <strong>Reglas Personales</strong> y{" "}
                <strong>Géneros/Etiquetas bloqueadas</strong>.
              </p>
            </div>

            <div className="flex flex-wrap gap-2.5">
              <Link
                href="/library"
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-4 py-2.5 text-xs font-bold text-zinc-950 transition hover:bg-amber-300"
              >
                <FileArchive className="h-4 w-4" />
                Importar Letterboxd
              </Link>
              <Link
                href="/explore"
                className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-2.5 text-xs font-semibold text-zinc-100 transition hover:border-zinc-600"
              >
                <Film className="h-4 w-4 text-amber-300" />
                Calificar en Catálogo CO
              </Link>
            </div>
          </div>
        </section>
      ) : (
        <>
          {/* Piedras Angulares: Tus favoritas que moldean el perfil */}
          {topAnchors.length > 0 && (
            <section className="rounded-3xl border border-zinc-800/80 bg-zinc-900/40 p-5 sm:p-6">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-zinc-100">
                    Piedras Angulares de tu Gusto
                  </h2>
                  <p className="text-xs text-zinc-400">
                    Algunas de tus obras mejor valoradas que sirven de referencia
                    para tu ADN.
                  </p>
                </div>
                <Link
                  href="/library"
                  className="text-xs font-medium text-amber-300 hover:underline"
                >
                  Ver biblioteca →
                </Link>
              </div>

              <div className="mt-4 grid grid-cols-3 gap-3 sm:grid-cols-6">
                {topAnchors.map((item) => {
                  const poster = getTmdbImageUrl(item.posterPath, "w342");
                  return (
                    <div
                      key={`${item.mediaType}-${item.tmdbId}`}
                      className="group flex flex-col"
                    >
                      <div className="relative aspect-[2/3] w-full overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950">
                        {poster ? (
                          <Image
                            src={poster}
                            alt={item.title}
                            fill
                            sizes="(max-width: 640px) 33vw, 16vw"
                            className="object-cover"
                          />
                        ) : (
                          <div className="flex h-full items-center justify-center p-2 text-center text-[11px] text-zinc-500">
                            {item.title}
                          </div>
                        )}
                        {item.userRating && (
                          <span className="absolute right-1.5 top-1.5 inline-flex items-center gap-0.5 rounded-md bg-amber-400/95 px-1.5 py-0.5 text-[10px] font-bold text-zinc-950 shadow">
                            <Star className="h-2.5 w-2.5 fill-zinc-950" />
                            {item.userRating.toFixed(1)}
                          </span>
                        )}
                      </div>
                      <span className="mt-1.5 line-clamp-1 text-xs font-medium text-zinc-200">
                        {item.title}
                      </span>
                      <span className="text-[11px] text-zinc-500">
                        {item.mediaType === "tv" ? "Serie · " : ""}
                        {item.releaseYear ?? "—"}
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Radiografía detectada por el Motor */}
          <div className="grid gap-5 lg:grid-cols-2">
            {/* Keywords favoritas de TMDB */}
            <section className="rounded-3xl border border-zinc-800/80 bg-zinc-900/40 p-5 sm:p-6">
              <div className="flex items-center gap-2 text-emerald-300">
                <Sparkles className="h-4 w-4" />
                <h2 className="text-base font-bold text-zinc-100">
                  Subtemas y Keywords que te atrapan
                </h2>
              </div>
              <p className="mt-1 text-xs text-zinc-400">
                Micro-etiquetas de TMDB con mayor concentración en tus notas de
                4.0★ a 5.0★.
              </p>

              {weights && weights.favoriteKeywords.length > 0 ? (
                <div className="mt-4 flex flex-wrap gap-2">
                  {weights.favoriteKeywords.map((kw) => (
                    <span
                      key={`${kw.id}-${kw.name}`}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-100"
                    >
                      <span className="font-semibold">{kw.name}</span>
                      <span className="rounded bg-zinc-950/60 px-1.5 py-0.5 text-[10px] text-emerald-300">
                        {kw.avgRating.toFixed(1)}★ · {kw.count}
                      </span>
                    </span>
                  ))}
                </div>
              ) : (
                <p className="mt-4 text-xs text-zinc-500">
                  Califica más títulos con ≥ 4.0★ para descubrir tus micro-temas
                  recurrentes.
                </p>
              )}
            </section>

            {/* Directores y Creadores Fetiche */}
            <section className="rounded-3xl border border-zinc-800/80 bg-zinc-900/40 p-5 sm:p-6">
              <div className="flex items-center gap-2 text-amber-300">
                <Clapperboard className="h-4 w-4" />
                <h2 className="text-base font-bold text-zinc-100">
                  Directores y Creadores Fetiche
                </h2>
              </div>
              <p className="mt-1 text-xs text-zinc-400">
                Autores cuyas películas o series calificas consistentemente alto.
              </p>

              {weights && weights.favoriteDirectors.length > 0 ? (
                <div className="mt-4 grid gap-2 sm:grid-cols-2">
                  {weights.favoriteDirectors.map((dir, index) => (
                    <div
                      key={`${dir.id}-${dir.name}`}
                      className="flex items-center justify-between rounded-xl border border-zinc-800/90 bg-zinc-950/60 px-3.5 py-2.5"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-bold text-amber-400">
                            #{index + 1}
                          </span>
                          <span className="truncate text-xs font-semibold text-zinc-100">
                            {dir.name}
                          </span>
                        </div>
                        <span className="text-[11px] text-zinc-500">
                          {dir.count}{" "}
                          {dir.count === 1 ? "obra vista" : "obras vistas"}
                        </span>
                      </div>
                      <span className="shrink-0 rounded-lg bg-amber-400/15 px-2 py-1 text-xs font-bold text-amber-300">
                        {dir.avgRating.toFixed(1)}★
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="mt-4 text-xs text-zinc-500">
                  Aún no hay directores destacados con calificaciones altas.
                </p>
              )}
            </section>

            {/* Géneros Favoritos vs Géneros Castigados */}
            <section className="rounded-3xl border border-zinc-800/80 bg-zinc-900/40 p-5 sm:p-6">
              <div className="flex items-center gap-2 text-amber-300">
                <TrendingUp className="h-4 w-4" />
                <h2 className="text-base font-bold text-zinc-100">
                  Balanza de Géneros
                </h2>
              </div>
              <p className="mt-1 text-xs text-zinc-400">
                Contraste entre los géneros que mejor te funcionan y los que
                sueles castigar (≤ 2.5★).
              </p>

              <div className="mt-4 space-y-4">
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
                    Mayor afinidad
                  </span>
                  {weights && weights.favoriteGenres.length > 0 ? (
                    <div className="mt-2 space-y-2">
                      {weights.favoriteGenres.slice(0, 6).map((g) => (
                        <SignalProgressRow
                          key={g.name}
                          signal={g}
                          tone="positive"
                        />
                      ))}
                    </div>
                  ) : (
                    <p className="mt-1.5 text-xs text-zinc-500">
                      Sin suficientes datos positivos aún.
                    </p>
                  )}
                </div>

                {weights && weights.dislikedGenres.length > 0 && (
                  <div className="border-t border-zinc-800/80 pt-3.5">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-rose-400">
                      Sueles calificar bajo o descartar
                    </span>
                    <div className="mt-2 space-y-2">
                      {weights.dislikedGenres.map((g) => {
                        const alreadyBlocked = blockedGenres.some(
                          (bg) => bg.toLowerCase() === g.name.toLowerCase()
                        );
                        return (
                          <div
                            key={g.name}
                            className="flex items-center justify-between gap-2 rounded-xl border border-rose-500/20 bg-rose-500/5 px-3 py-2 text-xs"
                          >
                            <div>
                              <span className="font-semibold text-rose-200">
                                {g.name}
                              </span>
                              <span className="ml-2 text-[11px] text-zinc-400">
                                prom. {g.avgRating.toFixed(1)}★ ({g.count})
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => toggleBlockedGenre(g.name)}
                              className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                                alreadyBlocked
                                  ? "bg-rose-500 text-white"
                                  : "border border-rose-400/30 text-rose-300 hover:bg-rose-500/20"
                              }`}
                            >
                              {alreadyBlocked ? "Bloqueado" : "Bloquear"}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </section>

            {/* Mapa Cultural, Décadas y Duración */}
            <section className="rounded-3xl border border-zinc-800/80 bg-zinc-900/40 p-5 sm:p-6">
              <div className="flex items-center gap-2 text-sky-300">
                <Globe2 className="h-4 w-4" />
                <h2 className="text-base font-bold text-zinc-100">
                  Países, Idiomas, Décadas y Duración
                </h2>
              </div>
              <p className="mt-1 text-xs text-zinc-400">
                De dónde viene y qué formato tiene el cine que más disfrutas.
              </p>

              <div className="mt-4 space-y-4">
                {/* Países e Idiomas */}
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    Orígenes e idiomas destacados
                  </span>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {(weights?.favoriteCountries ?? []).map((c) => (
                      <span
                        key={`country-${c.id}`}
                        className="rounded-lg border border-sky-500/25 bg-sky-500/10 px-2.5 py-1 text-xs text-sky-200"
                      >
                        {c.name} · {c.avgRating.toFixed(1)}★ ({c.count})
                      </span>
                    ))}
                    {(weights?.favoriteLanguages ?? []).map((l) => (
                      <span
                        key={`lang-${l.id}`}
                        className="rounded-lg border border-indigo-500/25 bg-indigo-500/10 px-2.5 py-1 text-xs text-indigo-200"
                      >
                        Idioma: {l.name} · {l.avgRating.toFixed(1)}★
                      </span>
                    ))}
                    {(weights?.favoriteCountries.length ?? 0) === 0 &&
                      (weights?.favoriteLanguages.length ?? 0) === 0 && (
                        <span className="text-xs text-zinc-500">
                          En construcción a medida que califiques más obras.
                        </span>
                      )}
                  </div>
                </div>

                {/* Décadas */}
                {weights && weights.favoriteDecades.length > 0 && (
                  <div>
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                      Décadas favoritas
                    </span>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {weights.favoriteDecades.map((dec) => (
                        <div
                          key={dec.name}
                          className="rounded-xl border border-zinc-800 bg-zinc-950/70 px-3 py-1.5 text-xs"
                        >
                          <span className="font-bold text-amber-300">
                            {dec.name}
                          </span>
                          <span className="ml-1.5 text-zinc-400">
                            {dec.avgRating.toFixed(1)}★ ({dec.count})
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Duración por cubetas */}
                {weights?.runtimeBuckets && (
                  <div>
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                      Rendimiento según duración (películas)
                    </span>
                    <div className="mt-2 grid grid-cols-3 gap-2">
                      {weights.runtimeBuckets.map((rb) => {
                        const isPreferred =
                          weights.preferredRuntimeBucket === rb.bucket;
                        return (
                          <div
                            key={rb.bucket}
                            className={`rounded-xl border p-2.5 text-xs ${
                              isPreferred
                                ? "border-amber-400/45 bg-amber-400/10"
                                : "border-zinc-800 bg-zinc-950/60"
                            }`}
                          >
                            <div className="flex items-center gap-1 font-semibold text-zinc-200">
                              <Clock className="h-3 w-3 text-amber-300" />
                              <span className="truncate">
                                {rb.bucket === "short"
                                  ? "< 100 min"
                                  : rb.bucket === "medium"
                                    ? "100–135m"
                                    : "> 135 min"}
                              </span>
                            </div>
                            <p className="mt-1 text-[11px] text-zinc-400">
                              {rb.count > 0
                                ? `${rb.avgRating.toFixed(1)}★ (${rb.count})`
                                : "Sin datos"}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </section>
          </div>

          {/* Keywords castigadas detectadas con acción rápida para bloquear */}
          {weights && weights.dislikedKeywords.length > 0 && (
            <section className="rounded-3xl border border-rose-500/20 bg-zinc-900/40 p-5 sm:p-6">
              <div className="flex items-center gap-2 text-rose-300">
                <ThumbsDown className="h-4 w-4" />
                <h2 className="text-base font-bold text-zinc-100">
                  Tropos y Etiquetas asociadas a tus notas bajas (≤ 2.5★)
                </h2>
              </div>
              <p className="mt-1 text-xs text-zinc-400">
                Haz clic en cualquiera si deseas bloquearla por completo en tus
                futuras recomendaciones.
              </p>

              <div className="mt-3.5 flex flex-wrap gap-2">
                {weights.dislikedKeywords.map((kw) => {
                  const isBlocked = blockedKeywords.some(
                    (bk) => bk.toLowerCase() === kw.name.toLowerCase()
                  );
                  return (
                    <button
                      key={`dis-${kw.id}-${kw.name}`}
                      type="button"
                      onClick={() =>
                        isBlocked
                          ? removeBlockedKeyword(kw.name)
                          : addBlockedKeyword(kw.name)
                      }
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs transition ${
                        isBlocked
                          ? "border-rose-500 bg-rose-500/25 font-semibold text-rose-100"
                          : "border-zinc-800 bg-zinc-950/70 text-zinc-300 hover:border-rose-400/40 hover:text-rose-200"
                      }`}
                    >
                      <Ban className="h-3 w-3 text-rose-400" />
                      <span>{kw.name}</span>
                      <span className="text-[10px] text-zinc-500">
                        ({kw.avgRating.toFixed(1)}★)
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}
        </>
      )}

      {/* ===================================================================== */}
      {/* SECCIÓN EDITABLE: REGLAS PERSONALES, BLOQUEOS Y PLATAFORMAS COLOMBIA  */}
      {/* ===================================================================== */}
      <section className="space-y-6 rounded-3xl border border-zinc-800 bg-zinc-900/60 p-5 sm:p-7">
        <div className="flex flex-col justify-between gap-3 border-b border-zinc-800/80 pb-4 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-lg font-bold text-zinc-50 sm:text-xl">
              Tus Reglas Personales y Filtros Estrictos
            </h2>
            <p className="mt-0.5 text-xs text-zinc-400 sm:text-sm">
              Estas directrices mandan por encima del algoritmo en el modo
              &ldquo;Decide por mí&rdquo; y en tu explorador de Colombia.
            </p>
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={handleSavePreferences}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-400 px-4 py-2.5 text-xs font-bold text-zinc-950 transition hover:bg-amber-300 disabled:opacity-60"
          >
            {saving ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            Guardar preferencias
          </button>
        </div>

        {/* 1. Manifiesto / Reglas en lenguaje natural */}
        <div className="space-y-2.5">
          <label
            htmlFor="custom-taste-prompt"
            className="block text-sm font-semibold text-zinc-100"
          >
            1. Tu Manifiesto de Gustos Particulares
          </label>
          <p className="text-xs text-zinc-400">
            Escribe con total libertad qué te encanta, qué tipo de guiones o
            ritmos buscas, y qué cosas detestas en películas o series.
          </p>

          <textarea
            id="custom-taste-prompt"
            rows={4}
            value={customPrompt}
            onChange={(e) => {
              setCustomPrompt(e.target.value);
              setIsDirty(true);
            }}
            placeholder="Ej: Me gustan los guiones complejos, ciencia ficción seria, thrillers psicológicos oscuros, cine coreano y europeo. Detesto el humor bobo, los finales predecibles y las series eternas con relleno..."
            className="w-full rounded-2xl border border-zinc-800 bg-zinc-950/90 p-3.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-amber-400/60 focus:outline-none"
          />

          <div className="space-y-1.5 pt-1">
            <span className="text-[11px] font-medium text-zinc-500">
              Ideas rápidas para agregar con 1 toque:
            </span>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_RULE_SNIPPETS.map((snippet) => (
                <button
                  key={snippet}
                  type="button"
                  onClick={() => appendSnippetToPrompt(snippet)}
                  className="inline-flex items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-950/70 px-2.5 py-1 text-[11px] text-zinc-300 transition hover:border-amber-400/40 hover:text-amber-200"
                >
                  <Plus className="h-3 w-3 text-amber-300" />
                  <span className="line-clamp-1 text-left">{snippet}</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* 2. Bloqueo estricto de Géneros y Keywords */}
        <div className="grid gap-6 border-t border-zinc-800/80 pt-6 lg:grid-cols-2">
          {/* Géneros bloqueados */}
          <div className="space-y-3">
            <div>
              <h3 className="text-sm font-semibold text-zinc-100">
                2. Géneros Bloqueados ({blockedGenres.length})
              </h3>
              <p className="text-xs text-zinc-400">
                Los títulos de estos géneros nunca aparecerán en &ldquo;Decide
                por mí&rdquo;.
              </p>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {COMMON_TMDB_GENRES.map((genre) => {
                const active = blockedGenres.some(
                  (g) => g.toLowerCase() === genre.toLowerCase()
                );
                return (
                  <button
                    key={genre}
                    type="button"
                    onClick={() => toggleBlockedGenre(genre)}
                    className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                      active
                        ? "border-rose-500/60 bg-rose-500/20 text-rose-200"
                        : "border-zinc-800 bg-zinc-950/70 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                    }`}
                  >
                    {active && <Ban className="h-3 w-3 text-rose-400" />}
                    {genre}
                  </button>
                );
              })}
            </div>

            {/* Géneros personalizados extra si agregó alguno fuera de la lista común */}
            {blockedGenres.filter(
              (bg) =>
                !COMMON_TMDB_GENRES.some(
                  (cg) => cg.toLowerCase() === bg.toLowerCase()
                )
            ).length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {blockedGenres
                  .filter(
                    (bg) =>
                      !COMMON_TMDB_GENRES.some(
                        (cg) => cg.toLowerCase() === bg.toLowerCase()
                      )
                  )
                  .map((customG) => (
                    <span
                      key={customG}
                      className="inline-flex items-center gap-1 rounded-xl border border-rose-500/60 bg-rose-500/20 px-2.5 py-1 text-xs font-medium text-rose-200"
                    >
                      {customG}
                      <button
                        type="button"
                        onClick={() => toggleBlockedGenre(customG)}
                        className="text-rose-300 hover:text-white"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
              </div>
            )}

            <div className="flex gap-2">
              <input
                type="text"
                value={genreInput}
                onChange={(e) => setGenreInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addCustomBlockedGenre();
                  }
                }}
                placeholder="Otro género a bloquear..."
                className="flex-1 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-rose-400/60 focus:outline-none"
              />
              <button
                type="button"
                onClick={addCustomBlockedGenre}
                className="rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-semibold text-zinc-200 hover:border-rose-400/50 hover:text-rose-200"
              >
                Bloquear
              </button>
            </div>
          </div>

          {/* Keywords / Etiquetas bloqueadas */}
          <div className="space-y-3">
            <div>
              <h3 className="text-sm font-semibold text-zinc-100">
                3. Etiquetas / Keywords Bloqueadas ({blockedKeywords.length})
              </h3>
              <p className="text-xs text-zinc-400">
                Bloquea subtemas específicos de TMDB (ej. <code>slasher</code>,{" "}
                <code>superhero</code>, <code>musical</code>,{" "}
                <code>teen comedy</code>).
              </p>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={keywordInput}
                onChange={(e) => setKeywordInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addBlockedKeyword(keywordInput);
                    setKeywordInput("");
                  }
                }}
                placeholder="Escribe una etiqueta y presiona Enter..."
                className="flex-1 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-rose-400/60 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  addBlockedKeyword(keywordInput);
                  setKeywordInput("");
                }}
                className="rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-semibold text-zinc-200 hover:border-rose-400/50 hover:text-rose-200"
              >
                Agregar
              </button>
            </div>

            {blockedKeywords.length > 0 ? (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {blockedKeywords.map((kw) => (
                  <span
                    key={kw}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-1 text-xs font-medium text-rose-200"
                  >
                    <Ban className="h-3 w-3 text-rose-400" />
                    {kw}
                    <button
                      type="button"
                      onClick={() => removeBlockedKeyword(kw)}
                      className="ml-0.5 text-rose-300 hover:text-white"
                      aria-label={`Quitar ${kw}`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            ) : (
              <p className="rounded-xl border border-dashed border-zinc-800 p-3 text-xs text-zinc-500">
                No tienes etiquetas bloqueadas actualmente.
              </p>
            )}
          </div>
        </div>

        {/* 4. Tus Suscripciones Activas en Colombia */}
        <div className="space-y-3 border-t border-zinc-800/80 pt-6">
          <div className="flex items-center gap-2">
            <Tv className="h-4 w-4 text-amber-300" />
            <h3 className="text-sm font-semibold text-zinc-100">
              4. Tus Plataformas Activas en Colombia
            </h3>
          </div>
          <p className="text-xs text-zinc-400">
            Selecciona qué suscripciones tienes activas hoy para filtrar por
            defecto en toda la aplicación.
          </p>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
            {COLOMBIA_STREAMING_PLATFORMS.map((platform) => {
              const selected = activeProviders.includes(platform.id);
              const logo = getTmdbImageUrl(platform.logoPath, "w92");

              return (
                <button
                  key={platform.id}
                  type="button"
                  onClick={() => toggleProvider(platform.id)}
                  className={`flex items-center gap-3 rounded-2xl border p-3 text-left transition ${
                    selected
                      ? platform.activeRingClass
                      : "border-zinc-800 bg-zinc-950/60 text-zinc-500 opacity-65 hover:opacity-100"
                  }`}
                >
                  {logo && (
                    <Image
                      src={logo}
                      alt={platform.name}
                      width={32}
                      height={32}
                      className="h-8 w-8 shrink-0 rounded-lg object-cover"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-bold">
                      {platform.shortName}
                    </span>
                    <span className="block text-[10px] opacity-80">
                      {selected ? "Suscripción activa" : "Desactivada"}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>
    </main>
  );
}

function SignalProgressRow({
  signal,
  tone,
}: {
  signal: WeightedSignal;
  tone: "positive" | "negative";
}) {
  const pct = Math.min(100, Math.max(12, Math.abs(signal.score)));

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-zinc-200">{signal.name}</span>
        <span className="text-[11px] text-zinc-400">
          {signal.avgRating.toFixed(1)}★ · {signal.count}{" "}
          {signal.count === 1 ? "título" : "títulos"}
        </span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
        <div
          style={{ width: `${pct}%` }}
          className={`h-full rounded-full ${
            tone === "positive"
              ? "bg-gradient-to-r from-emerald-500 to-amber-400"
              : "bg-rose-500"
          }`}
        />
      </div>
    </div>
  );
}
