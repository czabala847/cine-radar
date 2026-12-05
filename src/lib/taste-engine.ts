import { eq } from "drizzle-orm";
import { getDb, isDatabaseConfigured } from "@/db";
import {
  tasteProfile,
  type ComputedTasteWeights,
  type MediaItem,
  type NamedEntity,
  type RuntimeBucketStat,
  type TasteProfile,
  type UserLibraryEntry,
  type WeightedSignal,
} from "@/db/schema";
import { DEFAULT_CO_PROVIDER_IDS } from "@/lib/providers-co";

export interface LibraryEntryWithMedia extends UserLibraryEntry {
  mediaItem: MediaItem;
}

export interface AffinityBreakdown {
  affinityPercent: number | null;
  isBlocked: boolean;
  blockedReason?: string;
  matchedReasons: string[];
  penalties: string[];
}

const COUNTRY_NAMES_ES: Record<string, string> = {
  AR: "Argentina",
  AU: "Australia",
  BE: "Bélgica",
  BR: "Brasil",
  CA: "Canadá",
  CL: "Chile",
  CN: "China",
  CO: "Colombia",
  CZ: "República Checa",
  DE: "Alemania",
  DK: "Dinamarca",
  ES: "España",
  FI: "Finlandia",
  FR: "Francia",
  GB: "Reino Unido",
  GR: "Grecia",
  HK: "Hong Kong",
  HU: "Hungría",
  IE: "Irlanda",
  IN: "India",
  IR: "Irán",
  IS: "Islandia",
  IT: "Italia",
  JP: "Japón",
  KR: "Corea del Sur",
  MX: "México",
  NL: "Países Bajos",
  NO: "Noruega",
  NZ: "Nueva Zelanda",
  PE: "Perú",
  PL: "Polonia",
  PT: "Portugal",
  RO: "Rumania",
  RU: "Rusia",
  SE: "Suecia",
  TH: "Tailandia",
  TR: "Turquía",
  TW: "Taiwán",
  UA: "Ucrania",
  US: "Estados Unidos",
  UY: "Uruguay",
  ZA: "Sudáfrica",
};

const LANGUAGE_NAMES_ES: Record<string, string> = {
  ar: "Árabe",
  cn: "Cantonés",
  cs: "Checo",
  da: "Danés",
  de: "Alemán",
  el: "Griego",
  en: "Inglés",
  es: "Español",
  fa: "Persa",
  fi: "Finés",
  fr: "Francés",
  he: "Hebreo",
  hi: "Hindi",
  hu: "Húngaro",
  id: "Indonesio",
  is: "Islandés",
  it: "Italiano",
  ja: "Japonés",
  ko: "Coreano",
  nl: "Neerlandés",
  no: "Noruego",
  pl: "Polaco",
  pt: "Portugués",
  ro: "Rumano",
  ru: "Ruso",
  sv: "Sueco",
  th: "Tailandés",
  tr: "Turco",
  uk: "Ucraniano",
  zh: "Chino mandarín",
};

// Keywords demasiado genéricas de metadatos de producción que aportan poco valor temático
const NOISY_KEYWORDS = new Set([
  "aftercreditsstinger",
  "duringcreditsstinger",
  "woman director",
  "independent film",
  "3d",
  "imax",
]);

export function formatCountryNameEs(code: string): string {
  const upper = code.trim().toUpperCase();
  if (COUNTRY_NAMES_ES[upper]) return COUNTRY_NAMES_ES[upper];
  try {
    const dn = new Intl.DisplayNames(["es-CO", "es"], { type: "region" });
    return dn.of(upper) || upper;
  } catch {
    return upper;
  }
}

export function formatLanguageNameEs(code: string): string {
  const lower = code.trim().toLowerCase();
  if (LANGUAGE_NAMES_ES[lower]) return LANGUAGE_NAMES_ES[lower];
  try {
    const dn = new Intl.DisplayNames(["es-CO", "es"], { type: "language" });
    const resolved = dn.of(lower);
    if (!resolved) return lower.toUpperCase();
    return resolved.charAt(0).toUpperCase() + resolved.slice(1);
  } catch {
    return lower.toUpperCase();
  }
}

function normalizeTextKey(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

/**
 * Convierte una calificación en escala Letterboxd (0.5 a 5.0) + marca de repetición
 * en un impulso de afinidad contrastando fuertemente notas altas (>= 4.0★) vs bajas (<= 2.5★).
 */
function ratingToImpulse(rating: number, rewatchable: boolean, globalAvg: number): number {
  let base = 0;

  if (rating >= 5.0) base = 2.15;
  else if (rating >= 4.5) base = 1.65;
  else if (rating >= 4.0) base = 1.1;
  else if (rating >= 3.5) {
    // Si el usuario califica duro (promedio bajo), un 3.5★ vale un poco más
    base = globalAvg <= 3.3 ? 0.45 : 0.2;
  } else if (rating >= 3.0) {
    base = globalAvg >= 3.9 ? -0.25 : -0.05;
  } else if (rating >= 2.5) base = -0.95;
  else if (rating >= 2.0) base = -1.35;
  else if (rating >= 1.5) base = -1.7;
  else if (rating >= 1.0) base = -1.95;
  else base = -2.2;

  if (rewatchable && rating >= 3.5) {
    base += 0.35;
  }

  return base;
}

interface SignalAccumulator {
  id: number | string;
  name: string;
  count: number;
  ratingSum: number;
  impulseSum: number;
  highCount: number; // >= 4.0★
  lowCount: number; // <= 2.5★
  dismissedCount: number;
}

class SignalBucket {
  private map = new Map<string, SignalAccumulator>();

  addRated(
    key: string,
    id: number | string,
    name: string,
    rating: number,
    impulse: number
  ) {
    const existing = this.map.get(key);
    if (existing) {
      existing.count += 1;
      existing.ratingSum += rating;
      existing.impulseSum += impulse;
      if (rating >= 4.0) existing.highCount += 1;
      if (rating <= 2.5) existing.lowCount += 1;
    } else {
      this.map.set(key, {
        id,
        name,
        count: 1,
        ratingSum: rating,
        impulseSum: impulse,
        highCount: rating >= 4.0 ? 1 : 0,
        lowCount: rating <= 2.5 ? 1 : 0,
        dismissedCount: 0,
      });
    }
  }

  addImplicitRewatch(key: string, id: number | string, name: string) {
    // Si marcó "para volver a ver" sin poner estrellas explícitas, equivale suavemente a ~4.2★
    this.addRated(key, id, name, 4.2, 0.9);
  }

  addDismissed(key: string, id: number | string, name: string) {
    const existing = this.map.get(key);
    if (existing) {
      existing.dismissedCount += 1;
      existing.impulseSum -= 0.45;
    } else {
      this.map.set(key, {
        id,
        name,
        count: 0,
        ratingSum: 0,
        impulseSum: -0.45,
        highCount: 0,
        lowCount: 0,
        dismissedCount: 1,
      });
    }
  }

  toSignals(options: {
    priorK: number;
    minRatedCount: number;
    direction: "positive" | "negative";
    limit: number;
    minAbsScore?: number;
  }): WeightedSignal[] {
    const {
      priorK,
      minRatedCount,
      direction,
      limit,
      minAbsScore = 10,
    } = options;

    const computed: WeightedSignal[] = [];

    for (const acc of this.map.values()) {
      if (direction === "positive") {
        if (acc.count < minRatedCount) continue;
        if (acc.highCount === 0 && acc.ratingSum / acc.count < 3.8) continue;
      } else {
        const totalNegativeEvidence = acc.lowCount + acc.dismissedCount;
        if (totalNegativeEvidence === 0) continue;
        if (acc.count + acc.dismissedCount < minRatedCount) continue;
      }

      const effectiveCount = Math.max(1, acc.count + acc.dismissedCount * 0.5);
      const dampedMean = acc.impulseSum / (effectiveCount + priorK);
      const frequencyBoost = 1 + 0.22 * Math.log2(effectiveCount);
      const rawScore = Math.round(
        Math.max(-100, Math.min(100, dampedMean * frequencyBoost * 52))
      );

      if (direction === "positive" && rawScore >= minAbsScore) {
        computed.push({
          id: acc.id,
          name: acc.name,
          score: rawScore,
          count: acc.count,
          avgRating:
            acc.count > 0 ? Number((acc.ratingSum / acc.count).toFixed(2)) : 0,
        });
      } else if (direction === "negative" && rawScore <= -minAbsScore) {
        computed.push({
          id: acc.id,
          name: acc.name,
          score: rawScore,
          count: acc.count > 0 ? acc.count : acc.dismissedCount,
          avgRating:
            acc.count > 0 ? Number((acc.ratingSum / acc.count).toFixed(2)) : 2.0,
        });
      }
    }

    computed.sort((a, b) =>
      direction === "positive"
        ? b.score - a.score || b.count - a.count || b.avgRating - a.avgRating
        : a.score - b.score || b.count - a.count || a.avgRating - b.avgRating
    );

    return computed.slice(0, limit);
  }
}

/**
 * Analiza todas las entradas de la biblioteca personal y construye el perfil matemático de gustos.
 */
export function computeTasteWeightsFromLibrary(
  entries: LibraryEntryWithMedia[]
): ComputedTasteWeights {
  const watchedEntries = entries.filter((e) => e.status === "watched");
  const dismissedEntries = entries.filter((e) => e.status === "dismissed");
  const ratedEntries = watchedEntries.filter(
    (e): e is LibraryEntryWithMedia & { userRating: number } =>
      typeof e.userRating === "number" && e.userRating >= 0.5
  );

  const totalWatched = watchedEntries.length;
  const moviesWatched = watchedEntries.filter(
    (e) => e.mediaItem.mediaType === "movie"
  ).length;
  const seriesWatched = watchedEntries.filter(
    (e) => e.mediaItem.mediaType === "tv"
  ).length;

  const totalRated = ratedEntries.length;
  const highRatedCount = ratedEntries.filter((e) => e.userRating >= 4.0).length;
  const lowRatedCount = ratedEntries.filter((e) => e.userRating <= 2.5).length;

  const averageRating =
    totalRated > 0
      ? Number(
          (
            ratedEntries.reduce((acc, item) => acc + item.userRating, 0) /
            totalRated
          ).toFixed(2)
        )
      : 0;

  const genreBucket = new SignalBucket();
  const keywordBucket = new SignalBucket();
  const directorBucket = new SignalBucket();
  const countryBucket = new SignalBucket();
  const languageBucket = new SignalBucket();
  const decadeBucket = new SignalBucket();

  const runtimeAccum: Record<
    "short" | "medium" | "long",
    { label: string; count: number; ratingSum: number; impulseSum: number }
  > = {
    short: { label: "Cortas (< 100 min)", count: 0, ratingSum: 0, impulseSum: 0 },
    medium: {
      label: "Estándar (100–135 min)",
      count: 0,
      ratingSum: 0,
      impulseSum: 0,
    },
    long: { label: "Épicas (> 135 min)", count: 0, ratingSum: 0, impulseSum: 0 },
  };

  let highRatedRuntimeSum = 0;
  let highRatedRuntimeCount = 0;

  for (const entry of watchedEntries) {
    const media = entry.mediaItem;
    const hasExplicitRating =
      typeof entry.userRating === "number" && entry.userRating >= 0.5;

    if (!hasExplicitRating && !entry.rewatchable) {
      continue;
    }

    const rating = hasExplicitRating ? entry.userRating! : 4.2;
    const impulse = hasExplicitRating
      ? ratingToImpulse(rating, entry.rewatchable, averageRating || 3.5)
      : 0.9;

    const recordSignal = (
      bucket: SignalBucket,
      key: string,
      id: number | string,
      name: string
    ) => {
      if (hasExplicitRating) {
        bucket.addRated(key, id, name, rating, impulse);
      } else {
        bucket.addImplicitRewatch(key, id, name);
      }
    };

    for (const genre of media.genres ?? []) {
      if (!genre?.name) continue;
      recordSignal(
        genreBucket,
        normalizeTextKey(genre.name),
        genre.id,
        genre.name
      );
    }

    for (const kw of media.keywords ?? []) {
      const cleanName = kw?.name?.trim();
      if (!cleanName) continue;
      const normKey = normalizeTextKey(cleanName);
      if (NOISY_KEYWORDS.has(normKey)) continue;
      recordSignal(keywordBucket, normKey, kw.id, cleanName);
    }

    for (const dir of media.directorsOrCreators ?? []) {
      if (!dir?.name) continue;
      recordSignal(
        directorBucket,
        `dir:${dir.id || normalizeTextKey(dir.name)}`,
        dir.id,
        dir.name
      );
    }

    for (const country of (media.originCountries ?? []).slice(0, 2)) {
      if (!country) continue;
      const upper = country.trim().toUpperCase();
      recordSignal(
        countryBucket,
        `country:${upper}`,
        upper,
        formatCountryNameEs(upper)
      );
    }

    if (media.originalLanguage) {
      const lang = media.originalLanguage.trim().toLowerCase();
      recordSignal(
        languageBucket,
        `lang:${lang}`,
        lang,
        formatLanguageNameEs(lang)
      );
    }

    if (media.releaseYear && media.releaseYear >= 1920) {
      const decade = `${Math.floor(media.releaseYear / 10) * 10}s`;
      recordSignal(decadeBucket, `decade:${decade}`, decade, decade);
    }

    if (
      media.mediaType === "movie" &&
      media.runtimeMinutes &&
      media.runtimeMinutes >= 40
    ) {
      const bucketKey: "short" | "medium" | "long" =
        media.runtimeMinutes < 100
          ? "short"
          : media.runtimeMinutes <= 135
            ? "medium"
            : "long";
      runtimeAccum[bucketKey].count += 1;
      runtimeAccum[bucketKey].ratingSum += rating;
      runtimeAccum[bucketKey].impulseSum += impulse;

      if (rating >= 4.0) {
        highRatedRuntimeSum += media.runtimeMinutes;
        highRatedRuntimeCount += 1;
      }
    }
  }

  // Las películas o series descartadas ("No me interesa") aportan evidencia suave de rechazo
  for (const entry of dismissedEntries) {
    const media = entry.mediaItem;
    for (const genre of media.genres ?? []) {
      if (!genre?.name) continue;
      genreBucket.addDismissed(
        normalizeTextKey(genre.name),
        genre.id,
        genre.name
      );
    }
    for (const kw of media.keywords ?? []) {
      const cleanName = kw?.name?.trim();
      if (!cleanName) continue;
      const normKey = normalizeTextKey(cleanName);
      if (NOISY_KEYWORDS.has(normKey)) continue;
      keywordBucket.addDismissed(normKey, kw.id, cleanName);
    }
  }

  // Umbrales adaptativos según el tamaño del historial calificado
  const minCommonCount = totalRated >= 25 ? 2 : 1;
  const minKeywordCount = totalRated >= 30 ? 2 : 1;

  let favoriteDirectors = directorBucket.toSignals({
    priorK: 1.4,
    minRatedCount: totalRated >= 18 ? 2 : 1,
    direction: "positive",
    limit: 10,
    minAbsScore: 12,
  });

  // Si aún tiene pocos directores repetidos, completamos con directores de obras 4.5★–5.0★
  if (favoriteDirectors.length < 5 && totalRated > 0) {
    favoriteDirectors = directorBucket.toSignals({
      priorK: 1.4,
      minRatedCount: 1,
      direction: "positive",
      limit: 8,
      minAbsScore: 14,
    });
  }

  const favoriteKeywords = keywordBucket.toSignals({
    priorK: 1.6,
    minRatedCount: minKeywordCount,
    direction: "positive",
    limit: 20,
    minAbsScore: 10,
  });

  const dislikedKeywords = keywordBucket.toSignals({
    priorK: 1.5,
    minRatedCount: totalRated >= 40 ? 2 : 1,
    direction: "negative",
    limit: 12,
    minAbsScore: 10,
  });

  const favoriteGenres = genreBucket.toSignals({
    priorK: 2.0,
    minRatedCount: minCommonCount,
    direction: "positive",
    limit: 8,
    minAbsScore: 8,
  });

  const dislikedGenres = genreBucket.toSignals({
    priorK: 1.8,
    minRatedCount: minCommonCount,
    direction: "negative",
    limit: 6,
    minAbsScore: 8,
  });

  const favoriteCountries = countryBucket.toSignals({
    priorK: 2.0,
    minRatedCount: minCommonCount,
    direction: "positive",
    limit: 8,
    minAbsScore: 8,
  });

  const favoriteLanguages = languageBucket.toSignals({
    priorK: 2.0,
    minRatedCount: minCommonCount,
    direction: "positive",
    limit: 6,
    minAbsScore: 8,
  });

  const favoriteDecades = decadeBucket.toSignals({
    priorK: 1.8,
    minRatedCount: minCommonCount,
    direction: "positive",
    limit: 6,
    minAbsScore: 6,
  });

  const runtimeBuckets: RuntimeBucketStat[] = (
    ["short", "medium", "long"] as const
  ).map((b) => ({
    bucket: b,
    label: runtimeAccum[b].label,
    count: runtimeAccum[b].count,
    avgRating:
      runtimeAccum[b].count > 0
        ? Number(
            (runtimeAccum[b].ratingSum / runtimeAccum[b].count).toFixed(2)
          )
        : 0,
  }));

  let preferredRuntimeBucket: "short" | "medium" | "long" | "any" = "any";
  const qualifiedRuntime = (["short", "medium", "long"] as const)
    .filter((b) => runtimeAccum[b].count >= (totalRated >= 15 ? 2 : 1))
    .map((b) => ({
      bucket: b,
      score: runtimeAccum[b].impulseSum / (runtimeAccum[b].count + 1.5),
      avg: runtimeAccum[b].ratingSum / runtimeAccum[b].count,
    }))
    .sort((a, b) => b.score - a.score);

  if (qualifiedRuntime.length >= 2) {
    const top = qualifiedRuntime[0];
    const second = qualifiedRuntime[1];
    if (top.score > 0.25 && top.score - second.score >= 0.18) {
      preferredRuntimeBucket = top.bucket;
    }
  } else if (qualifiedRuntime.length === 1 && qualifiedRuntime[0].avg >= 4.0) {
    preferredRuntimeBucket = qualifiedRuntime[0].bucket;
  }

  const preferredRuntimeAvgMinutes =
    highRatedRuntimeCount > 0
      ? Math.round(highRatedRuntimeSum / highRatedRuntimeCount)
      : null;

  return {
    calculatedAt: new Date().toISOString(),
    totalRated,
    totalWatched,
    moviesWatched,
    seriesWatched,
    highRatedCount,
    lowRatedCount,
    averageRating,
    favoriteGenres,
    dislikedGenres,
    favoriteKeywords,
    dislikedKeywords,
    favoriteDirectors,
    favoriteCountries,
    favoriteLanguages,
    favoriteDecades,
    preferredRuntimeBucket,
    preferredRuntimeAvgMinutes,
    runtimeBuckets,
  };
}

/**
 * Evalúa qué tanta afinidad tiene un título candidato con el ADN y las reglas personales del usuario.
 */
export function scoreMediaAffinity(
  candidate: {
    genres?: NamedEntity[];
    keywords?: NamedEntity[];
    directorsOrCreators?: NamedEntity[];
    originCountries?: string[];
    originalLanguage?: string | null;
    releaseYear?: number | null;
    runtimeMinutes?: number | null;
    tmdbVoteAverage?: number | null;
    overview?: string | null;
  },
  profile: Pick<
    TasteProfile,
    | "blockedGenres"
    | "blockedKeywords"
    | "customTastePrompt"
    | "computedWeights"
  > | null
): AffinityBreakdown {
  if (!profile) {
    return {
      affinityPercent: null,
      isBlocked: false,
      matchedReasons: [],
      penalties: [],
    };
  }

  const blockedGenreSet = new Set(
    (profile.blockedGenres ?? []).map(normalizeTextKey).filter(Boolean)
  );
  const blockedKeywordSet = new Set(
    (profile.blockedKeywords ?? []).map(normalizeTextKey).filter(Boolean)
  );

  for (const g of candidate.genres ?? []) {
    if (blockedGenreSet.has(normalizeTextKey(g.name))) {
      return {
        affinityPercent: 0,
        isBlocked: true,
        blockedReason: `Género bloqueado: ${g.name}`,
        matchedReasons: [],
        penalties: [`Género bloqueado: ${g.name}`],
      };
    }
  }

  for (const kw of candidate.keywords ?? []) {
    if (blockedKeywordSet.has(normalizeTextKey(kw.name))) {
      return {
        affinityPercent: 0,
        isBlocked: true,
        blockedReason: `Etiqueta bloqueada: ${kw.name}`,
        matchedReasons: [],
        penalties: [`Etiqueta bloqueada: ${kw.name}`],
      };
    }
  }

  const weights = profile.computedWeights;
  if (!weights || weights.totalRated === 0) {
    return {
      affinityPercent: null,
      isBlocked: false,
      matchedReasons: [],
      penalties: [],
    };
  }

  let points = 56; // Línea base neutral para un título no visto
  const matchedReasons: string[] = [];
  const penalties: string[] = [];

  // 1. Directores / Creadores fetiche (alto impacto de autor)
  const favDirMap = new Map(
    weights.favoriteDirectors.map((d) => [normalizeTextKey(d.name), d])
  );
  const matchedDirs: string[] = [];
  for (const dir of candidate.directorsOrCreators ?? []) {
    const hit = favDirMap.get(normalizeTextKey(dir.name));
    if (hit) {
      points += Math.min(18, 9 + hit.score * 0.16);
      matchedDirs.push(dir.name);
    }
  }
  if (matchedDirs.length > 0) {
    matchedReasons.push(`Dirección/Creación afín: ${matchedDirs.join(", ")}`);
  }

  // 2. Keywords de TMDB (tono, subtemas y ritmo)
  const favKwMap = new Map(
    weights.favoriteKeywords.map((k) => [normalizeTextKey(k.name), k])
  );
  const disKwMap = new Map(
    weights.dislikedKeywords.map((k) => [normalizeTextKey(k.name), k])
  );
  const matchedKws: string[] = [];
  const dislikedKws: string[] = [];
  let kwBonus = 0;
  let kwPenalty = 0;

  for (const kw of candidate.keywords ?? []) {
    const norm = normalizeTextKey(kw.name);
    const fav = favKwMap.get(norm);
    if (fav) {
      kwBonus += Math.min(9, 3.5 + fav.score * 0.08);
      matchedKws.push(kw.name);
    }
    const dis = disKwMap.get(norm);
    if (dis) {
      kwPenalty += Math.min(10, 4 + Math.abs(dis.score) * 0.08);
      dislikedKws.push(kw.name);
    }
  }
  points += Math.min(22, kwBonus);
  points -= Math.min(18, kwPenalty);
  if (matchedKws.length > 0) {
    matchedReasons.push(`Temáticas que sueles amar: ${matchedKws.slice(0, 3).join(", ")}`);
  }
  if (dislikedKws.length > 0) {
    penalties.push(`Subtemas de baja afinidad: ${dislikedKws.slice(0, 2).join(", ")}`);
  }

  // 3. Géneros favoritos vs castigados (por ID de TMDB o por nombre normalizado)
  const favGenreMap = new Map(
    weights.favoriteGenres.map((g) => [normalizeTextKey(g.name), g])
  );
  const favGenreIdMap = new Map(
    weights.favoriteGenres
      .filter((g) => typeof g.id === "number")
      .map((g) => [Number(g.id), g])
  );
  const disGenreMap = new Map(
    weights.dislikedGenres.map((g) => [normalizeTextKey(g.name), g])
  );
  const disGenreIdMap = new Map(
    weights.dislikedGenres
      .filter((g) => typeof g.id === "number")
      .map((g) => [Number(g.id), g])
  );
  const matchedGenres: string[] = [];
  let genreDelta = 0;

  for (const g of candidate.genres ?? []) {
    const norm = normalizeTextKey(g.name);
    const fav =
      (typeof g.id === "number" ? favGenreIdMap.get(g.id) : undefined) ??
      favGenreMap.get(norm);
    if (fav) {
      genreDelta += Math.min(8, 3 + fav.score * 0.07);
      matchedGenres.push(fav.name || g.name);
    }
    const dis =
      (typeof g.id === "number" ? disGenreIdMap.get(g.id) : undefined) ??
      disGenreMap.get(norm);
    if (dis) {
      genreDelta -= Math.min(12, 4 + Math.abs(dis.score) * 0.1);
      penalties.push(`Género que sueles calificar bajo: ${dis.name || g.name}`);
    }
  }
  points += Math.max(-16, Math.min(15, genreDelta));
  if (matchedGenres.length > 0) {
    matchedReasons.push(`Géneros favoritos: ${matchedGenres.slice(0, 2).join(", ")}`);
  }

  // 4. País e idioma original
  const favCountryMap = new Map(
    weights.favoriteCountries.map((c) => [String(c.id).toUpperCase(), c])
  );
  for (const code of (candidate.originCountries ?? []).slice(0, 2)) {
    const hit = favCountryMap.get(code.toUpperCase());
    if (hit) {
      points += Math.min(6, 2 + hit.score * 0.05);
      if (code.toUpperCase() !== "US") {
        matchedReasons.push(`Cine/TV de ${hit.name}`);
      }
      break;
    }
  }

  if (candidate.originalLanguage) {
    const favLang = weights.favoriteLanguages.find(
      (l) => String(l.id).toLowerCase() === candidate.originalLanguage?.toLowerCase()
    );
    if (favLang) {
      points += Math.min(4, 1.5 + favLang.score * 0.04);
    }
  }

  // 5. Década y duración preferida
  if (candidate.releaseYear) {
    const decade = `${Math.floor(candidate.releaseYear / 10) * 10}s`;
    const favDecade = weights.favoriteDecades.find((d) => d.name === decade);
    if (favDecade) {
      points += Math.min(4, 1 + favDecade.score * 0.04);
    }
  }

  if (
    candidate.runtimeMinutes &&
    weights.preferredRuntimeBucket &&
    weights.preferredRuntimeBucket !== "any"
  ) {
    const candidateBucket =
      candidate.runtimeMinutes < 100
        ? "short"
        : candidate.runtimeMinutes <= 135
          ? "medium"
          : "long";
    if (candidateBucket === weights.preferredRuntimeBucket) {
      points += 3;
    }
  }

  // 6. Ajuste ligero de calidad comunitaria TMDB para desempatar
  if (typeof candidate.tmdbVoteAverage === "number" && candidate.tmdbVoteAverage > 0) {
    points += (candidate.tmdbVoteAverage - 6.8) * 2.2;
  }

  const affinityPercent = Math.round(Math.max(18, Math.min(99, points)));

  return {
    affinityPercent,
    isBlocked: false,
    matchedReasons,
    penalties,
  };
}

/**
 * Obtiene (o inicializa) la fila única `id = 1` de `taste_profile` en Neon,
 * calculando automáticamente `computedWeights` si aún no existe o si se solicita recálculo.
 */
export async function getOrComputeTasteProfile(options?: {
  forceRecompute?: boolean;
}): Promise<TasteProfile> {
  if (!isDatabaseConfigured()) {
    return {
      id: 1,
      letterboxdUsername: null,
      activeProviders: DEFAULT_CO_PROVIDER_IDS,
      customTastePrompt: null,
      blockedGenres: [],
      blockedKeywords: [],
      computedWeights: null,
      lastRssSyncAt: null,
      updatedAt: new Date(),
    };
  }

  const db = getDb();
  const existing = await db.query.tasteProfile.findFirst({
    where: eq(tasteProfile.id, 1),
  });

  const needsCompute =
    Boolean(options?.forceRecompute) || !existing || !existing.computedWeights;

  if (!needsCompute && existing) {
    return existing;
  }

  return recomputeAndSaveTasteProfile();
}

/**
 * Recorre `user_library` + `media_items` en Neon, recalcula `computedWeights`
 * y guarda el resultado en `taste_profile (id = 1)` preservando reglas personalizadas.
 */
export async function recomputeAndSaveTasteProfile(): Promise<TasteProfile> {
  const db = getDb();

  const entries = await db.query.userLibrary.findMany({
    with: { mediaItem: true },
  });

  const validEntries: LibraryEntryWithMedia[] = entries.filter(
    (e): e is LibraryEntryWithMedia => Boolean(e.mediaItem)
  );

  const computedWeights = computeTasteWeightsFromLibrary(validEntries);
  const now = new Date();

  const [saved] = await db
    .insert(tasteProfile)
    .values({
      id: 1,
      activeProviders: DEFAULT_CO_PROVIDER_IDS,
      blockedGenres: [],
      blockedKeywords: [],
      computedWeights,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: tasteProfile.id,
      set: {
        computedWeights,
        updatedAt: now,
      },
    })
    .returning();

  return saved;
}
