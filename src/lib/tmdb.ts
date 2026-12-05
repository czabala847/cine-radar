import { and, eq } from "drizzle-orm";
import { getDb, isDatabaseConfigured } from "@/db";
import {
  mediaItems,
  type CastMember,
  type CoProviderEntry,
  type MediaItem,
  type MediaType,
  type NamedEntity,
} from "@/db/schema";
import { DEFAULT_CO_PROVIDER_IDS, getCoPlatformById } from "@/lib/providers-co";

const TMDB_BASE_URL = "https://api.themoviedb.org/3";
const PROVIDERS_TTL_MS = 1000 * 60 * 60 * 24; // 24 horas para refrescar disponibilidad CO

export const TMDB_GENRE_MAP_ES: Record<number, string> = {
  28: "Acción",
  12: "Aventura",
  16: "Animación",
  35: "Comedia",
  80: "Crimen",
  99: "Documental",
  18: "Drama",
  10751: "Familia",
  14: "Fantasía",
  36: "Historia",
  27: "Terror",
  10402: "Música",
  9648: "Misterio",
  10749: "Romance",
  878: "Ciencia ficción",
  10770: "Película de TV",
  53: "Suspenso",
  10752: "Bélica",
  37: "Western",
  10759: "Acción y Aventura",
  10762: "Infantil",
  10763: "Noticias",
  10764: "Reality",
  10765: "Sci-Fi y Fantasía",
  10766: "Telenovela",
  10767: "Talk Show",
  10768: "Guerra y Política",
};

export function mapGenreIdsToEntities(genreIds: number[]): NamedEntity[] {
  return genreIds
    .map((id) => {
      const name = TMDB_GENRE_MAP_ES[id];
      return name ? { id, name } : null;
    })
    .filter((g): g is NamedEntity => g !== null);
}

export interface TmdbCatalogSummary {
  tmdbId: number;
  mediaType: MediaType;
  title: string;
  originalTitle: string | null;
  releaseYear: number | null;
  overview: string | null;
  posterPath: string | null;
  backdropPath: string | null;
  originalLanguage: string | null;
  originCountries: string[];
  genreIds: number[];
  tmdbVoteAverage: number | null;
  tmdbVoteCount: number | null;
}

export interface EnrichedMediaDetails {
  item: MediaItem | Omit<MediaItem, "id" | "createdAt" | "updatedAt">;
  trailerYoutubeKey: string | null;
  justWatchCoLink: string | null;
}

function getTmdbAuth(): { headers: Record<string, string>; apiKeyParam?: string } {
  const raw = process.env.TMDB_API_KEY?.trim();
  if (!raw) {
    throw new Error(
      "TMDB_API_KEY no está configurada en .env.local. Agrega tu Token de acceso de lectura de TMDB."
    );
  }

  if (raw.startsWith("eyJ")) {
    return {
      headers: {
        Authorization: `Bearer ${raw}`,
        Accept: "application/json",
      },
    };
  }

  return {
    headers: { Accept: "application/json" },
    apiKeyParam: raw,
  };
}

async function tmdbFetch<T>(
  endpoint: string,
  params: Record<string, string | number | boolean | undefined> = {},
  revalidateSeconds = 3600
): Promise<T> {
  const { headers, apiKeyParam } = getTmdbAuth();
  const url = new URL(`${TMDB_BASE_URL}${endpoint}`);

  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") {
      url.searchParams.set(key, String(value));
    }
  }

  if (apiKeyParam) {
    url.searchParams.set("api_key", apiKeyParam);
  }

  const res = await fetch(url.toString(), {
    headers,
    next: { revalidate: revalidateSeconds },
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`TMDB error ${res.status} en ${endpoint}: ${body.slice(0, 180)}`);
  }

  return (await res.json()) as T;
}

function extractYear(dateStr?: string | null): number | null {
  if (!dateStr || dateStr.length < 4) return null;
  const year = Number.parseInt(dateStr.slice(0, 4), 10);
  return Number.isFinite(year) ? year : null;
}

interface RawSearchOrDiscoverItem {
  id: number;
  media_type?: string;
  title?: string;
  name?: string;
  original_title?: string;
  original_name?: string;
  release_date?: string;
  first_air_date?: string;
  overview?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  original_language?: string;
  origin_country?: string[];
  genre_ids?: number[];
  vote_average?: number;
  vote_count?: number;
}

function normalizeSummary(
  raw: RawSearchOrDiscoverItem,
  forcedType?: MediaType
): TmdbCatalogSummary | null {
  const resolvedType =
    forcedType ??
    (raw.media_type === "movie" || raw.media_type === "tv"
      ? raw.media_type
      : undefined);

  if (!resolvedType) return null;

  const title = (resolvedType === "movie" ? raw.title : raw.name)?.trim();
  if (!title) return null;

  return {
    tmdbId: raw.id,
    mediaType: resolvedType,
    title,
    originalTitle:
      (resolvedType === "movie" ? raw.original_title : raw.original_name) ?? null,
    releaseYear: extractYear(
      resolvedType === "movie" ? raw.release_date : raw.first_air_date
    ),
    overview: raw.overview?.trim() || null,
    posterPath: raw.poster_path ?? null,
    backdropPath: raw.backdrop_path ?? null,
    originalLanguage: raw.original_language ?? null,
    originCountries: raw.origin_country ?? [],
    genreIds: raw.genre_ids ?? [],
    tmdbVoteAverage:
      typeof raw.vote_average === "number" ? Number(raw.vote_average.toFixed(1)) : null,
    tmdbVoteCount: raw.vote_count ?? null,
  };
}

/**
 * Buscador unificado de Películas y Series en español (es-CO)
 */
export async function searchUnifiedTmdb(
  query: string,
  mediaFilter: "all" | MediaType = "all",
  page = 1
): Promise<{ results: TmdbCatalogSummary[]; totalResults: number }> {
  const trimmed = query.trim();
  if (!trimmed) return { results: [], totalResults: 0 };

  const endpoint =
    mediaFilter === "movie"
      ? "/search/movie"
      : mediaFilter === "tv"
        ? "/search/tv"
        : "/search/multi";

  const data = await tmdbFetch<{
    results: RawSearchOrDiscoverItem[];
    total_results: number;
  }>(
    endpoint,
    {
      query: trimmed,
      language: "es-CO",
      include_adult: false,
      page,
    },
    900
  );

  const forcedType = mediaFilter === "all" ? undefined : mediaFilter;
  const results = (data.results ?? [])
    .map((item) => normalizeSummary(item, forcedType))
    .filter((item): item is TmdbCatalogSummary => item !== null);

  return {
    results,
    totalResults: data.total_results ?? results.length,
  };
}

/**
 * Emparejador preciso por título + año (ideal para importación de Letterboxd CSV/RSS)
 */
export async function matchMovieOnTmdb(
  title: string,
  releaseYear?: number | null
): Promise<TmdbCatalogSummary | null> {
  const cleanTitle = title.trim();
  if (!cleanTitle) return null;

  const trySearch = async (yearParam?: number) => {
    const data = await tmdbFetch<{ results: RawSearchOrDiscoverItem[] }>(
      "/search/movie",
      {
        query: cleanTitle,
        primary_release_year: yearParam,
        language: "es-CO",
        include_adult: false,
      },
      86400
    );
    return (data.results ?? [])
      .map((r) => normalizeSummary(r, "movie"))
      .filter((r): r is TmdbCatalogSummary => r !== null);
  };

  if (releaseYear) {
    const exactYearHits = await trySearch(releaseYear);
    if (exactYearHits.length > 0) return exactYearHits[0];
  }

  const broadHits = await trySearch(undefined);
  if (broadHits.length === 0) return null;

  if (releaseYear) {
    const closeMatch = broadHits.find(
      (item) =>
        item.releaseYear !== null && Math.abs(item.releaseYear - releaseYear) <= 1
    );
    if (closeMatch) return closeMatch;
  }

  return broadHits[0];
}

interface RawDetailedResponse {
  id: number;
  title?: string;
  name?: string;
  original_title?: string;
  original_name?: string;
  release_date?: string;
  first_air_date?: string;
  runtime?: number | null;
  episode_run_time?: number[];
  number_of_seasons?: number | null;
  overview?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  original_language?: string;
  origin_country?: string[];
  production_countries?: { iso_3166_1: string; name: string }[];
  genres?: NamedEntity[];
  vote_average?: number;
  vote_count?: number;
  created_by?: { id: number; name: string }[];
  credits?: {
    cast?: {
      id: number;
      name: string;
      character?: string;
      profile_path?: string | null;
    }[];
    crew?: { id: number; name: string; job?: string; department?: string }[];
  };
  keywords?: {
    keywords?: NamedEntity[];
    results?: NamedEntity[];
  };
  "watch/providers"?: {
    results?: {
      CO?: {
        link?: string;
        flatrate?: {
          provider_id: number;
          provider_name: string;
          logo_path?: string | null;
        }[];
      };
    };
  };
  videos?: {
    results?: {
      key: string;
      site: string;
      type: string;
      official?: boolean;
    }[];
  };
}

/**
 * Obtiene detalles profundos + proveedores en Colombia (CO) + keywords + director/reparto
 * y sincroniza automáticamente en la tabla `media_items` de Neon PostgreSQL.
 */
export async function getOrSyncMediaDetails(
  tmdbId: number,
  mediaType: MediaType,
  options: { forceRefreshProviders?: boolean; includeLiveExtras?: boolean } = {}
): Promise<EnrichedMediaDetails> {
  if (
    isDatabaseConfigured() &&
    !options.forceRefreshProviders &&
    !options.includeLiveExtras
  ) {
    const db = getDb();
    const existing = await db.query.mediaItems.findFirst({
      where: and(
        eq(mediaItems.tmdbId, tmdbId),
        eq(mediaItems.mediaType, mediaType)
      ),
    });

    if (
      existing &&
      existing.providersUpdatedAt &&
      Date.now() - existing.providersUpdatedAt.getTime() < PROVIDERS_TTL_MS
    ) {
      return {
        item: existing,
        trailerYoutubeKey: null,
        justWatchCoLink: null,
      };
    }
  }

  const raw = await tmdbFetch<RawDetailedResponse>(
    `/${mediaType}/${tmdbId}`,
    {
      language: "es-CO",
      append_to_response: "credits,keywords,watch/providers,videos",
      include_video_language: "es,en",
    },
    3600
  );

  // Si la sinopsis en es-CO viene vacía, intentamos rápidamente en inglés como respaldo
  let overview = raw.overview?.trim() || null;
  if (!overview) {
    try {
      const enFallback = await tmdbFetch<{ overview?: string }>(
        `/${mediaType}/${tmdbId}`,
        { language: "en-US" },
        86400
      );
      overview = enFallback.overview?.trim() || null;
    } catch {
      // Ignorar si falla el fallback
    }
  }

  const title =
    (mediaType === "movie" ? raw.title : raw.name)?.trim() || "Sin título";
  const originalTitle =
    (mediaType === "movie" ? raw.original_title : raw.original_name)?.trim() ||
    null;
  const releaseYear = extractYear(
    mediaType === "movie" ? raw.release_date : raw.first_air_date
  );

  const runtimeMinutes =
    mediaType === "movie"
      ? (raw.runtime ?? null)
      : (raw.episode_run_time?.[0] ?? null);

  const originCountries =
    raw.origin_country && raw.origin_country.length > 0
      ? raw.origin_country
      : (raw.production_countries?.map((c) => c.iso_3166_1) ?? []);

  const keywords: NamedEntity[] =
    (mediaType === "movie" ? raw.keywords?.keywords : raw.keywords?.results) ??
    [];

  const directorsOrCreators: NamedEntity[] =
    mediaType === "movie"
      ? (raw.credits?.crew
          ?.filter((c) => c.job === "Director")
          .slice(0, 4)
          .map((d) => ({ id: d.id, name: d.name })) ?? [])
      : (raw.created_by && raw.created_by.length > 0
          ? raw.created_by.slice(0, 4).map((c) => ({ id: c.id, name: c.name }))
          : (raw.credits?.crew
              ?.filter(
                (c) =>
                  c.job === "Executive Producer" || c.job === "Series Director"
              )
              .slice(0, 3)
              .map((c) => ({ id: c.id, name: c.name })) ?? []));

  const castTop: CastMember[] = (raw.credits?.cast ?? [])
    .slice(0, 8)
    .map((member) => ({
      id: member.id,
      name: member.name,
      character: member.character,
      profilePath: member.profile_path ?? null,
    }));

  const coRegion = raw["watch/providers"]?.results?.CO;
  const rawFlatrate = coRegion?.flatrate ?? [];

  // Priorizamos y normalizamos las 4 plataformas principales de Colombia, conservando otros flatrate de CO como referencia
  const coProviders: CoProviderEntry[] = rawFlatrate.map((p) => {
    const known = getCoPlatformById(p.provider_id);
    return {
      providerId: p.provider_id,
      providerName: known ? known.name : p.provider_name,
      logoPath: known ? known.logoPath : (p.logo_path ?? null),
      monetizationType: "flatrate",
    };
  });

  const videos = raw.videos?.results ?? [];
  const trailer =
    videos.find(
      (v) => v.site === "YouTube" && v.type === "Trailer" && v.official
    ) ??
    videos.find((v) => v.site === "YouTube" && v.type === "Trailer") ??
    videos.find((v) => v.site === "YouTube");

  const now = new Date();
  const payload = {
    tmdbId,
    mediaType,
    title,
    originalTitle,
    releaseYear,
    runtimeMinutes,
    numberOfSeasons: mediaType === "tv" ? (raw.number_of_seasons ?? null) : null,
    overview,
    posterPath: raw.poster_path ?? null,
    backdropPath: raw.backdrop_path ?? null,
    originalLanguage: raw.original_language ?? null,
    originCountries,
    genres: raw.genres ?? [],
    keywords,
    directorsOrCreators,
    castTop,
    tmdbVoteAverage:
      typeof raw.vote_average === "number"
        ? Number(raw.vote_average.toFixed(1))
        : null,
    tmdbVoteCount: raw.vote_count ?? null,
    coProviders,
    providersUpdatedAt: now,
    updatedAt: now,
  };

  if (isDatabaseConfigured()) {
    const db = getDb();
    const [upserted] = await db
      .insert(mediaItems)
      .values(payload)
      .onConflictDoUpdate({
        target: [mediaItems.tmdbId, mediaItems.mediaType],
        set: payload,
      })
      .returning();

    return {
      item: upserted,
      trailerYoutubeKey: trailer?.key ?? null,
      justWatchCoLink: coRegion?.link ?? null,
    };
  }

  return {
    item: payload,
    trailerYoutubeKey: trailer?.key ?? null,
    justWatchCoLink: coRegion?.link ?? null,
  };
}

export interface DiscoverColombiaParams {
  mediaType: MediaType;
  providerIds?: number[];
  maxRuntimeMinutes?: number;
  withGenres?: string;
  withoutGenres?: string;
  sortBy?: "popularity.desc" | "vote_average.desc" | "primary_release_date.desc";
  minVoteCount?: number;
  page?: number;
}

/**
 * Descubre catálogo de suscripción activa (flatrate) disponible HOY en Colombia (watch_region=CO)
 */
export async function discoverColombiaStreaming({
  mediaType,
  providerIds = DEFAULT_CO_PROVIDER_IDS,
  maxRuntimeMinutes,
  withGenres,
  withoutGenres,
  sortBy = "popularity.desc",
  minVoteCount = 60,
  page = 1,
}: DiscoverColombiaParams): Promise<{
  results: TmdbCatalogSummary[];
  totalPages: number;
  totalResults: number;
}> {
  const activeProvidersPipe = providerIds.join("|");
  const effectiveSort =
    mediaType === "tv" && sortBy === "primary_release_date.desc"
      ? "first_air_date.desc"
      : sortBy;

  const data = await tmdbFetch<{
    results: RawSearchOrDiscoverItem[];
    total_pages: number;
    total_results: number;
  }>(
    `/discover/${mediaType}`,
    {
      language: "es-CO",
      watch_region: "CO",
      with_watch_monetization_types: "flatrate",
      with_watch_providers: activeProvidersPipe,
      "with_runtime.lte": maxRuntimeMinutes,
      with_genres: withGenres,
      without_genres: withoutGenres,
      sort_by: effectiveSort,
      "vote_count.gte": minVoteCount,
      include_adult: false,
      page,
    },
    1800
  );

  const results = (data.results ?? [])
    .map((item) => normalizeSummary(item, mediaType))
    .filter((item): item is TmdbCatalogSummary => item !== null);

  return {
    results,
    totalPages: data.total_pages ?? 1,
    totalResults: data.total_results ?? results.length,
  };
}
