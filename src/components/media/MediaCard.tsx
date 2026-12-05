"use client";

import { Bookmark, Film, Repeat, Star, Tv } from "lucide-react";
import Image from "next/image";
import type { CatalogItemWithUserState } from "@/app/api/catalog/route";
import { ProviderBadge } from "@/components/media/ProviderBadge";
import {
  QuickRateActions,
  type LibrarySavedHandler,
} from "@/components/media/QuickRateActions";
import { DEFAULT_CO_PROVIDER_IDS, getTmdbImageUrl } from "@/lib/providers-co";

interface MediaCardProps {
  item: CatalogItemWithUserState;
  onSelect: (item: CatalogItemWithUserState) => void;
  onLibrarySaved?: LibrarySavedHandler;
  affinityPercent?: number;
}

export function MediaCard({
  item,
  onSelect,
  onLibrarySaved,
  affinityPercent,
}: MediaCardProps) {
  const posterUrl = getTmdbImageUrl(item.posterPath, "w500");
  const primaryCoProviders = item.coProviders.filter((p) =>
    DEFAULT_CO_PROVIDER_IDS.includes(p.providerId)
  );
  const resolvedAffinity =
    typeof affinityPercent === "number"
      ? affinityPercent
      : typeof item.affinityPercent === "number"
        ? item.affinityPercent
        : undefined;

  return (
    <article className="group relative flex flex-col overflow-hidden rounded-2xl border border-zinc-800/80 bg-zinc-900/50 transition hover:border-zinc-700 hover:bg-zinc-900/90">
      {/* Póster */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => onSelect(item)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onSelect(item);
          }
        }}
        className="relative aspect-[2/3] w-full cursor-pointer overflow-hidden bg-zinc-950"
      >
        {posterUrl ? (
          <Image
            src={posterUrl}
            alt={item.title}
            fill
            sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 20vw"
            className="object-cover transition duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center text-zinc-600">
            {item.mediaType === "movie" ? (
              <Film className="h-8 w-8" />
            ) : (
              <Tv className="h-8 w-8" />
            )}
            <span className="text-xs font-medium text-zinc-400">
              {item.title}
            </span>
          </div>
        )}

        {/* Badges superiores (Tipo + Afinidad o Nota personal) */}
        <div className="pointer-events-none absolute inset-x-1.5 top-1.5 flex items-start justify-between gap-1 sm:inset-x-2 sm:top-2">
          <span className="inline-flex shrink-0 items-center rounded-md bg-zinc-950/85 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-zinc-200 backdrop-blur">
            {item.mediaType === "movie" ? "Película" : "Serie"}
          </span>

          <div className="flex min-w-0 flex-col items-end gap-1">
            {typeof resolvedAffinity === "number" && (
              <span className="rounded-md bg-emerald-500/95 px-1.5 py-0.5 text-[10px] font-bold text-zinc-950 shadow sm:text-[11px]">
                {resolvedAffinity}% match
              </span>
            )}
            {item.libraryEntry?.userRating && (
              <span className="inline-flex items-center gap-0.5 rounded-md bg-amber-400/95 px-1.5 py-0.5 text-[10px] font-bold text-zinc-950 shadow sm:text-[11px]">
                <Star className="h-2.5 w-2.5 fill-zinc-950 sm:h-3 sm:w-3" />
                {item.libraryEntry.userRating.toFixed(1)}
              </span>
            )}
            {item.libraryEntry?.rewatchable && (
              <span className="inline-flex items-center gap-0.5 rounded-md bg-violet-500/90 px-1.5 py-0.5 text-[10px] font-semibold text-white shadow">
                <Repeat className="h-2.5 w-2.5" />
                Repetir
              </span>
            )}
            {item.libraryEntry?.status === "watchlist" && (
              <span className="inline-flex items-center gap-0.5 rounded-md bg-sky-500/90 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-950 shadow">
                <Bookmark className="h-2.5 w-2.5 fill-zinc-950" />
                <span className="hidden sm:inline">Watchlist</span>
              </span>
            )}
          </div>
        </div>

        {/* Gradiente inferior con plataformas activas en Colombia */}
        {primaryCoProviders.length > 0 && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-zinc-950 via-zinc-950/75 to-transparent p-2 pt-8">
            <div className="flex flex-wrap gap-1">
              {primaryCoProviders.slice(0, 3).map((provider) => (
                <ProviderBadge
                  key={provider.providerId}
                  provider={provider}
                  compact
                />
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Información + Acciones rápidas completas */}
      <div className="flex flex-1 flex-col justify-between p-3">
        <div>
          <button
            type="button"
            onClick={() => onSelect(item)}
            className="line-clamp-1 text-left text-sm font-semibold text-zinc-100 hover:text-amber-300"
          >
            {item.title}
          </button>
          <div className="mt-0.5 flex items-center gap-2 text-xs text-zinc-400">
            <span>{item.releaseYear ?? "—"}</span>
            {item.tmdbVoteAverage ? (
              <>
                <span>·</span>
                <span className="text-zinc-300">
                  TMDB {item.tmdbVoteAverage.toFixed(1)}
                </span>
              </>
            ) : null}
          </div>
        </div>

        {onLibrarySaved && (
          <QuickRateActions item={item} onLibrarySaved={onLibrarySaved} />
        )}
      </div>
    </article>
  );
}
