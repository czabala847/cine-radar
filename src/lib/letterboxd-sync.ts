import { and, eq, inArray } from "drizzle-orm";
import { XMLParser } from "fast-xml-parser";
import { getDb } from "@/db";
import {
  mediaItems,
  tasteProfile,
  userLibrary,
  type CoProviderEntry,
  type LibrarySource,
  type LibraryStatus,
  type MediaType,
} from "@/db/schema";
import type { NormalizedLetterboxdItem } from "@/lib/letterboxd";
import { DEFAULT_CO_PROVIDER_IDS } from "@/lib/providers-co";
import { recomputeAndSaveTasteProfile } from "@/lib/taste-engine";
import { getOrSyncMediaDetails, matchMovieOnTmdb } from "@/lib/tmdb";

export interface SyncableLetterboxdItem extends NormalizedLetterboxdItem {
  tmdbIdHint?: number | null;
  mediaTypeHint?: MediaType | null;
}

export interface SyncedPreviewItem {
  tmdbId: number;
  mediaType: MediaType;
  title: string;
  releaseYear: number | null;
  posterPath: string | null;
  status: LibraryStatus;
  userRating: number | null;
  rewatchable: boolean;
  coProviders: CoProviderEntry[];
}

export interface LetterboxdBatchSyncResult {
  processed: number;
  matched: number;
  created: number;
  updated: number;
  availableInCo: number;
  watchlistAvailableInCo: number;
  unmatched: { title: string; releaseYear: number | null }[];
  syncedItems: SyncedPreviewItem[];
}

export function cleanLetterboxdUsername(rawInput: string): string {
  const trimmed = rawInput.trim();
  if (!trimmed) return "";

  // Si pegan URL tipo https://letterboxd.com/usuario/ o https://letterboxd.com/usuario/rss/
  const urlMatch = trimmed.match(/letterboxd\.com\/([^/?#\s]+)/i);
  if (urlMatch?.[1]) {
    return urlMatch[1].replace(/^@/, "").toLowerCase();
  }

  return trimmed.replace(/^@/, "").replace(/\/+$/, "").toLowerCase();
}

export async function saveLetterboxdProfileUsername(
  username: string,
  markRssSynced = false
): Promise<void> {
  const clean = cleanLetterboxdUsername(username);
  if (!clean) return;

  const db = getDb();
  const now = new Date();

  await db
    .insert(tasteProfile)
    .values({
      id: 1,
      letterboxdUsername: clean,
      lastRssSyncAt: markRssSynced ? now : null,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: tasteProfile.id,
      set: {
        letterboxdUsername: clean,
        ...(markRssSynced ? { lastRssSyncAt: now } : {}),
        updatedAt: now,
      },
    });
}

async function runWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;

  async function next(): Promise<void> {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx]);
    }
  }

  const runners = Array.from(
    { length: Math.min(concurrency, items.length) },
    () => next()
  );
  await Promise.all(runners);
  return results;
}

/**
 * Empareja un lote de entradas de Letterboxd con TMDB (incluyendo keywords, director y plataformas CO)
 * y hace upsert inteligente en `user_library`.
 */
export async function syncLetterboxdBatch(
  items: SyncableLetterboxdItem[],
  source: Extract<LibrarySource, "letterboxd_csv" | "letterboxd_rss">,
  concurrency = 4
): Promise<LetterboxdBatchSyncResult> {
  if (items.length === 0) {
    return {
      processed: 0,
      matched: 0,
      created: 0,
      updated: 0,
      availableInCo: 0,
      watchlistAvailableInCo: 0,
      unmatched: [],
      syncedItems: [],
    };
  }

  const db = getDb();

  // Pre-cargamos entradas que ya tengan el mismo letterboxdUri en Neon para evitar búsquedas redundantes
  const uris = Array.from(
    new Set(
      items
        .map((i) => i.letterboxdUri)
        .filter((u): u is string => Boolean(u && u.trim()))
    )
  );

  const existingByUri = new Map<
    string,
    { tmdbId: number; mediaType: MediaType }
  >();

  if (uris.length > 0) {
    const knownRows = await db.query.userLibrary.findMany({
      where: inArray(userLibrary.letterboxdUri, uris),
      with: { mediaItem: true },
    });

    for (const row of knownRows) {
      if (row.letterboxdUri && row.mediaItem) {
        existingByUri.set(row.letterboxdUri, {
          tmdbId: row.mediaItem.tmdbId,
          mediaType: row.mediaItem.mediaType,
        });
      }
    }
  }

  const outcomes = await runWithConcurrency(items, concurrency, async (item) => {
    try {
      let targetTmdbId: number | null = item.tmdbIdHint ?? null;
      let targetMediaType: MediaType = item.mediaTypeHint ?? "movie";

      if (!targetTmdbId && item.letterboxdUri) {
        const known = existingByUri.get(item.letterboxdUri);
        if (known) {
          targetTmdbId = known.tmdbId;
          targetMediaType = known.mediaType;
        }
      }

      if (!targetTmdbId) {
        const matched = await matchMovieOnTmdb(item.title, item.releaseYear);
        if (!matched) {
          return { kind: "unmatched" as const, item };
        }
        targetTmdbId = matched.tmdbId;
        targetMediaType = matched.mediaType;
      }

      const synced = await getOrSyncMediaDetails(targetTmdbId, targetMediaType);
      const mediaRow =
        "id" in synced.item
          ? synced.item
          : await db.query.mediaItems.findFirst({
              where: and(
                eq(mediaItems.tmdbId, targetTmdbId),
                eq(mediaItems.mediaType, targetMediaType)
              ),
            });

      if (!mediaRow) {
        return { kind: "unmatched" as const, item };
      }

      const existingEntry = await db.query.userLibrary.findFirst({
        where: eq(userLibrary.mediaItemId, mediaRow.id),
      });

      const now = new Date();

      // No degradar una película ya vista o descartada a "watchlist"
      const resolvedStatus: LibraryStatus =
        item.status === "watched"
          ? "watched"
          : existingEntry?.status === "watched" ||
              existingEntry?.status === "dismissed"
            ? existingEntry.status
            : "watchlist";

      const resolvedRating =
        item.userRating !== null
          ? item.userRating
          : (existingEntry?.userRating ?? null);

      const resolvedRewatchable = Boolean(
        existingEntry?.rewatchable || item.rewatchable
      );

      const resolvedRewatchCount = Math.max(
        existingEntry?.rewatchCount ?? 0,
        item.rewatchCount ?? 0
      );

      const incomingWatchedDate = item.watchedDate
        ? new Date(item.watchedDate)
        : null;
      const validIncomingDate =
        incomingWatchedDate && !Number.isNaN(incomingWatchedDate.getTime())
          ? incomingWatchedDate
          : null;

      const resolvedWatchedDate =
        validIncomingDate ??
        existingEntry?.watchedDate ??
        (resolvedStatus === "watched" ? now : null);

      // Respetar notas escritas manualmente en la app si ya existían
      const resolvedNotes =
        existingEntry?.source === "manual" && existingEntry.personalNotes
          ? existingEntry.personalNotes
          : (item.personalNotes ?? existingEntry?.personalNotes ?? null);

      const resolvedUri = item.letterboxdUri ?? existingEntry?.letterboxdUri ?? null;

      await db
        .insert(userLibrary)
        .values({
          mediaItemId: mediaRow.id,
          status: resolvedStatus,
          userRating: resolvedRating,
          rewatchable: resolvedRewatchable,
          watchedDate: resolvedWatchedDate,
          rewatchCount: resolvedRewatchCount,
          personalNotes: resolvedNotes,
          source: existingEntry?.source === "manual" ? "manual" : source,
          letterboxdUri: resolvedUri,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: userLibrary.mediaItemId,
          set: {
            status: resolvedStatus,
            userRating: resolvedRating,
            rewatchable: resolvedRewatchable,
            watchedDate: resolvedWatchedDate,
            rewatchCount: resolvedRewatchCount,
            personalNotes: resolvedNotes,
            letterboxdUri: resolvedUri,
            updatedAt: now,
          },
        });

      const primaryCoProviders = (mediaRow.coProviders ?? []).filter((p) =>
        DEFAULT_CO_PROVIDER_IDS.includes(p.providerId)
      );

      return {
        kind: "synced" as const,
        wasNew: !existingEntry,
        hasCoStreaming: primaryCoProviders.length > 0,
        preview: {
          tmdbId: mediaRow.tmdbId,
          mediaType: mediaRow.mediaType,
          title: mediaRow.title,
          releaseYear: mediaRow.releaseYear,
          posterPath: mediaRow.posterPath,
          status: resolvedStatus,
          userRating: resolvedRating,
          rewatchable: resolvedRewatchable,
          coProviders: primaryCoProviders,
        } satisfies SyncedPreviewItem,
      };
    } catch {
      return { kind: "unmatched" as const, item };
    }
  });

  let matched = 0;
  let created = 0;
  let updated = 0;
  let availableInCo = 0;
  let watchlistAvailableInCo = 0;
  const unmatched: { title: string; releaseYear: number | null }[] = [];
  const syncedItems: SyncedPreviewItem[] = [];

  for (const res of outcomes) {
    if (res.kind === "unmatched") {
      unmatched.push({
        title: res.item.title,
        releaseYear: res.item.releaseYear,
      });
      continue;
    }

    matched += 1;
    if (res.wasNew) created += 1;
    else updated += 1;

    if (res.hasCoStreaming) {
      availableInCo += 1;
      if (res.preview.status === "watchlist") {
        watchlistAvailableInCo += 1;
      }
    }

    syncedItems.push(res.preview);
  }

  return {
    processed: items.length,
    matched,
    created,
    updated,
    availableInCo,
    watchlistAvailableInCo,
    unmatched,
    syncedItems,
  };
}

function extractCleanReviewFromRssHtml(rawHtml?: string): string | null {
  if (!rawHtml) return null;
  // Quitamos etiquetas <img ...> y extraemos párrafos de texto reales
  const withoutImages = rawHtml.replace(/<img[^>]*>/gi, "");
  const plain = withoutImages
    .replace(/<\/p>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .trim();

  if (!plain) return null;
  // Letterboxd pone "Watched on ..." cuando no hay reseña escrita
  if (/^watched on\s+/i.test(plain) || /^rewatched on\s+/i.test(plain)) {
    return null;
  }

  return plain.length > 420 ? `${plain.slice(0, 417)}...` : plain;
}

interface RawLetterboxdRssItem {
  title?: string;
  link?: string;
  pubDate?: string;
  description?: string;
  "letterboxd:filmTitle"?: string;
  "letterboxd:filmYear"?: string;
  "letterboxd:memberRating"?: string;
  "letterboxd:watchedDate"?: string;
  "letterboxd:rewatch"?: string;
  "tmdb:movieId"?: string;
  "tmdb:tvId"?: string;
}

/**
 * Descarga y sincroniza el feed RSS público de Letterboxd (`https://letterboxd.com/<usuario>/rss/`)
 */
export async function syncLetterboxdRssByUsername(usernameInput: string): Promise<{
  username: string;
  feedItemsFound: number;
  syncResult: LetterboxdBatchSyncResult;
  syncedAt: string;
}> {
  const username = cleanLetterboxdUsername(usernameInput);
  if (!username) {
    throw new Error("Ingresa un nombre de usuario válido de Letterboxd.");
  }

  const rssUrl = `https://letterboxd.com/${encodeURIComponent(username)}/rss/`;
  const response = await fetch(rssUrl, {
    headers: {
      Accept: "application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8",
      "User-Agent": "CineRadar/1.0 (Personal Movie & Streaming Companion)",
    },
    cache: "no-store",
  });

  if (response.status === 404) {
    throw new Error(
      `No encontramos el usuario "@${username}" en Letterboxd. Verifica que esté bien escrito y sea público.`
    );
  }

  if (!response.ok) {
    throw new Error(
      `Letterboxd respondió con estado ${response.status} al consultar el RSS de @${username}.`
    );
  }

  const xmlText = await response.text();
  const parser = new XMLParser({
    ignoreAttributes: false,
    parseTagValue: false,
    trimValues: true,
  });

  const parsed = parser.parse(xmlText) as {
    rss?: {
      channel?: {
        item?: RawLetterboxdRssItem | RawLetterboxdRssItem[];
      };
    };
  };

  const rawItemsNode = parsed?.rss?.channel?.item;
  const rawItems: RawLetterboxdRssItem[] = Array.isArray(rawItemsNode)
    ? rawItemsNode
    : rawItemsNode
      ? [rawItemsNode]
      : [];

  const syncableItems: SyncableLetterboxdItem[] = [];

  for (const entry of rawItems) {
    const filmTitle = entry["letterboxd:filmTitle"]?.trim();
    const movieIdRaw = entry["tmdb:movieId"]?.trim();
    const tvIdRaw = entry["tmdb:tvId"]?.trim();

    // Ignorar listas u otras actividades del feed que no sean películas/miniseries vistas
    if (!filmTitle && !movieIdRaw && !tvIdRaw) continue;

    const yearNum = entry["letterboxd:filmYear"]
      ? Number.parseInt(entry["letterboxd:filmYear"], 10)
      : Number.NaN;
    const releaseYear = Number.isFinite(yearNum) ? yearNum : null;

    const ratingNum = entry["letterboxd:memberRating"]
      ? Number.parseFloat(entry["letterboxd:memberRating"])
      : Number.NaN;
    const userRating =
      Number.isFinite(ratingNum) && ratingNum >= 0.5 && ratingNum <= 5
        ? Math.round(ratingNum * 2) / 2
        : null;

    const isRewatch = entry["letterboxd:rewatch"]?.trim().toLowerCase() === "yes";
    const watchedDateRaw = entry["letterboxd:watchedDate"]?.trim() || entry.pubDate?.trim();
    let watchedDate: string | null = null;
    if (watchedDateRaw) {
      const d = new Date(watchedDateRaw);
      if (!Number.isNaN(d.getTime())) {
        watchedDate = d.toISOString();
      }
    }

    const tmdbMovieId = movieIdRaw ? Number.parseInt(movieIdRaw, 10) : Number.NaN;
    const tmdbTvId = tvIdRaw ? Number.parseInt(tvIdRaw, 10) : Number.NaN;

    const tmdbIdHint = Number.isFinite(tmdbMovieId)
      ? tmdbMovieId
      : Number.isFinite(tmdbTvId)
        ? tmdbTvId
        : null;
    const mediaTypeHint: MediaType = Number.isFinite(tmdbTvId) && !Number.isFinite(tmdbMovieId)
      ? "tv"
      : "movie";

    syncableItems.push({
      title: filmTitle || entry.title || "Sin título",
      releaseYear,
      status: "watched",
      userRating,
      rewatchable: isRewatch,
      rewatchCount: isRewatch ? 1 : 0,
      watchedDate,
      personalNotes: extractCleanReviewFromRssHtml(entry.description),
      letterboxdUri: entry.link?.trim() || null,
      tmdbIdHint,
      mediaTypeHint,
    });
  }

  const syncResult = await syncLetterboxdBatch(syncableItems, "letterboxd_rss", 5);
  await saveLetterboxdProfileUsername(username, true);
  await recomputeAndSaveTasteProfile().catch(() => {});

  return {
    username,
    feedItemsFound: syncableItems.length,
    syncResult,
    syncedAt: new Date().toISOString(),
  };
}
