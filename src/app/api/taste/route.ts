import { desc, eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { getDb, isDatabaseConfigured } from "@/db";
import { tasteProfile, userLibrary } from "@/db/schema";
import { requireApiAccess, safeApiError } from "@/lib/api-guard";
import { cleanLetterboxdUsername } from "@/lib/letterboxd-sync";
import { DEFAULT_CO_PROVIDER_IDS } from "@/lib/providers-co";
import {
  getOrComputeTasteProfile,
  recomputeAndSaveTasteProfile,
} from "@/lib/taste-engine";

export interface TasteAnchorItem {
  tmdbId: number;
  mediaType: "movie" | "tv";
  title: string;
  releaseYear: number | null;
  posterPath: string | null;
  userRating: number | null;
  rewatchable: boolean;
}

async function fetchTopTasteAnchors(): Promise<TasteAnchorItem[]> {
  if (!isDatabaseConfigured()) return [];

  const db = getDb();
  const rows = await db.query.userLibrary.findMany({
    where: eq(userLibrary.status, "watched"),
    with: { mediaItem: true },
    orderBy: [desc(userLibrary.userRating), desc(userLibrary.updatedAt)],
    limit: 24,
  });

  return rows
    .filter(
      (r) =>
        r.mediaItem &&
        ((typeof r.userRating === "number" && r.userRating >= 4.0) ||
          r.rewatchable)
    )
    .sort((a, b) => {
      const scoreA = (a.userRating ?? 4.0) + (a.rewatchable ? 0.25 : 0);
      const scoreB = (b.userRating ?? 4.0) + (b.rewatchable ? 0.25 : 0);
      return scoreB - scoreA;
    })
    .slice(0, 6)
    .map((r) => ({
      tmdbId: r.mediaItem.tmdbId,
      mediaType: r.mediaItem.mediaType,
      title: r.mediaItem.title,
      releaseYear: r.mediaItem.releaseYear,
      posterPath: r.mediaItem.posterPath,
      userRating: r.userRating,
      rewatchable: r.rewatchable,
    }));
}

export async function GET(request: NextRequest) {
  const forceRecompute =
    request.nextUrl.searchParams.get("recompute") === "true";

  const denied = await requireApiAccess(request, {
    bucket: forceRecompute ? "write" : "read",
  });
  if (denied) return denied;

  try {
    const [profile, topAnchors] = await Promise.all([
      getOrComputeTasteProfile({ forceRecompute }),
      fetchTopTasteAnchors(),
    ]);

    return NextResponse.json({
      profile,
      topAnchors,
      dbConfigured: isDatabaseConfigured(),
    });
  } catch (err) {
    return safeApiError(err, "Error cargando tu ADN Cinematográfico.");
  }
}

interface UpdateTastePayload {
  customTastePrompt?: string | null;
  blockedGenres?: string[];
  blockedKeywords?: string[];
  activeProviders?: number[];
  letterboxdUsername?: string | null;
  recompute?: boolean;
}

function sanitizeStringArray(values: unknown, maxItems = 40): string[] {
  if (!Array.isArray(values)) return [];
  const seen = new Set<string>();
  const clean: string[] = [];

  for (const item of values) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    clean.push(trimmed);
    if (clean.length >= maxItems) break;
  }

  return clean;
}

const MAX_CUSTOM_TASTE_PROMPT_LENGTH = 1500;

export async function PUT(request: NextRequest) {
  const denied = await requireApiAccess(request, { bucket: "write" });
  if (denied) return denied;

  try {
    if (!isDatabaseConfigured()) {
      return NextResponse.json(
        { error: "Configura DATABASE_URL en .env.local para guardar tu perfil." },
        { status: 500 }
      );
    }

    const body = (await request.json()) as UpdateTastePayload;
    const db = getDb();

    let current = await db.query.tasteProfile.findFirst({
      where: eq(tasteProfile.id, 1),
    });

    if (!current) {
      current = await recomputeAndSaveTasteProfile();
    }

    const nextPrompt =
      body.customTastePrompt !== undefined
        ? body.customTastePrompt
            ?.trim()
            .slice(0, MAX_CUSTOM_TASTE_PROMPT_LENGTH) || null
        : current.customTastePrompt;

    const nextBlockedGenres =
      body.blockedGenres !== undefined
        ? sanitizeStringArray(body.blockedGenres, 25)
        : (current.blockedGenres ?? []);

    const nextBlockedKeywords =
      body.blockedKeywords !== undefined
        ? sanitizeStringArray(body.blockedKeywords, 50)
        : (current.blockedKeywords ?? []);

    let nextProviders = current.activeProviders ?? DEFAULT_CO_PROVIDER_IDS;
    if (Array.isArray(body.activeProviders)) {
      const validIds = body.activeProviders
        .map((id) => Number(id))
        .filter((id) => DEFAULT_CO_PROVIDER_IDS.includes(id));
      nextProviders =
        validIds.length > 0 ? Array.from(new Set(validIds)) : DEFAULT_CO_PROVIDER_IDS;
    }

    const nextUsername =
      body.letterboxdUsername !== undefined
        ? body.letterboxdUsername
          ? cleanLetterboxdUsername(body.letterboxdUsername) || null
          : null
        : current.letterboxdUsername;

    const now = new Date();

    const [updated] = await db
      .insert(tasteProfile)
      .values({
        id: 1,
        letterboxdUsername: nextUsername,
        activeProviders: nextProviders,
        customTastePrompt: nextPrompt,
        blockedGenres: nextBlockedGenres,
        blockedKeywords: nextBlockedKeywords,
        computedWeights: current.computedWeights,
        lastRssSyncAt: current.lastRssSyncAt,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: tasteProfile.id,
        set: {
          letterboxdUsername: nextUsername,
          activeProviders: nextProviders,
          customTastePrompt: nextPrompt,
          blockedGenres: nextBlockedGenres,
          blockedKeywords: nextBlockedKeywords,
          updatedAt: now,
        },
      })
      .returning();

    const finalProfile = body.recompute
      ? await recomputeAndSaveTasteProfile()
      : updated;

    const topAnchors = await fetchTopTasteAnchors();

    return NextResponse.json({
      profile: finalProfile,
      topAnchors,
    });
  } catch (err) {
    return safeApiError(err, "Error guardando tus reglas y preferencias.");
  }
}

export async function POST(request: NextRequest) {
  return PUT(request);
}
