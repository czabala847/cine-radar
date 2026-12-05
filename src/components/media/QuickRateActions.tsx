"use client";

import {
  Bookmark,
  Check,
  EyeOff,
  Loader2,
  Repeat,
  Star,
  X,
} from "lucide-react";
import { useState } from "react";
import type { CatalogItemWithUserState } from "@/app/api/catalog/route";
import type { LibraryStatus, MediaItem } from "@/db/schema";

export type LibrarySavedHandler = (
  tmdbId: number,
  mediaType: "movie" | "tv",
  updated: CatalogItemWithUserState["libraryEntry"],
  coProviders?: MediaItem["coProviders"]
) => void;

interface QuickRateActionsProps {
  item: CatalogItemWithUserState;
  onLibrarySaved: LibrarySavedHandler;
}

export function QuickRateActions({
  item,
  onLibrarySaved,
}: QuickRateActionsProps) {
  const [busy, setBusy] = useState(false);
  const [showStarPicker, setShowStarPicker] = useState(false);

  const entry = item.libraryEntry;
  const status = entry?.status ?? null;
  const rating = entry?.userRating ?? null;
  const rewatchable = entry?.rewatchable ?? false;

  async function persistState(
    nextStatus: LibraryStatus,
    overrides?: { userRating?: number | null; rewatchable?: boolean }
  ) {
    setBusy(true);
    try {
      const res = await fetch("/api/library", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tmdbId: item.tmdbId,
          mediaType: item.mediaType,
          status: nextStatus,
          ...(overrides?.userRating !== undefined
            ? { userRating: overrides.userRating }
            : {}),
          ...(overrides?.rewatchable !== undefined
            ? { rewatchable: overrides.rewatchable }
            : {}),
        }),
      });
      const data = await res.json();
      if (res.ok && data.entry) {
        onLibrarySaved(
          item.tmdbId,
          item.mediaType,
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
      setBusy(false);
    }
  }

  async function removeEntry() {
    setBusy(true);
    try {
      const res = await fetch(
        `/api/library?tmdbId=${item.tmdbId}&mediaType=${item.mediaType}`,
        { method: "DELETE" }
      );
      if (res.ok) {
        setShowStarPicker(false);
        onLibrarySaved(item.tmdbId, item.mediaType, null);
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleWatched() {
    if (status === "watched") {
      await removeEntry();
      return;
    }
    await persistState("watched");
    setShowStarPicker(true);
  }

  async function handleToggleWatchlist() {
    if (status === "watchlist") {
      await removeEntry();
      return;
    }
    setShowStarPicker(false);
    await persistState("watchlist", { rewatchable: false });
  }

  async function handleToggleRewatchable() {
    const nextRewatch = !rewatchable;
    await persistState("watched", { rewatchable: nextRewatch });
  }

  async function handleToggleDismissed() {
    if (status === "dismissed") {
      await removeEntry();
      return;
    }
    setShowStarPicker(false);
    await persistState("dismissed", {
      rewatchable: false,
      userRating: null,
    });
  }

  async function handleSelectRating(nextRating: number | null) {
    await persistState("watched", { userRating: nextRating });
    setShowStarPicker(false);
  }

  return (
    <div className="mt-2.5 border-t border-zinc-800/70 pt-2">
      {/* Selector desplegable rápido de estrellas (0.5 a 5.0) */}
      {showStarPicker && (
        <div className="mb-2 flex items-center justify-between gap-1 rounded-xl border border-amber-400/30 bg-zinc-950 px-2 py-1.5">
          <div className="flex items-center gap-0.5">
            {[1, 2, 3, 4, 5].map((starIdx) => {
              const halfVal = starIdx - 0.5;
              const fullVal = starIdx;
              const isFull = rating !== null && rating >= fullVal;
              const isHalf = rating !== null && !isFull && rating >= halfVal;

              return (
                <div key={starIdx} className="relative h-5 w-5">
                  <Star
                    className={`h-5 w-5 transition ${
                      isFull ? "fill-amber-400 text-amber-400" : "text-zinc-700"
                    }`}
                  />
                  {isHalf && (
                    <div className="pointer-events-none absolute inset-y-0 left-0 w-1/2 overflow-hidden">
                      <Star className="h-5 w-5 fill-amber-400 text-amber-400" />
                    </div>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleSelectRating(halfVal)}
                    title={`${halfVal} ★`}
                    aria-label={`Calificar ${halfVal} estrellas`}
                    className="absolute inset-y-0 left-0 w-1/2 cursor-pointer"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleSelectRating(fullVal)}
                    title={`${fullVal} ★`}
                    aria-label={`Calificar ${fullVal} estrellas`}
                    className="absolute inset-y-0 right-0 w-1/2 cursor-pointer"
                  />
                </div>
              );
            })}
          </div>

          <div className="flex items-center gap-1">
            {rating !== null && (
              <button
                type="button"
                disabled={busy}
                onClick={() => handleSelectRating(null)}
                title="Quitar nota"
                className="rounded p-0.5 text-[10px] text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
              >
                Borrar
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowStarPicker(false)}
              title="Cerrar selector de estrellas"
              className="rounded p-0.5 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Barra compacta de 5 acciones rápidas (5 columnas simétricas en cualquier ancho) */}
      <div className="grid grid-cols-5 gap-1">
        {/* 1. Marcar vista */}
        <button
          type="button"
          disabled={busy}
          onClick={handleToggleWatched}
          title={status === "watched" ? "Quitar de vistas" : "Marcar como vista"}
          className={`flex min-w-0 items-center justify-center gap-0.5 rounded-lg py-1.5 text-[10px] font-medium transition ${
            status === "watched"
              ? "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40"
              : "bg-zinc-800/60 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
          }`}
        >
          {busy ? (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
          ) : (
            <Check className="h-3.5 w-3.5 shrink-0" />
          )}
        </button>

        {/* 2. Calificar estrellas rápido (0.5 a 5.0) */}
        <button
          type="button"
          disabled={busy}
          onClick={() => setShowStarPicker((v) => !v)}
          title="Calificar de 0.5 a 5.0 estrellas"
          className={`flex min-w-0 items-center justify-center gap-0.5 rounded-lg py-1.5 text-[10px] font-semibold transition ${
            rating !== null || showStarPicker
              ? "bg-amber-400/20 text-amber-300 ring-1 ring-amber-400/40"
              : "bg-zinc-800/60 text-zinc-400 hover:bg-zinc-800 hover:text-amber-300"
          }`}
        >
          <Star
            className={`h-3 w-3 shrink-0 ${
              rating !== null ? "fill-amber-300" : ""
            }`}
          />
          {rating !== null && (
            <span className="leading-none">{rating.toFixed(1)}</span>
          )}
        </button>

        {/* 3. Guardar en Watchlist */}
        <button
          type="button"
          disabled={busy}
          onClick={handleToggleWatchlist}
          title={
            status === "watchlist"
              ? "Quitar de Watchlist"
              : "Guardar en Watchlist"
          }
          className={`flex min-w-0 items-center justify-center rounded-lg py-1.5 text-[11px] font-medium transition ${
            status === "watchlist"
              ? "bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/40"
              : "bg-zinc-800/60 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
          }`}
        >
          <Bookmark className="h-3.5 w-3.5 shrink-0" />
        </button>

        {/* 4. Marcar "Para repetir" */}
        <button
          type="button"
          disabled={busy}
          onClick={handleToggleRewatchable}
          title={
            rewatchable
              ? "Quitar marca 'Para repetir'"
              : "Marcar 'Para volver a ver'"
          }
          className={`flex min-w-0 items-center justify-center rounded-lg py-1.5 text-[11px] transition ${
            rewatchable
              ? "bg-violet-500/25 text-violet-300 ring-1 ring-violet-400/45"
              : "bg-zinc-800/60 text-zinc-400 hover:bg-zinc-800 hover:text-violet-300"
          }`}
        >
          <Repeat className="h-3.5 w-3.5 shrink-0" />
        </button>

        {/* 5. Descartar ("No me interesa") */}
        <button
          type="button"
          disabled={busy}
          onClick={handleToggleDismissed}
          title={
            status === "dismissed"
              ? "Quitar descarte"
              : "No me interesa (descartar)"
          }
          className={`flex min-w-0 items-center justify-center rounded-lg py-1.5 text-[11px] transition ${
            status === "dismissed"
              ? "bg-rose-500/20 text-rose-300 ring-1 ring-rose-500/40"
              : "bg-zinc-800/60 text-zinc-400 hover:bg-zinc-800 hover:text-rose-300"
          }`}
        >
          <EyeOff className="h-3.5 w-3.5 shrink-0" />
        </button>
      </div>
    </div>
  );
}
