import { and, desc, eq, inArray } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { getDb, isDatabaseConfigured } from "@/db";
import {
  mediaItems,
  userLibrary,
  type CoProviderEntry,
  type MediaItem,
  type MediaType,
  type NamedEntity,
  type TasteProfile,
  type UserLibraryEntry,
} from "@/db/schema";
import { requireApiAccess, safeApiError } from "@/lib/api-guard";
import { DEFAULT_CO_PROVIDER_IDS } from "@/lib/providers-co";
import {
  getOrComputeTasteProfile,
  scoreMediaAffinity,
} from "@/lib/taste-engine";
import {
  discoverColombiaStreaming,
  getOrSyncMediaDetails,
  mapGenreIdsToEntities,
  searchUnifiedTmdb,
  TMDB_GENRE_MAP_ES,
  type TmdbCatalogSummary,
} from "@/lib/tmdb";

export type CatalogSortOption =
  | "affinity.desc"
  | "popularity.desc"
  | "vote_average.desc"
  | "primary_release_date.desc";

export interface CatalogItemWithUserState extends TmdbCatalogSummary {
  coProviders: CoProviderEntry[];
  runtimeMinutes: number | null;
  numberOfSeasons: number | null;
  directorsOrCreators: { id: number; name: string }[];
  affinityPercent?: number | null;
  affinityReasons?: string[];
  isBlocked?: boolean;
  libraryEntry: {
    status: UserLibraryEntry["status"];
    userRating: number | null;
    rewatchable: boolean;
    personalNotes: string | null;
  } | null;
}

const PROVIDERS_TTL_MS = 1000 * 60 * 60 * 24;

export type QuickGenreFilterSlug =
  | "all"
  | "thriller"
  | "scifi"
  | "drama"
  | "crime"
  | "comedy"
  | "action"
  | "animation"
  | "horror"
  | "documentary"
  | "romance";

const QUICK_GENRE_TMDB_IDS: Record<
  Exclude<QuickGenreFilterSlug, "all">,
  { movie: string; tv: string }
> = {
  thriller: { movie: "53|9648", tv: "9648|80" },
  scifi: { movie: "878", tv: "10765" },
  drama: { movie: "18", tv: "18" },
  crime: { movie: "80", tv: "80" },
  comedy: { movie: "35", tv: "35" },
  action: { movie: "28|12", tv: "10759" },
  animation: { movie: "16", tv: "16" },
  horror: { movie: "27", tv: "9648" },
  documentary: { movie: "99", tv: "99" },
  romance: { movie: "10749", tv: "10749" },
};

function resolveQuickGenreWithIds(
  slugRaw: string | null
): { movie?: string; tv?: string } {
  if (!slugRaw || slugRaw === "all") return {};
  const entry =
    QUICK_GENRE_TMDB_IDS[slugRaw as Exclude<QuickGenreFilterSlug, "all">];
  return entry ?? {};
}

function resolveBlockedGenreIds(blockedGenres: string[]): string | undefined {
  if (!blockedGenres || blockedGenres.length === 0) return undefined;
  const normSet = new Set(
    blockedGenres.map((g) =>
      g
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .trim()
    )
  );
  const ids: number[] = [];

  for (const [idStr, label] of Object.entries(TMDB_GENRE_MAP_ES)) {
    const clean = label
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim();
    if (normSet.has(clean)) {
      ids.push(Number(idStr));
    }
  }

  return ids.length > 0 ? ids.join(",") : undefined;
}

async function attachDatabaseAndAffinityState(
  summaries: TmdbCatalogSummary[],
  profile: TasteProfile | null,
  hydrateMissingProvidersCount = 0
): Promise<CatalogItemWithUserState[]> {
  if (summaries.length === 0) return [];

  const cachedByKey = new Map<
    string,
    {
      coProviders: CoProviderEntry[];
      runtimeMinutes: number | null;
      numberOfSeasons: number | null;
      genres: NamedEntity[];
      keywords: NamedEntity[];
      directorsOrCreators: { id: number; name: string }[];
      originCountries: string[];
      libraryEntry: CatalogItemWithUserState["libraryEntry"];
    }
  >();

  if (isDatabaseConfigured()) {
    const db = getDb();
    const tmdbIds = Array.from(new Set(summaries.map((s) => s.tmdbId)));
    const rows = await db.query.mediaItems.findMany({
      where: inArray(mediaItems.tmdbId, tmdbIds),
      with: { libraryEntry: true },
    });

    for (const row of rows) {
      cachedByKey.set(`${row.mediaType}:${row.tmdbId}`, {
        coProviders: row.coProviders ?? [],
        runtimeMinutes: row.runtimeMinutes,
        numberOfSeasons: row.numberOfSeasons,
        genres: row.genres ?? [],
        keywords: row.keywords ?? [],
        directorsOrCreators: row.directorsOrCreators ?? [],
        originCountries: row.originCountries ?? [],
        libraryEntry: row.libraryEntry
          ? {
              status: row.libraryEntry.status,
              userRating: row.libraryEntry.userRating,
              rewatchable: row.libraryEntry.rewatchable,
              personalNotes: row.libraryEntry.personalNotes,
            }
          : null,
      });
    }
  }

  // Hidratamos en paralelo los primeros N títulos que aún no tengan proveedores/keywords CO en caché
  if (hydrateMissingProvidersCount > 0) {
    const missing = summaries
      .filter((s) => !cachedByKey.has(`${s.mediaType}:${s.tmdbId}`))
      .slice(0, hydrateMissingProvidersCount);

    if (missing.length > 0) {
      const hydrated = await Promise.allSettled(
        missing.map((m) => getOrSyncMediaDetails(m.tmdbId, m.mediaType))
      );

      for (const result of hydrated) {
        if (result.status === "fulfilled") {
          const item = result.value.item;
          const key = `${item.mediaType}:${item.tmdbId}`;
          const prev = cachedByKey.get(key);
          cachedByKey.set(key, {
            coProviders: item.coProviders ?? [],
            runtimeMinutes: item.runtimeMinutes ?? null,
            numberOfSeasons: item.numberOfSeasons ?? null,
            genres: item.genres ?? [],
            keywords: item.keywords ?? [],
            directorsOrCreators: item.directorsOrCreators ?? [],
            originCountries: item.originCountries ?? [],
            libraryEntry: prev?.libraryEntry ?? null,
          });
        }
      }
    }
  }

  return summaries.map((summary) => {
    const hit = cachedByKey.get(`${summary.mediaType}:${summary.tmdbId}`);
    const genres = hit?.genres?.length
      ? hit.genres
      : mapGenreIdsToEntities(summary.genreIds);

    const affinity = scoreMediaAffinity(
      {
        genres,
        keywords: hit?.keywords ?? [],
        directorsOrCreators: hit?.directorsOrCreators ?? [],
        originCountries: hit?.originCountries?.length
          ? hit.originCountries
          : summary.originCountries,
        originalLanguage: summary.originalLanguage,
        releaseYear: summary.releaseYear,
        runtimeMinutes: hit?.runtimeMinutes ?? null,
        tmdbVoteAverage: summary.tmdbVoteAverage,
        overview: summary.overview,
      },
      profile
    );

    return {
      ...summary,
      coProviders: hit?.coProviders ?? [],
      runtimeMinutes: hit?.runtimeMinutes ?? null,
      numberOfSeasons: hit?.numberOfSeasons ?? null,
      directorsOrCreators: hit?.directorsOrCreators ?? [],
      affinityPercent: affinity.affinityPercent,
      affinityReasons: affinity.matchedReasons,
      isBlocked: affinity.isBlocked,
      libraryEntry: hit?.libraryEntry ?? null,
    };
  });
}

export async function GET(request: NextRequest) {
  const denied = await requireApiAccess(request, { bucket: "read" });
  if (denied) return denied;

  const { searchParams } = request.nextUrl;
  const mode = searchParams.get("mode") ?? "discover";

  try {
    const profile = await getOrComputeTasteProfile();

    if (mode === "detail") {
      const tmdbId = Number.parseInt(searchParams.get("tmdbId") ?? "", 10);
      const mediaType = searchParams.get("mediaType") as MediaType | null;

      if (
        !Number.isFinite(tmdbId) ||
        (mediaType !== "movie" && mediaType !== "tv")
      ) {
        return NextResponse.json(
          {
            error:
              "Parámetros tmdbId y mediaType ('movie' | 'tv') requeridos.",
          },
          { status: 400 }
        );
      }

      const details = await getOrSyncMediaDetails(tmdbId, mediaType, {
        includeLiveExtras: true,
      });

      let libraryEntry: CatalogItemWithUserState["libraryEntry"] = null;
      if (isDatabaseConfigured()) {
        const db = getDb();
        const row = await db.query.mediaItems.findFirst({
          where: and(
            eq(mediaItems.tmdbId, tmdbId),
            eq(mediaItems.mediaType, mediaType)
          ),
          with: { libraryEntry: true },
        });

        if (row?.libraryEntry) {
          libraryEntry = {
            status: row.libraryEntry.status,
            userRating: row.libraryEntry.userRating,
            rewatchable: row.libraryEntry.rewatchable,
            personalNotes: row.libraryEntry.personalNotes,
          };
        }
      }

      const affinity = scoreMediaAffinity(details.item, profile);

      return NextResponse.json({
        item: details.item,
        trailerYoutubeKey: details.trailerYoutubeKey,
        justWatchCoLink: details.justWatchCoLink,
        libraryEntry,
        affinity,
      });
    }

    if (mode === "watchlist-co") {
      if (!isDatabaseConfigured()) {
        return NextResponse.json({
          results: [],
          totalWatchlistCount: 0,
          availableInCoCount: 0,
          activeProviders: DEFAULT_CO_PROVIDER_IDS,
        });
      }

      const providersRaw = searchParams.get("providers");
      const parsedProviders = providersRaw
        ? providersRaw
            .split(",")
            .map((n) => Number.parseInt(n.trim(), 10))
            .filter((n) => DEFAULT_CO_PROVIDER_IDS.includes(n))
        : [];
      const activeProviders =
        parsedProviders.length > 0
          ? parsedProviders
          : profile.activeProviders?.length
            ? profile.activeProviders
            : DEFAULT_CO_PROVIDER_IDS;

      const forceRefresh = searchParams.get("refresh") === "true";
      const typeParam = searchParams.get("type") ?? "all";

      const db = getDb();
      const watchlistRows = await db.query.userLibrary.findMany({
        where: eq(userLibrary.status, "watchlist"),
        with: { mediaItem: true },
        orderBy: [desc(userLibrary.updatedAt)],
      });

      const validRows = watchlistRows.filter((r) => {
        if (!r.mediaItem) return false;
        if (typeParam === "movie" || typeParam === "tv") {
          return r.mediaItem.mediaType === typeParam;
        }
        return true;
      });

      // Refrescamos proveedores CO de los ítems vencidos (>24h) o cuando el usuario pulsa "Actualizar CO"
      const staleRows = validRows
        .filter(
          (r) =>
            forceRefresh ||
            !r.mediaItem.providersUpdatedAt ||
            Date.now() - new Date(r.mediaItem.providersUpdatedAt).getTime() >
              PROVIDERS_TTL_MS
        )
        .slice(0, forceRefresh ? 16 : 8);

      if (staleRows.length > 0) {
        const synced = await Promise.allSettled(
          staleRows.map((r) =>
            getOrSyncMediaDetails(r.mediaItem.tmdbId, r.mediaItem.mediaType, {
              forceRefreshProviders: true,
            })
          )
        );

        synced.forEach((res, idx) => {
          if (res.status === "fulfilled" && "id" in res.value.item) {
            staleRows[idx].mediaItem = res.value.item as MediaItem;
          }
        });
      }

      const availableItems: CatalogItemWithUserState[] = [];

      for (const row of validRows) {
        const m = row.mediaItem;
        const matchingCo = (m.coProviders ?? []).filter((p) =>
          activeProviders.includes(p.providerId)
        );
        if (matchingCo.length === 0) continue;

        const affinity = scoreMediaAffinity(m, profile);

        availableItems.push({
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
          affinityPercent: affinity.affinityPercent,
          affinityReasons: affinity.matchedReasons,
          isBlocked: affinity.isBlocked,
          libraryEntry: {
            status: row.status,
            userRating: row.userRating,
            rewatchable: row.rewatchable,
            personalNotes: row.personalNotes,
          },
        });
      }

      availableItems.sort(
        (a, b) =>
          (b.affinityPercent ?? 0) - (a.affinityPercent ?? 0) ||
          (b.tmdbVoteAverage ?? 0) - (a.tmdbVoteAverage ?? 0)
      );

      return NextResponse.json({
        results: availableItems,
        totalWatchlistCount: validRows.length,
        availableInCoCount: availableItems.length,
        activeProviders,
      });
    }

    if (mode === "search") {
      const query = (searchParams.get("q") ?? "").trim().slice(0, 120);
      const typeParam = searchParams.get("type") ?? "all";
      const page = Math.min(
        50,
        Math.max(
          1,
          Number.parseInt(searchParams.get("page") ?? "1", 10) || 1
        )
      );
      const mediaFilter: "all" | MediaType =
        typeParam === "movie" || typeParam === "tv" ? typeParam : "all";

      const { results, totalResults } = await searchUnifiedTmdb(
        query,
        mediaFilter,
        page
      );
      // Hidratamos proveedores CO en los primeros 10 resultados para mostrar de inmediato dónde verlos en Colombia
      const enriched = await attachDatabaseAndAffinityState(
        results,
        profile,
        10
      );

      return NextResponse.json({
        results: enriched,
        totalResults,
      });
    }

    // mode === "discover" -> Catálogo streaming activo en Colombia (CO)
    const typeParam = searchParams.get("type") ?? "all";
    const providersRaw = searchParams.get("providers");
    const providerIds = providersRaw
      ? providersRaw
          .split(",")
          .map((n) => Number.parseInt(n.trim(), 10))
          .filter((n) => Number.isFinite(n))
      : profile.activeProviders?.length
        ? profile.activeProviders
        : DEFAULT_CO_PROVIDER_IDS;

    const effectiveProviders =
      providerIds.length > 0 ? providerIds : DEFAULT_CO_PROVIDER_IDS;

    const sortRaw = searchParams.get("sort");
    const requestedSort: CatalogSortOption =
      sortRaw === "affinity.desc" ||
      sortRaw === "vote_average.desc" ||
      sortRaw === "primary_release_date.desc"
        ? sortRaw
        : "popularity.desc";

    const tmdbSortBy =
      requestedSort === "vote_average.desc" ||
      requestedSort === "primary_release_date.desc"
        ? requestedSort
        : "popularity.desc";

    const withoutGenres = resolveBlockedGenreIds(profile.blockedGenres ?? []);
    const withGenreIds = resolveQuickGenreWithIds(searchParams.get("genre"));
    const rawMaxRuntime = Number.parseInt(
      searchParams.get("maxRuntime") ?? "",
      10
    );
    const movieMaxRuntime =
      Number.isFinite(rawMaxRuntime) && rawMaxRuntime > 0
        ? rawMaxRuntime
        : undefined;
    const tvMaxRuntime =
      movieMaxRuntime !== undefined
        ? Math.min(60, Math.round(movieMaxRuntime / 2))
        : undefined;

    const hideWatched = searchParams.get("hideWatched") !== "false";
    const page = Math.min(
      50,
      Math.max(
        1,
        Number.parseInt(searchParams.get("page") ?? "1", 10) || 1
      )
    );

    let combinedSummaries: TmdbCatalogSummary[] = [];
    let hasMore = false;

    if (requestedSort === "affinity.desc") {
      // Para ordenar por % de afinidad contigo combinamos lo popular + lo mejor valorado en CO
      if (typeParam === "movie" || typeParam === "tv") {
        const targetWithGenres =
          typeParam === "movie" ? withGenreIds.movie : withGenreIds.tv;
        const targetMaxRuntime =
          typeParam === "movie" ? movieMaxRuntime : tvMaxRuntime;

        const [popRes, topRes] = await Promise.all([
          discoverColombiaStreaming({
            mediaType: typeParam,
            providerIds: effectiveProviders,
            maxRuntimeMinutes: targetMaxRuntime,
            withGenres: targetWithGenres,
            withoutGenres,
            sortBy: "popularity.desc",
            minVoteCount: targetWithGenres ? 35 : 60,
            page,
          }),
          discoverColombiaStreaming({
            mediaType: typeParam,
            providerIds: effectiveProviders,
            maxRuntimeMinutes: targetMaxRuntime,
            withGenres: targetWithGenres,
            withoutGenres,
            sortBy: "vote_average.desc",
            minVoteCount: targetWithGenres ? 80 : 150,
            page,
          }),
        ]);

        hasMore = page < Math.max(popRes.totalPages, topRes.totalPages);

        const seen = new Set<string>();
        for (const item of [...popRes.results, ...topRes.results]) {
          const key = `${item.mediaType}:${item.tmdbId}`;
          if (!seen.has(key)) {
            seen.add(key);
            combinedSummaries.push(item);
          }
        }
        combinedSummaries = combinedSummaries.slice(0, 32);
      } else {
        const [moviesPop, tvPop, moviesTop, tvTop] = await Promise.all([
          discoverColombiaStreaming({
            mediaType: "movie",
            providerIds: effectiveProviders,
            maxRuntimeMinutes: movieMaxRuntime,
            withGenres: withGenreIds.movie,
            withoutGenres,
            sortBy: "popularity.desc",
            minVoteCount: withGenreIds.movie ? 35 : 60,
            page,
          }),
          discoverColombiaStreaming({
            mediaType: "tv",
            providerIds: effectiveProviders,
            maxRuntimeMinutes: tvMaxRuntime,
            withGenres: withGenreIds.tv,
            withoutGenres,
            sortBy: "popularity.desc",
            minVoteCount: withGenreIds.tv ? 30 : 60,
            page,
          }),
          discoverColombiaStreaming({
            mediaType: "movie",
            providerIds: effectiveProviders,
            maxRuntimeMinutes: movieMaxRuntime,
            withGenres: withGenreIds.movie,
            withoutGenres,
            sortBy: "vote_average.desc",
            minVoteCount: withGenreIds.movie ? 80 : 160,
            page,
          }),
          discoverColombiaStreaming({
            mediaType: "tv",
            providerIds: effectiveProviders,
            maxRuntimeMinutes: tvMaxRuntime,
            withGenres: withGenreIds.tv,
            withoutGenres,
            sortBy: "vote_average.desc",
            minVoteCount: withGenreIds.tv ? 70 : 120,
            page,
          }),
        ]);

        hasMore =
          page <
          Math.max(
            moviesPop.totalPages,
            tvPop.totalPages,
            moviesTop.totalPages,
            tvTop.totalPages
          );

        const seen = new Set<string>();
        const merged = [
          ...moviesPop.results.slice(0, 12),
          ...tvPop.results.slice(0, 12),
          ...moviesTop.results.slice(0, 10),
          ...tvTop.results.slice(0, 10),
        ];
        for (const item of merged) {
          const key = `${item.mediaType}:${item.tmdbId}`;
          if (!seen.has(key)) {
            seen.add(key);
            combinedSummaries.push(item);
          }
        }
        combinedSummaries = combinedSummaries.slice(0, 34);
      }
    } else if (typeParam === "movie" || typeParam === "tv") {
      const targetWithGenres =
        typeParam === "movie" ? withGenreIds.movie : withGenreIds.tv;
      const targetMaxRuntime =
        typeParam === "movie" ? movieMaxRuntime : tvMaxRuntime;

      const discovered = await discoverColombiaStreaming({
        mediaType: typeParam,
        providerIds: effectiveProviders,
        maxRuntimeMinutes: targetMaxRuntime,
        withGenres: targetWithGenres,
        withoutGenres,
        sortBy: tmdbSortBy,
        minVoteCount: targetWithGenres ? 35 : 60,
        page,
      });
      hasMore = page < discovered.totalPages;
      combinedSummaries = discovered.results;
    } else {
      const [moviesRes, tvRes] = await Promise.all([
        discoverColombiaStreaming({
          mediaType: "movie",
          providerIds: effectiveProviders,
          maxRuntimeMinutes: movieMaxRuntime,
          withGenres: withGenreIds.movie,
          withoutGenres,
          sortBy: tmdbSortBy,
          minVoteCount: withGenreIds.movie ? 35 : 60,
          page,
        }),
        discoverColombiaStreaming({
          mediaType: "tv",
          providerIds: effectiveProviders,
          maxRuntimeMinutes: tvMaxRuntime,
          withGenres: withGenreIds.tv,
          withoutGenres,
          sortBy: tmdbSortBy,
          minVoteCount: withGenreIds.tv ? 30 : 60,
          page,
        }),
      ]);

      hasMore = page < Math.max(moviesRes.totalPages, tvRes.totalPages);

      const maxLen = Math.max(moviesRes.results.length, tvRes.results.length);
      for (let i = 0; i < maxLen; i++) {
        if (moviesRes.results[i]) combinedSummaries.push(moviesRes.results[i]);
        if (tvRes.results[i]) combinedSummaries.push(tvRes.results[i]);
      }
      combinedSummaries = combinedSummaries.slice(0, 24);
    }

    const hydrateCount = requestedSort === "affinity.desc" ? 20 : 16;
    const enriched = await attachDatabaseAndAffinityState(
      combinedSummaries,
      profile,
      hydrateCount
    );

    let filtered = enriched.filter((item) => !item.isBlocked);

    if (hideWatched) {
      filtered = filtered.filter(
        (item) =>
          item.libraryEntry?.status !== "watched" &&
          item.libraryEntry?.status !== "dismissed"
      );
    }

    if (requestedSort === "affinity.desc") {
      filtered.sort(
        (a, b) =>
          (b.affinityPercent ?? -1) - (a.affinityPercent ?? -1) ||
          (b.tmdbVoteAverage ?? 0) - (a.tmdbVoteAverage ?? 0)
      );
      filtered = filtered.slice(0, 25);
    }

    const hasTasteWeights = Boolean(
      profile.computedWeights && profile.computedWeights.totalRated > 0
    );

    return NextResponse.json({
      results: filtered,
      region: "CO",
      activeProviders: effectiveProviders,
      hasTasteWeights,
      page,
      hasMore,
    });
  } catch (err) {
    return safeApiError(err, "Error consultando el catálogo de Colombia.");
  }
}
