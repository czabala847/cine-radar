import JSZip from "jszip";
import Papa from "papaparse";

export interface NormalizedLetterboxdItem {
  title: string;
  releaseYear: number | null;
  status: "watched" | "watchlist";
  userRating: number | null;
  rewatchable: boolean;
  rewatchCount: number;
  watchedDate: string | null;
  personalNotes: string | null;
  letterboxdUri: string | null;
}

export interface ParsedLetterboxdArchive {
  items: NormalizedLetterboxdItem[];
  detectedUsername: string | null;
  detectedFiles: string[];
  stats: {
    totalUnique: number;
    watchedCount: number;
    ratedCount: number;
    watchlistCount: number;
    rewatchCount: number;
  };
}

interface RawCsvRow {
  Date?: string;
  Name?: string;
  Title?: string;
  Year?: string;
  "Letterboxd URI"?: string;
  URI?: string;
  Rating?: string;
  Rewatch?: string;
  Tags?: string;
  Review?: string;
  "Watched Date"?: string;
  Username?: string;
  "Favorite Films"?: string;
}

function makeFilmKey(title: string, year: number | null): string {
  return `${title.trim().toLowerCase()}::${year ?? ""}`;
}

function parseYear(raw?: string): number | null {
  if (!raw) return null;
  const parsed = Number.parseInt(raw.trim(), 10);
  return Number.isFinite(parsed) && parsed >= 1870 && parsed <= 2100 ? parsed : null;
}

function parseRating(raw?: string): number | null {
  if (!raw) return null;
  const num = Number.parseFloat(raw.trim());
  if (!Number.isFinite(num) || num < 0.5 || num > 5) return null;
  return Math.min(5, Math.max(0.5, Math.round(num * 2) / 2));
}

function parseIsoDate(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

function parseCsvRows(csvText: string): RawCsvRow[] {
  const cleanText = csvText.replace(/^\uFEFF/, "").trim();
  if (!cleanText) return [];
  const result = Papa.parse<RawCsvRow>(cleanText, {
    header: true,
    skipEmptyLines: true,
  });
  return result.data ?? [];
}

/**
 * Normaliza la ruta interna de un archivo dentro del .zip de Letterboxd,
 * ignorando carpetas como `deleted/`, `orphaned/` o `lists/`.
 */
function classifyZipEntryPath(fullPath: string):
  | "watched"
  | "ratings"
  | "diary"
  | "reviews"
  | "watchlist"
  | "likes_films"
  | "profile"
  | null {
  const normalized = fullPath.replace(/\\/g, "/").replace(/^\/+/, "");
  const lower = normalized.toLowerCase();

  if (
    lower.includes("deleted/") ||
    lower.includes("orphaned/") ||
    lower.includes("lists/") ||
    lower.includes("__macosx/")
  ) {
    return null;
  }

  // Permitimos archivos tanto en la raíz del ZIP como dentro de 1 carpeta contenedora de exportación
  const segments = lower.split("/").filter(Boolean);
  const tail1 = segments.at(-1) ?? "";
  const tail2 = segments.slice(-2).join("/");

  if (tail2 === "likes/films.csv") return "likes_films";
  if (segments.length > 2) return null;

  switch (tail1) {
    case "watched.csv":
      return "watched";
    case "ratings.csv":
      return "ratings";
    case "diary.csv":
      return "diary";
    case "reviews.csv":
      return "reviews";
    case "watchlist.csv":
      return "watchlist";
    case "profile.csv":
      return "profile";
    default:
      return null;
  }
}

interface MutableEntry {
  title: string;
  releaseYear: number | null;
  status: "watched" | "watchlist";
  canonicalRating: number | null;
  diaryRating: number | null;
  rewatchable: boolean;
  rewatchCount: number;
  diaryLogsCount: number;
  watchedDate: string | null;
  fallbackDate: string | null;
  tags: Set<string>;
  reviewSnippet: string | null;
  canonicalUri: string | null;
  fallbackUri: string | null;
}

function getOrCreateMutable(
  map: Map<string, MutableEntry>,
  title: string,
  releaseYear: number | null,
  defaultStatus: "watched" | "watchlist"
): MutableEntry {
  const key = makeFilmKey(title, releaseYear);
  const existing = map.get(key);
  if (existing) {
    if (defaultStatus === "watched") {
      existing.status = "watched";
    }
    return existing;
  }

  const created: MutableEntry = {
    title: title.trim(),
    releaseYear,
    status: defaultStatus,
    canonicalRating: null,
    diaryRating: null,
    rewatchable: false,
    rewatchCount: 0,
    diaryLogsCount: 0,
    watchedDate: null,
    fallbackDate: null,
    tags: new Set<string>(),
    reviewSnippet: null,
    canonicalUri: null,
    fallbackUri: null,
  };
  map.set(key, created);
  return created;
}

function extractRowBasics(row: RawCsvRow) {
  const title = (row.Name ?? row.Title ?? "").trim();
  if (!title) return null;
  const releaseYear = parseYear(row.Year);
  const uri = (row["Letterboxd URI"] ?? row.URI ?? "").trim() || null;
  return { title, releaseYear, uri };
}

/**
 * Procesa un archivo `.zip` completo de Letterboxd o un `.csv` individual
 * tanto en el navegador como en Node.js.
 */
export async function parseLetterboxdFileBuffer(
  buffer: ArrayBuffer | Uint8Array,
  fileName: string
): Promise<ParsedLetterboxdArchive> {
  const lowerName = fileName.toLowerCase();
  const entriesMap = new Map<string, MutableEntry>();
  const favoriteUris = new Set<string>();
  const likedFilmKeys = new Set<string>();
  let detectedUsername: string | null = null;
  const detectedFiles: string[] = [];

  const buckets: Partial<
    Record<
      "watched" | "ratings" | "diary" | "reviews" | "watchlist" | "likes_films" | "profile",
      string
    >
  > = {};

  if (lowerName.endsWith(".zip")) {
    const zip = await JSZip.loadAsync(buffer);
    const tasks: Promise<void>[] = [];

    zip.forEach((relativePath, zipObj) => {
      if (zipObj.dir) return;
      const kind = classifyZipEntryPath(relativePath);
      if (!kind) return;

      tasks.push(
        zipObj.async("string").then((content) => {
          buckets[kind] = content;
          detectedFiles.push(relativePath.split("/").slice(-2).join("/"));
        })
      );
    });

    await Promise.all(tasks);
  } else if (lowerName.endsWith(".csv")) {
    const decoder = new TextDecoder("utf-8");
    const csvText = decoder.decode(buffer);
    detectedFiles.push(fileName);

    if (lowerName.includes("watchlist")) {
      buckets.watchlist = csvText;
    } else if (lowerName.includes("diary")) {
      buckets.diary = csvText;
    } else if (lowerName.includes("review")) {
      buckets.reviews = csvText;
    } else if (lowerName.includes("rating")) {
      buckets.ratings = csvText;
    } else {
      // Autodetectar por columnas si el usuario renombró el CSV
      const sampleRows = parseCsvRows(csvText);
      const first = sampleRows[0];
      if (first && ("Watched Date" in first || "Rewatch" in first)) {
        buckets.diary = csvText;
      } else if (first && "Rating" in first) {
        buckets.ratings = csvText;
      } else {
        buckets.watched = csvText;
      }
    }
  } else {
    throw new Error("Formato no soportado. Sube el archivo .zip o .csv exportado de Letterboxd.");
  }

  // 1. profile.csv -> usuario para RSS + películas favoritas (Favorite Films)
  if (buckets.profile) {
    const profileRows = parseCsvRows(buckets.profile);
    const p = profileRows[0];
    if (p?.Username?.trim()) {
      detectedUsername = p.Username.trim();
    }
    if (p?.["Favorite Films"]) {
      for (const piece of p["Favorite Films"].split(",")) {
        const clean = piece.trim();
        if (clean) favoriteUris.add(clean);
      }
    }
  }

  // 2. likes/films.csv -> películas con "Me gusta" explícito
  if (buckets.likes_films) {
    for (const row of parseCsvRows(buckets.likes_films)) {
      const basics = extractRowBasics(row);
      if (!basics) continue;
      likedFilmKeys.add(makeFilmKey(basics.title, basics.releaseYear));
      if (basics.uri) favoriteUris.add(basics.uri);
    }
  }

  // 3. watched.csv -> base de películas vistas + URI canónico de película
  if (buckets.watched) {
    for (const row of parseCsvRows(buckets.watched)) {
      const basics = extractRowBasics(row);
      if (!basics) continue;
      const entry = getOrCreateMutable(
        entriesMap,
        basics.title,
        basics.releaseYear,
        "watched"
      );
      if (basics.uri) entry.canonicalUri = basics.uri;
      const d = parseIsoDate(row.Date);
      if (d && !entry.fallbackDate) entry.fallbackDate = d;
    }
  }

  // 4. ratings.csv -> calificación actual oficial en Letterboxd (0.5 a 5.0)
  if (buckets.ratings) {
    for (const row of parseCsvRows(buckets.ratings)) {
      const basics = extractRowBasics(row);
      if (!basics) continue;
      const entry = getOrCreateMutable(
        entriesMap,
        basics.title,
        basics.releaseYear,
        "watched"
      );
      if (basics.uri) entry.canonicalUri = basics.uri;
      const r = parseRating(row.Rating);
      if (r !== null) entry.canonicalRating = r;
      const d = parseIsoDate(row.Date);
      if (d) entry.fallbackDate = d;
    }
  }

  // 5. diary.csv -> fechas exactas de visionado, conteo de rewatches y tags
  if (buckets.diary) {
    for (const row of parseCsvRows(buckets.diary)) {
      const basics = extractRowBasics(row);
      if (!basics) continue;
      const entry = getOrCreateMutable(
        entriesMap,
        basics.title,
        basics.releaseYear,
        "watched"
      );
      entry.diaryLogsCount += 1;
      if (basics.uri && !entry.fallbackUri) entry.fallbackUri = basics.uri;

      const r = parseRating(row.Rating);
      if (r !== null) entry.diaryRating = r;

      const isRewatch = row.Rewatch?.trim().toLowerCase() === "yes";
      if (isRewatch) {
        entry.rewatchCount += 1;
        entry.rewatchable = true;
      }

      const wDate = parseIsoDate(row["Watched Date"]) ?? parseIsoDate(row.Date);
      if (wDate) {
        if (!entry.watchedDate || wDate > entry.watchedDate) {
          entry.watchedDate = wDate;
        }
      }

      if (row.Tags?.trim()) {
        for (const tag of row.Tags.split(",")) {
          const cleanTag = tag.trim();
          if (cleanTag) entry.tags.add(cleanTag);
        }
      }
    }
  }

  // 6. reviews.csv -> reseñas escritas por el usuario
  if (buckets.reviews) {
    for (const row of parseCsvRows(buckets.reviews)) {
      const basics = extractRowBasics(row);
      if (!basics) continue;
      const entry = getOrCreateMutable(
        entriesMap,
        basics.title,
        basics.releaseYear,
        "watched"
      );
      if (basics.uri && !entry.fallbackUri) entry.fallbackUri = basics.uri;

      const r = parseRating(row.Rating);
      if (r !== null && entry.diaryRating === null) entry.diaryRating = r;

      const reviewText = row.Review?.trim();
      if (reviewText && !entry.reviewSnippet) {
        entry.reviewSnippet =
          reviewText.length > 420 ? `${reviewText.slice(0, 417)}...` : reviewText;
      }
    }
  }

  // 7. watchlist.csv -> solo queda en "watchlist" si no está ya en vistas
  if (buckets.watchlist) {
    for (const row of parseCsvRows(buckets.watchlist)) {
      const basics = extractRowBasics(row);
      if (!basics) continue;
      const key = makeFilmKey(basics.title, basics.releaseYear);
      if (entriesMap.has(key)) {
        // Ya fue vista; solo completamos URI canónico si faltaba
        const existing = entriesMap.get(key)!;
        if (basics.uri && !existing.canonicalUri) {
          existing.canonicalUri = basics.uri;
        }
        continue;
      }

      const entry = getOrCreateMutable(
        entriesMap,
        basics.title,
        basics.releaseYear,
        "watchlist"
      );
      if (basics.uri) entry.canonicalUri = basics.uri;
      const d = parseIsoDate(row.Date);
      if (d) entry.fallbackDate = d;
    }
  }

  const items: NormalizedLetterboxdItem[] = [];
  for (const [key, entry] of entriesMap.entries()) {
    const resolvedRating = entry.canonicalRating ?? entry.diaryRating;
    const resolvedUri = entry.canonicalUri ?? entry.fallbackUri;

    const extraRewatches = Math.max(0, entry.diaryLogsCount - 1);
    const totalRewatches = Math.max(entry.rewatchCount, extraRewatches);

    const isFavoriteOrLiked =
      likedFilmKeys.has(key) ||
      (resolvedUri !== null && favoriteUris.has(resolvedUri));

    const rewatchable =
      entry.status === "watched" &&
      (entry.rewatchable ||
        totalRewatches > 0 ||
        (isFavoriteOrLiked && (resolvedRating === null || resolvedRating >= 4.0)));

    const noteParts: string[] = [];
    if (entry.tags.size > 0) {
      noteParts.push(`Tags: ${Array.from(entry.tags).slice(0, 8).join(", ")}`);
    }
    if (entry.reviewSnippet) {
      noteParts.push(entry.reviewSnippet);
    }

    items.push({
      title: entry.title,
      releaseYear: entry.releaseYear,
      status: entry.status,
      userRating: resolvedRating,
      rewatchable,
      rewatchCount: totalRewatches,
      watchedDate:
        entry.status === "watched"
          ? (entry.watchedDate ?? entry.fallbackDate)
          : null,
      personalNotes: noteParts.length > 0 ? noteParts.join(" — ") : null,
      letterboxdUri: resolvedUri,
    });
  }

  // Priorizamos películas calificadas y vistas primero, luego watchlist
  items.sort((a, b) => {
    if (a.status !== b.status) return a.status === "watched" ? -1 : 1;
    if ((b.userRating ?? 0) !== (a.userRating ?? 0)) {
      return (b.userRating ?? 0) - (a.userRating ?? 0);
    }
    return (b.releaseYear ?? 0) - (a.releaseYear ?? 0);
  });

  const watchedCount = items.filter((i) => i.status === "watched").length;
  const watchlistCount = items.filter((i) => i.status === "watchlist").length;
  const ratedCount = items.filter((i) => i.userRating !== null).length;
  const rewatchCount = items.filter((i) => i.rewatchable).length;

  return {
    items,
    detectedUsername,
    detectedFiles,
    stats: {
      totalUnique: items.length,
      watchedCount,
      ratedCount,
      watchlistCount,
      rewatchCount,
    },
  };
}
