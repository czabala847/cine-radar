"use client";

import {
  AlertCircle,
  CheckCircle2,
  FileArchive,
  Film,
  Loader2,
  Sparkles,
  Square,
  Star,
  Upload,
  X,
} from "lucide-react";
import Image from "next/image";
import { useRef, useState } from "react";
import { ProviderBadge } from "@/components/media/ProviderBadge";
import {
  parseLetterboxdFileBuffer,
  type ParsedLetterboxdArchive,
} from "@/lib/letterboxd";
import type { SyncedPreviewItem } from "@/lib/letterboxd-sync";
import { getTmdbImageUrl } from "@/lib/providers-co";

interface LetterboxdImportModalProps {
  open: boolean;
  onClose: () => void;
  onImportCompleted: (detectedUsername?: string | null) => void;
}

type ImportScope = "all" | "watched_only" | "watchlist_only";

const BATCH_SIZE = 8;

export function LetterboxdImportModal({
  open,
  onClose,
  onImportCompleted,
}: LetterboxdImportModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [dragActive, setDragActive] = useState(false);
  const [parsingFile, setParsingFile] = useState(false);
  const [selectedFileName, setSelectedFileName] = useState<string | null>(null);
  const [parsedArchive, setParsedArchive] =
    useState<ParsedLetterboxdArchive | null>(null);
  const [scope, setScope] = useState<ImportScope>("all");
  const [usernameInput, setUsernameInput] = useState("");
  const [error, setError] = useState<string | null>(null);

  // Estado de progreso en vivo
  const [isSyncing, setIsSyncing] = useState(false);
  const [isFinished, setIsFinished] = useState(false);
  const [wasCancelled, setWasCancelled] = useState(false);
  const [totalToSync, setTotalToSync] = useState(0);
  const [processedCount, setProcessedCount] = useState(0);
  const [matchedCount, setMatchedCount] = useState(0);
  const [coStreamingCount, setCoStreamingCount] = useState(0);
  const [watchlistCoCount, setWatchlistCoCount] = useState(0);
  const [currentMovieLabel, setCurrentMovieLabel] = useState<string>("");
  const [recentSynced, setRecentSynced] = useState<SyncedPreviewItem[]>([]);
  const [unmatchedList, setUnmatchedList] = useState<
    { title: string; releaseYear: number | null }[]
  >([]);

  if (!open) return null;

  function resetState() {
    abortRef.current?.abort();
    setParsingFile(false);
    setSelectedFileName(null);
    setParsedArchive(null);
    setScope("all");
    setError(null);
    setIsSyncing(false);
    setIsFinished(false);
    setWasCancelled(false);
    setTotalToSync(0);
    setProcessedCount(0);
    setMatchedCount(0);
    setCoStreamingCount(0);
    setWatchlistCoCount(0);
    setCurrentMovieLabel("");
    setRecentSynced([]);
    setUnmatchedList([]);
  }

  function handleSafeClose() {
    if (isSyncing) {
      abortRef.current?.abort();
    }
    resetState();
    onClose();
  }

  async function handleFileSelected(file: File) {
    setError(null);
    setParsingFile(true);
    setIsFinished(false);
    setWasCancelled(false);

    try {
      const buffer = await file.arrayBuffer();
      const parsed = await parseLetterboxdFileBuffer(buffer, file.name);

      if (parsed.items.length === 0) {
        throw new Error(
          "No encontramos películas dentro del archivo. Asegúrate de subir el .zip exportado desde Letterboxd (Settings → Data → Export Your Data) o un .csv válido."
        );
      }

      setSelectedFileName(file.name);
      setParsedArchive(parsed);
      if (parsed.detectedUsername) {
        setUsernameInput(parsed.detectedUsername);
      }
    } catch (err) {
      setParsedArchive(null);
      setError(
        err instanceof Error
          ? err.message
          : "No pudimos leer el archivo de Letterboxd."
      );
    } finally {
      setParsingFile(false);
    }
  }

  function getFilteredItems() {
    if (!parsedArchive) return [];
    if (scope === "watched_only") {
      return parsedArchive.items.filter((i) => i.status === "watched");
    }
    if (scope === "watchlist_only") {
      return parsedArchive.items.filter((i) => i.status === "watchlist");
    }
    return parsedArchive.items;
  }

  async function startBatchSync() {
    const itemsToSync = getFilteredItems();
    if (itemsToSync.length === 0) return;

    const controller = new AbortController();
    abortRef.current = controller;

    setError(null);
    setIsSyncing(true);
    setIsFinished(false);
    setWasCancelled(false);
    setTotalToSync(itemsToSync.length);
    setProcessedCount(0);
    setMatchedCount(0);
    setCoStreamingCount(0);
    setWatchlistCoCount(0);
    setRecentSynced([]);
    setUnmatchedList([]);

    const cleanUser = usernameInput.trim() || parsedArchive?.detectedUsername || null;

    try {
      for (let offset = 0; offset < itemsToSync.length; offset += BATCH_SIZE) {
        if (controller.signal.aborted) {
          setWasCancelled(true);
          break;
        }

        const chunk = itemsToSync.slice(offset, offset + BATCH_SIZE);
        const firstInChunk = chunk[0];
        const lastInChunk = chunk[chunk.length - 1];
        setCurrentMovieLabel(
          chunk.length > 1
            ? `${firstInChunk.title} … ${lastInChunk.title}`
            : firstInChunk.title
        );

        const res = await fetch("/api/letterboxd/import", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            items: chunk,
            letterboxdUsername: offset === 0 ? cleanUser : undefined,
            isFinalBatch: offset + BATCH_SIZE >= itemsToSync.length,
          }),
          signal: controller.signal,
        });

        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Error sincronizando lote con TMDB.");
        }

        setProcessedCount((prev) => prev + (data.processed ?? chunk.length));
        setMatchedCount((prev) => prev + (data.matched ?? 0));
        setCoStreamingCount((prev) => prev + (data.availableInCo ?? 0));
        setWatchlistCoCount((prev) => prev + (data.watchlistAvailableInCo ?? 0));

        if (Array.isArray(data.unmatched) && data.unmatched.length > 0) {
          setUnmatchedList((prev) => [...prev, ...data.unmatched]);
        }

        if (Array.isArray(data.syncedItems) && data.syncedItems.length > 0) {
          setRecentSynced((prev) =>
            [...data.syncedItems.slice().reverse(), ...prev].slice(0, 8)
          );
        }
      }

      setIsFinished(true);
      onImportCompleted(cleanUser);
    } catch (err) {
      if (controller.signal.aborted) {
        setWasCancelled(true);
        setIsFinished(true);
        onImportCompleted(cleanUser);
      } else {
        setError(
          err instanceof Error
            ? err.message
            : "Se interrumpió la sincronización."
        );
      }
    } finally {
      setIsSyncing(false);
      setCurrentMovieLabel("");
    }
  }

  const filteredItemsCount = getFilteredItems().length;
  const progressPercent =
    totalToSync > 0 ? Math.min(100, Math.round((processedCount / totalToSync) * 100)) : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={() => {
        if (!isSyncing) handleSafeClose();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-3xl border border-zinc-800 bg-zinc-950 p-5 shadow-2xl sm:rounded-3xl sm:p-7"
      >
        {/* Encabezado */}
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-amber-400/15 text-amber-300 ring-1 ring-amber-400/30">
              <FileArchive className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold tracking-tight text-zinc-50 sm:text-xl">
                Importar historial de Letterboxd
              </h2>
              <p className="text-xs text-zinc-400">
                Sube tu <code>.zip</code> completo y cruzaremos tus películas con
                TMDB y el catálogo de streaming hoy en Colombia.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleSafeClose}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-zinc-900 text-zinc-400 ring-1 ring-zinc-800 transition hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <div className="mt-4 flex items-start gap-2.5 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs text-rose-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
        )}

        {/* Paso 1: Dropzone cuando aún no hay archivo cargado */}
        {!parsedArchive && (
          <div className="mt-5 space-y-4">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                const file = e.dataTransfer.files?.[0];
                if (file) handleFileSelected(file);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed p-8 text-center transition sm:p-10 ${
                dragActive
                  ? "border-amber-400 bg-amber-400/10"
                  : "border-zinc-800 bg-zinc-900/40 hover:border-zinc-700 hover:bg-zinc-900/70"
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".zip,.csv"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleFileSelected(file);
                }}
              />

              {parsingFile ? (
                <>
                  <Loader2 className="h-8 w-8 animate-spin text-amber-400" />
                  <p className="mt-3 text-sm font-medium text-zinc-200">
                    Descomprimiendo y unificando tus CSV de Letterboxd...
                  </p>
                </>
              ) : (
                <>
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-zinc-900 text-amber-300 ring-1 ring-zinc-800">
                    <Upload className="h-6 w-6" />
                  </div>
                  <p className="mt-3 text-sm font-semibold text-zinc-100">
                    Arrastra aquí tu archivo{" "}
                    <span className="text-amber-300">letterboxd-*.zip</span> o
                    toca para elegirlo
                  </p>
                  <p className="mt-1.5 max-w-md text-xs leading-relaxed text-zinc-400">
                    Lee automáticamente <code>watched.csv</code>,{" "}
                    <code>ratings.csv</code>, <code>diary.csv</code>,{" "}
                    <code>reviews.csv</code>, <code>likes/films.csv</code> y{" "}
                    <code>watchlist.csv</code> sin duplicar títulos.
                  </p>
                </>
              )}
            </div>

            <div className="rounded-2xl border border-zinc-800/80 bg-zinc-900/30 p-3.5 text-xs text-zinc-400">
              <span className="font-semibold text-zinc-200">
                ¿Dónde descargo el ZIP en Letterboxd?
              </span>{" "}
              En Letterboxd web entra a{" "}
              <span className="text-zinc-300">
                Settings → Data → Export Your Data
              </span>
              . Tarda 2 segundos en bajar y solo necesitas hacerlo una vez (luego
              usas el botón RSS de 1 clic).
            </div>
          </div>
        )}

        {/* Paso 2: Resumen previo antes de iniciar el emparejamiento */}
        {parsedArchive && !isSyncing && !isFinished && (
          <div className="mt-5 space-y-5">
            <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-medium text-amber-300">
                    Archivo listo: {selectedFileName}
                  </p>
                  <p className="mt-0.5 text-xs text-zinc-500">
                    Tablas leídas: {parsedArchive.detectedFiles.join(", ")}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={resetState}
                  className="rounded-lg border border-zinc-800 px-2.5 py-1 text-xs text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                >
                  Cambiar archivo
                </button>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-3">
                  <p className="text-[11px] text-zinc-500">Vistas</p>
                  <p className="mt-0.5 text-lg font-bold text-emerald-300">
                    {parsedArchive.stats.watchedCount}
                  </p>
                </div>
                <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-3">
                  <p className="text-[11px] text-zinc-500">Con estrellas ★</p>
                  <p className="mt-0.5 text-lg font-bold text-amber-300">
                    {parsedArchive.stats.ratedCount}
                  </p>
                </div>
                <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-3">
                  <p className="text-[11px] text-zinc-500">En Watchlist</p>
                  <p className="mt-0.5 text-lg font-bold text-sky-300">
                    {parsedArchive.stats.watchlistCount}
                  </p>
                </div>
                <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-3">
                  <p className="text-[11px] text-zinc-500">Favoritas / Rewatch</p>
                  <p className="mt-0.5 text-lg font-bold text-violet-300">
                    {parsedArchive.stats.rewatchCount}
                  </p>
                </div>
              </div>
            </div>

            {/* Alcance y Usuario RSS */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-zinc-300">
                  ¿Qué deseas importar?
                </label>
                <select
                  value={scope}
                  onChange={(e) => setScope(e.target.value as ImportScope)}
                  className="mt-1.5 w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2.5 text-xs text-zinc-100 focus:border-amber-400/60 focus:outline-none"
                >
                  <option value="all">
                    Todo ({parsedArchive.stats.totalUnique} películas: Vistas +
                    Watchlist)
                  </option>
                  <option value="watched_only">
                    Solo vistas y calificadas ({parsedArchive.stats.watchedCount})
                  </option>
                  <option value="watchlist_only">
                    Solo Watchlist ({parsedArchive.stats.watchlistCount})
                  </option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-300">
                  Tu usuario de Letterboxd (para futuro RSS 1-clic)
                </label>
                <input
                  type="text"
                  value={usernameInput}
                  onChange={(e) => setUsernameInput(e.target.value)}
                  placeholder="ej. carlos_cine"
                  className="mt-1.5 w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-amber-400/60 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-col-reverse justify-end gap-2 sm:flex-row">
              <button
                type="button"
                onClick={handleSafeClose}
                className="rounded-xl border border-zinc-800 px-4 py-2.5 text-xs font-medium text-zinc-300 hover:bg-zinc-900"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={filteredItemsCount === 0}
                onClick={startBatchSync}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-amber-400 px-5 py-2.5 text-xs font-bold text-zinc-950 transition hover:bg-amber-300 disabled:opacity-40"
              >
                <Sparkles className="h-4 w-4" />
                Emparejar {filteredItemsCount} películas con TMDB + Colombia
              </button>
            </div>
          </div>
        )}

        {/* Paso 3: Barra de Progreso en Vivo o Resumen Final */}
        {(isSyncing || isFinished) && (
          <div className="mt-5 space-y-5">
            <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-zinc-100">
                  {isSyncing
                    ? "Sincronizando metadatos, keywords y streaming en Colombia..."
                    : wasCancelled
                      ? "Importación pausada (progreso guardado en Neon)"
                      : "¡Importación completada con éxito!"}
                </span>
                <span className="font-mono font-bold text-amber-300">
                  {processedCount} / {totalToSync} ({progressPercent}%)
                </span>
              </div>

              {/* Barra de progreso */}
              <div className="mt-2.5 h-3 w-full overflow-hidden rounded-full bg-zinc-950 ring-1 ring-zinc-800">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-amber-400 via-amber-300 to-emerald-400 transition-all duration-300"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>

              {isSyncing && currentMovieLabel && (
                <p className="mt-2 flex items-center gap-2 truncate text-xs text-zinc-400">
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-amber-400" />
                  <span className="truncate">
                    Analizando: {currentMovieLabel}
                  </span>
                </p>
              )}

              {/* Contadores en tiempo real */}
              <div className="mt-4 grid grid-cols-3 gap-2.5">
                <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/80 p-3">
                  <p className="text-[11px] text-zinc-500">Emparejadas TMDB</p>
                  <p className="mt-0.5 text-base font-bold text-zinc-100 sm:text-lg">
                    {matchedCount}
                  </p>
                </div>
                <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3">
                  <p className="text-[11px] text-emerald-300/80">
                    Hoy en tus 4 apps CO
                  </p>
                  <p className="mt-0.5 text-base font-bold text-emerald-300 sm:text-lg">
                    {coStreamingCount}
                  </p>
                </div>
                <div className="rounded-xl border border-amber-400/25 bg-amber-400/10 p-3">
                  <p className="text-[11px] text-amber-200/80">
                    Watchlist hoy en CO
                  </p>
                  <p className="mt-0.5 text-base font-bold text-amber-300 sm:text-lg">
                    {watchlistCoCount}
                  </p>
                </div>
              </div>
            </div>

            {/* Tira en vivo de películas recién emparejadas */}
            {recentSynced.length > 0 && (
              <div>
                <p className="mb-2 text-xs font-medium text-zinc-400">
                  Últimas películas sincronizadas:
                </p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {recentSynced.slice(0, 4).map((item) => {
                    const poster = getTmdbImageUrl(item.posterPath, "w185");
                    return (
                      <div
                        key={`${item.mediaType}-${item.tmdbId}`}
                        className="flex items-center gap-2.5 rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-2"
                      >
                        <div className="relative h-12 w-8 shrink-0 overflow-hidden rounded-md bg-zinc-950">
                          {poster ? (
                            <Image
                              src={poster}
                              alt={item.title}
                              fill
                              sizes="48px"
                              className="object-cover"
                            />
                          ) : (
                            <Film className="m-auto h-4 w-4 text-zinc-600" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-semibold text-zinc-100">
                            {item.title}
                          </p>
                          <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-zinc-400">
                            <span>{item.releaseYear ?? "—"}</span>
                            {item.userRating && (
                              <span className="inline-flex items-center gap-0.5 text-amber-300">
                                <Star className="h-2.5 w-2.5 fill-amber-300" />
                                {item.userRating.toFixed(1)}
                              </span>
                            )}
                          </div>
                          {item.coProviders.length > 0 && (
                            <div className="mt-1 flex flex-wrap gap-1">
                              {item.coProviders.slice(0, 1).map((p) => (
                                <ProviderBadge
                                  key={p.providerId}
                                  provider={p}
                                  compact
                                />
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Películas no encontradas (si hubo alguna) */}
            {isFinished && unmatchedList.length > 0 && (
              <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-3.5 text-xs text-zinc-400">
                <p className="font-medium text-zinc-200">
                  {unmatchedList.length} título(s) no se encontraron
                  automáticamente en TMDB:
                </p>
                <p className="mt-1 text-zinc-500">
                  {unmatchedList
                    .slice(0, 10)
                    .map(
                      (u) =>
                        `${u.title}${u.releaseYear ? ` (${u.releaseYear})` : ""}`
                    )
                    .join(" · ")}
                  {unmatchedList.length > 10
                    ? ` y ${unmatchedList.length - 10} más.`
                    : ""}
                </p>
              </div>
            )}

            {/* Botones de control */}
            <div className="flex justify-end gap-2">
              {isSyncing ? (
                <button
                  type="button"
                  onClick={() => abortRef.current?.abort()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/25"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                  Detener aquí (conservar lo importado)
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleSafeClose}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-xs font-bold text-zinc-950 transition hover:bg-emerald-400"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  Ver mi biblioteca actualizada
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
