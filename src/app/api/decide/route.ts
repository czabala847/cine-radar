import { inArray } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import type { CatalogItemWithUserState } from "@/app/api/catalog/route";
import { getDb, isDatabaseConfigured } from "@/db";
import {
  mediaItems,
  type MediaItem,
  type MediaType,
} from "@/db/schema";
import {
  curateTopThreePicks,
  extractMoodSignals,
  scoreCandidateMoodBonus,
  type DecideCandidate,
  type DecideTimeSlot,
} from "@/lib/ai-curator";
import { requireApiAccess, safeApiError } from "@/lib/api-guard";
import { DEFAULT_CO_PROVIDER_IDS } from "@/lib/providers-co";
import {
  getOrComputeTasteProfile,
  scoreMediaAffinity,
  type LibraryEntryWithMedia,
} from "@/lib/taste-engine";
import {
  discoverColombiaStreaming,
  getOrSyncMediaDetails,
  mapGenreIdsToEntities,
  TMDB_GENRE_MAP_ES,
  type TmdbCatalogSummary,
} from "@/lib/tmdb";

export interface DecideWinnerItem {
  rank: 1 | 2 | 3;
  badgeLabel: string;
  whyForYou: string;
  aiGenerated: boolean;
  affinityPercent: number;
  matchedReasons: string[];
  inWatchlist: boolean;
  catalogItem: CatalogItemWithUserState;
}

export interface DecideApiResponse {
  picks: DecideWinnerItem[];
  curatorHeadline: string;
  usedGemini: boolean;
  totalCandidatesEvaluated: number;
  activeProviders: number[];
}

interface DecideRequestPayload {
  mediaFilter?: "all" | "movie" | "tv";
  timeSlot?: DecideTimeSlot;
  providers?: number[];
  moodPrompt?: string;
  excludeKeys?: string[];
}

const PROVIDERS_TTL_MS = 1000 * 60 * 60 * 24;

function normalizeKeyText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function resolveBlockedGenreIds(blockedGenres: string[]): string | undefined {
  if (!blockedGenres || blockedGenres.length === 0) return undefined;
  const normSet = new Set(blockedGenres.map(normalizeKeyText));
  const ids: number[] = [];

  for (const [idStr, label] of Object.entries(TMDB_GENRE_MAP_ES)) {
    if (normSet.has(normalizeKeyText(label))) {
      ids.push(Number(idStr));
    }
  }

  return ids.length > 0 ? ids.join(",") : undefined;
}

function passesTimeSlot(
  item: {
    mediaType: MediaType;
    runtimeMinutes: number | null;
    numberOfSeasons: number | null;
  },
  timeSlot: DecideTimeSlot
): boolean {
  if (timeSlot === "any") return true;

  if (timeSlot === "short_series") {
    if (item.mediaType !== "tv") return false;
    if (item.numberOfSeasons !== null && item.numberOfSeasons > 2) return false;
    return true;
  }

  if (timeSlot === "under_100") {
    if (item.mediaType === "movie") {
      return item.runtimeMinutes !== null && item.runtimeMinutes <= 102;
    }
    return item.runtimeMinutes === null || item.runtimeMinutes <= 45;
  }

  if (timeSlot === "under_120") {
    if (item.mediaType === "movie") {
      return item.runtimeMinutes !== null && item.runtimeMinutes <= 122;
    }
    return item.runtimeMinutes === null || item.runtimeMinutes <= 60;
  }

  return true;
}

const MAX_MOOD_PROMPT_LENGTH = 400;
const MAX_EXCLUDE_KEYS = 300;

export async function POST(request: NextRequest) {
  const denied = await requireApiAccess(request, { bucket: "decide" });
  if (denied) return denied;

  try {
    const body = (await request.json().catch(() => ({}))) as DecideRequestPayload;

    const timeSlot: DecideTimeSlot =
      body.timeSlot === "under_100" ||
      body.timeSlot === "under_120" ||
      body.timeSlot === "short_series"
        ? body.timeSlot
        : "any";

    const requestedType =
      body.mediaFilter === "movie" || body.mediaFilter === "tv"
        ? body.mediaFilter
        : "all";

    // Si elige "Serie corta", forzamos búsqueda en TV
    const effectiveMediaFilter: "all" | "movie" | "tv" =
      timeSlot === "short_series" ? "tv" : requestedType;

    const moodPrompt =
      typeof body.moodPrompt === "string"
        ? body.moodPrompt.trim().slice(0, MAX_MOOD_PROMPT_LENGTH)
        : "";
    const clientExcludeSet = new Set(
      Array.isArray(body.excludeKeys)
        ? body.excludeKeys
            .filter((k): k is string => typeof k === "string")
            .slice(0, MAX_EXCLUDE_KEYS)
        : []
    );

    const profile = await getOrComputeTasteProfile();

    const validProviders = Array.isArray(body.providers)
      ? body.providers
          .map((n) => Number(n))
          .filter((n) => DEFAULT_CO_PROVIDER_IDS.includes(n))
      : [];

    const selectedProviders =
      validProviders.length > 0
        ? Array.from(new Set(validProviders))
        : profile.activeProviders?.length
          ? profile.activeProviders
          : DEFAULT_CO_PROVIDER_IDS;

    // 1. Cargar toda la biblioteca personal para excluir ESTRICTAMENTE vistas y descartadas
    const strictExcludedKeys = new Set<string>(clientExcludeSet);
    const strictExcludedTitleYear = new Set<string>();
    const watchlistEntries: LibraryEntryWithMedia[] = [];
    const topAnchors: string[] = [];

    if (isDatabaseConfigured()) {
      const db = getDb();
      const allLibraryRows = await db.query.userLibrary.findMany({
        with: { mediaItem: true },
      });

      const ratedHigh: LibraryEntryWithMedia[] = [];

      for (const row of allLibraryRows) {
        if (!row.mediaItem) continue;
        const key = `${row.mediaItem.mediaType}:${row.mediaItem.tmdbId}`;

        if (row.status === "watched" || row.status === "dismissed") {
          strictExcludedKeys.add(key);
          strictExcludedTitleYear.add(
            `${row.mediaItem.mediaType}:${normalizeKeyText(row.mediaItem.title)}:${row.mediaItem.releaseYear ?? ""}`
          );

          if (
            row.status === "watched" &&
            ((typeof row.userRating === "number" && row.userRating >= 4.5) ||
              row.rewatchable)
          ) {
            ratedHigh.push(row as LibraryEntryWithMedia);
          }
        } else if (row.status === "watchlist" && !clientExcludeSet.has(key)) {
          if (
            effectiveMediaFilter === "all" ||
            row.mediaItem.mediaType === effectiveMediaFilter
          ) {
            watchlistEntries.push(row as LibraryEntryWithMedia);
          }
        }
      }

      ratedHigh
        .sort((a, b) => (b.userRating ?? 4.2) - (a.userRating ?? 4.2))
        .slice(0, 6)
        .forEach((r) => {
          topAnchors.push(
            `${r.mediaItem.title}${r.userRating ? ` (${r.userRating}★)` : ""}`
          );
        });
    }

    // Refrescamos proveedores CO de hasta 6 ítems de Watchlist cuyos datos estén vencidos (>24h)
    const staleWatchlist = watchlistEntries
      .filter(
        (w) =>
          !w.mediaItem.providersUpdatedAt ||
          Date.now() - new Date(w.mediaItem.providersUpdatedAt).getTime() >
            PROVIDERS_TTL_MS
      )
      .slice(0, 6);

    if (staleWatchlist.length > 0) {
      const refreshed = await Promise.allSettled(
        staleWatchlist.map((w) =>
          getOrSyncMediaDetails(w.mediaItem.tmdbId, w.mediaItem.mediaType, {
            forceRefreshProviders: true,
          })
        )
      );

      refreshed.forEach((res, idx) => {
        if (res.status === "fulfilled" && "id" in res.value.item) {
          staleWatchlist[idx].mediaItem = res.value.item as MediaItem;
        }
      });
    }

    // 2. Descubrir candidatos vivos hoy en Colombia (TMDB watch_region=CO)
    const withoutGenres = resolveBlockedGenreIds(profile.blockedGenres ?? []);
    const moodHints = extractMoodSignals(moodPrompt);

    const favMovieGenreIds = (profile.computedWeights?.favoriteGenres ?? [])
      .map((g) => Number(g.id))
      .filter((id) => Number.isFinite(id) && id > 0 && id < 10759)
      .slice(0, 2);

    const favTvGenreIds = (profile.computedWeights?.favoriteGenres ?? [])
      .map((g) => Number(g.id))
      .filter((id) => Number.isFinite(id) && id > 0)
      .slice(0, 2);

    const targetMovieGenres =
      moodHints.movieGenreIds.length > 0
        ? moodHints.movieGenreIds.join("|")
        : favMovieGenreIds.length > 0
          ? favMovieGenreIds.join("|")
          : undefined;

    const targetTvGenres =
      moodHints.tvGenreIds.length > 0
        ? moodHints.tvGenreIds.join("|")
        : favTvGenreIds.length > 0
          ? favTvGenreIds.join("|")
          : undefined;

    const movieMaxRuntime =
      timeSlot === "under_100"
        ? 100
        : timeSlot === "under_120"
          ? 120
          : undefined;

    const tvMaxRuntime =
      timeSlot === "under_100"
        ? 45
        : timeSlot === "under_120"
          ? 60
          : undefined;

    const discoverTasks: Promise<{ results: TmdbCatalogSummary[] }>[] = [];

    if (effectiveMediaFilter === "all" || effectiveMediaFilter === "movie") {
      discoverTasks.push(
        discoverColombiaStreaming({
          mediaType: "movie",
          providerIds: selectedProviders,
          maxRuntimeMinutes: movieMaxRuntime,
          withoutGenres,
          sortBy: "popularity.desc",
          page: 1,
        }),
        discoverColombiaStreaming({
          mediaType: "movie",
          providerIds: selectedProviders,
          maxRuntimeMinutes: movieMaxRuntime,
          withoutGenres,
          sortBy: "vote_average.desc",
          minVoteCount: 180,
          page: 1,
        })
      );

      if (targetMovieGenres) {
        discoverTasks.push(
          discoverColombiaStreaming({
            mediaType: "movie",
            providerIds: selectedProviders,
            maxRuntimeMinutes: movieMaxRuntime,
            withGenres: targetMovieGenres,
            withoutGenres,
            sortBy: "popularity.desc",
            minVoteCount: 45,
            page: 1,
          })
        );
      } else {
        discoverTasks.push(
          discoverColombiaStreaming({
            mediaType: "movie",
            providerIds: selectedProviders,
            maxRuntimeMinutes: movieMaxRuntime,
            withoutGenres,
            sortBy: "popularity.desc",
            page: 2,
          })
        );
      }
    }

    if (effectiveMediaFilter === "all" || effectiveMediaFilter === "tv") {
      discoverTasks.push(
        discoverColombiaStreaming({
          mediaType: "tv",
          providerIds: selectedProviders,
          maxRuntimeMinutes: tvMaxRuntime,
          withoutGenres,
          sortBy: "popularity.desc",
          page: 1,
        }),
        discoverColombiaStreaming({
          mediaType: "tv",
          providerIds: selectedProviders,
          maxRuntimeMinutes: tvMaxRuntime,
          withoutGenres,
          sortBy: "vote_average.desc",
          minVoteCount: 140,
          page: 1,
        })
      );

      if (targetTvGenres) {
        discoverTasks.push(
          discoverColombiaStreaming({
            mediaType: "tv",
            providerIds: selectedProviders,
            maxRuntimeMinutes: tvMaxRuntime,
            withGenres: targetTvGenres,
            withoutGenres,
            sortBy: "popularity.desc",
            minVoteCount: 40,
            page: 1,
          })
        );
      }
    }

    const discoveredBatches = await Promise.allSettled(discoverTasks);
    const rawSummariesMap = new Map<string, TmdbCatalogSummary>();

    for (const batch of discoveredBatches) {
      if (batch.status !== "fulfilled") continue;
      for (const item of batch.value.results) {
        const key = `${item.mediaType}:${item.tmdbId}`;
        const titleYearKey = `${item.mediaType}:${normalizeKeyText(item.title)}:${item.releaseYear ?? ""}`;
        if (
          strictExcludedKeys.has(key) ||
          strictExcludedTitleYear.has(titleYearKey)
        ) {
          continue;
        }
        if (!rawSummariesMap.has(key)) {
          rawSummariesMap.set(key, item);
        }
      }
    }

    // 3. Consultar caché en Neon `media_items` para todos los candidatos descubiertos
    const cachedItemsMap = new Map<string, MediaItem>();
    for (const w of watchlistEntries) {
      cachedItemsMap.set(`${w.mediaItem.mediaType}:${w.mediaItem.tmdbId}`, w.mediaItem);
    }

    if (isDatabaseConfigured() && rawSummariesMap.size > 0) {
      const db = getDb();
      const tmdbIds = Array.from(
        new Set(Array.from(rawSummariesMap.values()).map((s) => s.tmdbId))
      );
      const cachedRows = await db.query.mediaItems.findMany({
        where: inArray(mediaItems.tmdbId, tmdbIds),
      });
      for (const row of cachedRows) {
        cachedItemsMap.set(`${row.mediaType}:${row.tmdbId}`, row);
      }
    }

    // Pre-puntuación rápida para priorizar qué títulos no cacheados hidratar en profundidad
    const watchlistKeySet = new Set(
      watchlistEntries.map((w) => `${w.mediaItem.mediaType}:${w.mediaItem.tmdbId}`)
    );

    const preScoredSummaries = Array.from(rawSummariesMap.values())
      .map((s) => {
        const key = `${s.mediaType}:${s.tmdbId}`;
        const cached = cachedItemsMap.get(key);
        const genres = cached?.genres?.length
          ? cached.genres
          : mapGenreIdsToEntities(s.genreIds);

        const affinity = scoreMediaAffinity(
          {
            genres,
            keywords: cached?.keywords ?? [],
            directorsOrCreators: cached?.directorsOrCreators ?? [],
            originCountries: cached?.originCountries?.length
              ? cached.originCountries
              : s.originCountries,
            originalLanguage: s.originalLanguage,
            releaseYear: s.releaseYear,
            runtimeMinutes: cached?.runtimeMinutes ?? null,
            tmdbVoteAverage: s.tmdbVoteAverage,
            overview: s.overview,
          },
          profile
        );

        const mood = scoreCandidateMoodBonus(
          {
            mediaType: s.mediaType,
            title: s.title,
            overview: s.overview,
            genres,
            keywords: cached?.keywords ?? [],
            originCountries: s.originCountries,
            originalLanguage: s.originalLanguage,
          },
          moodPrompt,
          profile.customTastePrompt
        );

        const baseAffinity =
          affinity.affinityPercent ??
          Math.round(58 + ((s.tmdbVoteAverage ?? 6.8) - 6.8) * 6);

        return {
          key,
          summary: s,
          isBlocked: affinity.isBlocked,
          preScore:
            baseAffinity +
            mood.bonus +
            (watchlistKeySet.has(key) ? 6 : 0),
        };
      })
      .filter((item) => !item.isBlocked)
      .sort((a, b) => b.preScore - a.preScore);

    // Hidratamos los mejores candidatos que aún no tengan detalles/proveedores CO frescos en caché
    const toHydrate = preScoredSummaries
      .filter(({ key }) => {
        const cached = cachedItemsMap.get(key);
        if (!cached || !cached.providersUpdatedAt) return true;
        return (
          Date.now() - new Date(cached.providersUpdatedAt).getTime() >
          PROVIDERS_TTL_MS
        );
      })
      .slice(0, 16);

    if (toHydrate.length > 0) {
      const hydrated = await Promise.allSettled(
        toHydrate.map(({ summary }) =>
          getOrSyncMediaDetails(summary.tmdbId, summary.mediaType)
        )
      );

      hydrated.forEach((res) => {
        if (res.status === "fulfilled") {
          const item = res.value.item;
          cachedItemsMap.set(
            `${item.mediaType}:${item.tmdbId}`,
            item as MediaItem
          );
        }
      });
    }

    // 4. Construir pool final verificado (Watchlist disponible hoy en CO + Descubiertos en CO)
    const candidateKeysToEvaluate = new Set<string>();
    for (const w of watchlistEntries) {
      candidateKeysToEvaluate.add(
        `${w.mediaItem.mediaType}:${w.mediaItem.tmdbId}`
      );
    }
    for (const p of preScoredSummaries.slice(0, 28)) {
      candidateKeysToEvaluate.add(p.key);
    }

    const verifiedCandidates: DecideCandidate[] = [];
    const watchlistNotesMap = new Map<string, string | null>(
      watchlistEntries.map((w) => [
        `${w.mediaItem.mediaType}:${w.mediaItem.tmdbId}`,
        w.personalNotes,
      ])
    );

    for (const key of candidateKeysToEvaluate) {
      if (strictExcludedKeys.has(key)) continue;

      const hydrated = cachedItemsMap.get(key);
      if (!hydrated) continue;

      const titleYearKey = `${hydrated.mediaType}:${normalizeKeyText(hydrated.title)}:${hydrated.releaseYear ?? ""}`;
      if (strictExcludedTitleYear.has(titleYearKey)) continue;

      // Debe estar disponible HOY en al menos una de las plataformas seleccionadas de Colombia
      const matchingCoProviders = (hydrated.coProviders ?? []).filter((p) =>
        selectedProviders.includes(p.providerId)
      );
      if (matchingCoProviders.length === 0) continue;

      // Debe cumplir estrictamente la restricción de tiempo / formato
      if (!passesTimeSlot(hydrated, timeSlot)) continue;

      const affinity = scoreMediaAffinity(hydrated, profile);
      if (affinity.isBlocked) continue;

      const mood = scoreCandidateMoodBonus(
        {
          mediaType: hydrated.mediaType,
          title: hydrated.title,
          overview: hydrated.overview,
          genres: hydrated.genres ?? [],
          keywords: hydrated.keywords ?? [],
          originCountries: hydrated.originCountries ?? [],
          originalLanguage: hydrated.originalLanguage,
        },
        moodPrompt,
        profile.customTastePrompt
      );

      const inWatchlist = watchlistKeySet.has(key);
      const baseAffinity =
        affinity.affinityPercent ??
        Math.round(
          Math.max(
            45,
            Math.min(94, 62 + ((hydrated.tmdbVoteAverage ?? 7.0) - 6.8) * 8)
          )
        );

      const finalAffinityPercent = Math.min(
        99,
        Math.round(baseAffinity + Math.min(8, mood.bonus * 0.4) + (inWatchlist ? 3 : 0))
      );

      const reasons = [...affinity.matchedReasons];
      if (mood.moodMatches.length > 0) {
        reasons.unshift(`Conecta con tu antojo: ${mood.moodMatches.join(", ")}`);
      }

      verifiedCandidates.push({
        candidateKey: key,
        tmdbId: hydrated.tmdbId,
        mediaType: hydrated.mediaType,
        title: hydrated.title,
        originalTitle: hydrated.originalTitle,
        releaseYear: hydrated.releaseYear,
        runtimeMinutes: hydrated.runtimeMinutes,
        numberOfSeasons: hydrated.numberOfSeasons,
        overview: hydrated.overview,
        posterPath: hydrated.posterPath,
        backdropPath: hydrated.backdropPath,
        originalLanguage: hydrated.originalLanguage,
        originCountries: hydrated.originCountries ?? [],
        genres: hydrated.genres ?? [],
        keywords: hydrated.keywords ?? [],
        directorsOrCreators: hydrated.directorsOrCreators ?? [],
        tmdbVoteAverage: hydrated.tmdbVoteAverage,
        tmdbVoteCount: hydrated.tmdbVoteCount,
        coProviders: hydrated.coProviders ?? [],
        inWatchlist,
        affinityPercent: finalAffinityPercent,
        matchedReasons: reasons,
        moodBonus: mood.bonus,
        finalScore: baseAffinity + mood.bonus + (inWatchlist ? 5 : 0),
      });
    }

    verifiedCandidates.sort(
      (a, b) =>
        b.finalScore - a.finalScore ||
        (b.tmdbVoteAverage ?? 0) - (a.tmdbVoteAverage ?? 0)
    );

    const curated = await curateTopThreePicks({
      candidates: verifiedCandidates,
      profile,
      topAnchors,
      moodPrompt,
      timeSlot,
    });

    const picks: DecideWinnerItem[] = curated.picks.map((pick) => {
      const c = pick.candidate;
      const catalogItem: CatalogItemWithUserState = {
        tmdbId: c.tmdbId,
        mediaType: c.mediaType,
        title: c.title,
        originalTitle: c.originalTitle,
        releaseYear: c.releaseYear,
        overview: c.overview,
        posterPath: c.posterPath,
        backdropPath: c.backdropPath,
        originalLanguage: c.originalLanguage,
        originCountries: c.originCountries,
        genreIds: c.genres.map((g) => g.id),
        tmdbVoteAverage: c.tmdbVoteAverage,
        tmdbVoteCount: c.tmdbVoteCount,
        coProviders: c.coProviders,
        runtimeMinutes: c.runtimeMinutes,
        numberOfSeasons: c.numberOfSeasons,
        directorsOrCreators: c.directorsOrCreators,
        affinityPercent: c.affinityPercent,
        affinityReasons: c.matchedReasons,
        libraryEntry: c.inWatchlist
          ? {
              status: "watchlist",
              userRating: null,
              rewatchable: false,
              personalNotes: watchlistNotesMap.get(c.candidateKey) ?? null,
            }
          : null,
      };

      return {
        rank: pick.rank,
        badgeLabel: pick.badgeLabel,
        whyForYou: pick.whyForYou,
        aiGenerated: pick.aiGenerated,
        affinityPercent: c.affinityPercent,
        matchedReasons: c.matchedReasons,
        inWatchlist: c.inWatchlist,
        catalogItem,
      };
    });

    const responsePayload: DecideApiResponse = {
      picks,
      curatorHeadline: curated.curatorHeadline,
      usedGemini: curated.usedGemini,
      totalCandidatesEvaluated: verifiedCandidates.length,
      activeProviders: selectedProviders,
    };

    return NextResponse.json(responsePayload);
  } catch (err) {
    return safeApiError(err, "Error ejecutando el motor 'Decide por mí'.");
  }
}
