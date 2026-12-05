import { and, desc, eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/db";
import {
  mediaItems,
  userLibrary,
  type LibraryStatus,
  type MediaItem,
  type MediaType,
} from "@/db/schema";
import { requireApiAccess, safeApiError } from "@/lib/api-guard";
import { recomputeAndSaveTasteProfile } from "@/lib/taste-engine";
import { getOrSyncMediaDetails } from "@/lib/tmdb";

const PROVIDERS_TTL_MS = 1000 * 60 * 60 * 24;
const MAX_PERSONAL_NOTES_LENGTH = 2000;

export async function GET(request: NextRequest) {
  const denied = await requireApiAccess(request, { bucket: "read" });
  if (denied) return denied;

  try {
    const db = getDb();
    const { searchParams } = request.nextUrl;
    const statusFilter = searchParams.get("status") as LibraryStatus | null;
    const typeFilter = searchParams.get("type") as MediaType | null;
    const refreshCo = searchParams.get("refreshCo") === "true";

    const entries = await db.query.userLibrary.findMany({
      where: statusFilter ? eq(userLibrary.status, statusFilter) : undefined,
      with: { mediaItem: true },
      orderBy: [desc(userLibrary.updatedAt)],
    });

    if (refreshCo) {
      const candidates = entries
        .filter(
          (e) =>
            e.mediaItem &&
            (e.rewatchable ||
              (typeof e.userRating === "number" && e.userRating >= 4.0) ||
              e.status === "watchlist")
        )
        .filter(
          (e) =>
            !e.mediaItem.providersUpdatedAt ||
            Date.now() - new Date(e.mediaItem.providersUpdatedAt).getTime() >
              PROVIDERS_TTL_MS / 4
        )
        .slice(0, 16);

      if (candidates.length > 0) {
        const synced = await Promise.allSettled(
          candidates.map((c) =>
            getOrSyncMediaDetails(c.mediaItem.tmdbId, c.mediaItem.mediaType, {
              forceRefreshProviders: true,
            })
          )
        );
        synced.forEach((res, idx) => {
          if (res.status === "fulfilled" && "id" in res.value.item) {
            candidates[idx].mediaItem = res.value.item as MediaItem;
          }
        });
      }
    }

    const filtered = typeFilter
      ? entries.filter((e) => e.mediaItem.mediaType === typeFilter)
      : entries;

    return NextResponse.json({
      items: filtered,
      counts: {
        total: entries.length,
        watched: entries.filter((e) => e.status === "watched").length,
        watchlist: entries.filter((e) => e.status === "watchlist").length,
        dismissed: entries.filter((e) => e.status === "dismissed").length,
      },
    });
  } catch (err) {
    return safeApiError(err, "Error leyendo tu biblioteca personal.");
  }
}

interface UpsertLibraryPayload {
  tmdbId: number;
  mediaType: MediaType;
  status: LibraryStatus;
  userRating?: number | null;
  rewatchable?: boolean;
  personalNotes?: string | null;
  watchedDate?: string | null;
}

export async function POST(request: NextRequest) {
  const denied = await requireApiAccess(request, { bucket: "write" });
  if (denied) return denied;

  try {
    const body = (await request.json()) as Partial<UpsertLibraryPayload>;
    const tmdbId = Number(body.tmdbId);
    const mediaType = body.mediaType;
    const status = body.status;

    if (
      !Number.isFinite(tmdbId) ||
      (mediaType !== "movie" && mediaType !== "tv") ||
      (status !== "watched" && status !== "watchlist" && status !== "dismissed")
    ) {
      return NextResponse.json(
        { error: "Datos inválidos: se requiere tmdbId, mediaType y status." },
        { status: 400 }
      );
    }

    let validRating: number | null | undefined = undefined;
    if (body.userRating === null) {
      validRating = null;
    } else if (typeof body.userRating === "number") {
      // Escala Letterboxd: saltos de 0.5 entre 0.5 y 5.0
      const clamped = Math.min(5, Math.max(0.5, Math.round(body.userRating * 2) / 2));
      validRating = clamped;
    }

    // Sincronizamos el título completo desde TMDB en `media_items` para capturar keywords, directores y plataformas CO
    const synced = await getOrSyncMediaDetails(tmdbId, mediaType);
    const db = getDb();

    const mediaRow =
      "id" in synced.item
        ? synced.item
        : await db.query.mediaItems.findFirst({
            where: and(
              eq(mediaItems.tmdbId, tmdbId),
              eq(mediaItems.mediaType, mediaType)
            ),
          });

    if (!mediaRow) {
      return NextResponse.json(
        { error: "No se pudo sincronizar el título con la base de datos." },
        { status: 500 }
      );
    }

    const existingEntry = await db.query.userLibrary.findFirst({
      where: eq(userLibrary.mediaItemId, mediaRow.id),
    });

    const now = new Date();
    const resolvedRating =
      validRating !== undefined ? validRating : (existingEntry?.userRating ?? null);
    const resolvedRewatchable =
      typeof body.rewatchable === "boolean"
        ? body.rewatchable
        : (existingEntry?.rewatchable ?? false);
    const resolvedNotes =
      body.personalNotes !== undefined
        ? body.personalNotes?.trim().slice(0, MAX_PERSONAL_NOTES_LENGTH) || null
        : (existingEntry?.personalNotes ?? null);
    const resolvedWatchedDate =
      body.watchedDate !== undefined
        ? body.watchedDate
          ? new Date(body.watchedDate)
          : null
        : status === "watched"
          ? (existingEntry?.watchedDate ?? now)
          : (existingEntry?.watchedDate ?? null);

    const [saved] = await db
      .insert(userLibrary)
      .values({
        mediaItemId: mediaRow.id,
        status,
        userRating: resolvedRating,
        rewatchable: resolvedRewatchable,
        watchedDate: resolvedWatchedDate,
        rewatchCount: existingEntry?.rewatchCount ?? 0,
        personalNotes: resolvedNotes,
        source: existingEntry?.source ?? "manual",
        letterboxdUri: existingEntry?.letterboxdUri ?? null,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: userLibrary.mediaItemId,
        set: {
          status,
          userRating: resolvedRating,
          rewatchable: resolvedRewatchable,
          watchedDate: resolvedWatchedDate,
          personalNotes: resolvedNotes,
          updatedAt: now,
        },
      })
      .returning();

    await recomputeAndSaveTasteProfile().catch(() => {});

    return NextResponse.json({
      entry: saved,
      mediaItem: mediaRow,
    });
  } catch (err) {
    return safeApiError(err, "Error guardando en tu biblioteca.");
  }
}

export async function DELETE(request: NextRequest) {
  const denied = await requireApiAccess(request, { bucket: "write" });
  if (denied) return denied;

  try {
    const { searchParams } = request.nextUrl;
    const tmdbId = Number.parseInt(searchParams.get("tmdbId") ?? "", 10);
    const mediaType = searchParams.get("mediaType") as MediaType | null;

    if (!Number.isFinite(tmdbId) || (mediaType !== "movie" && mediaType !== "tv")) {
      return NextResponse.json(
        { error: "Se requiere tmdbId y mediaType para eliminar." },
        { status: 400 }
      );
    }

    const db = getDb();
    const mediaRow = await db.query.mediaItems.findFirst({
      where: and(
        eq(mediaItems.tmdbId, tmdbId),
        eq(mediaItems.mediaType, mediaType)
      ),
    });

    if (mediaRow) {
      await db
        .delete(userLibrary)
        .where(eq(userLibrary.mediaItemId, mediaRow.id));
      await recomputeAndSaveTasteProfile().catch(() => {});
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    return safeApiError(err, "Error eliminando de la biblioteca.");
  }
}
