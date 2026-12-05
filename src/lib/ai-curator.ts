import { GoogleGenAI, Type } from "@google/genai";
import type {
  CoProviderEntry,
  MediaType,
  NamedEntity,
  TasteProfile,
} from "@/db/schema";
import { formatCountryNameEs } from "@/lib/taste-engine";

export type DecideTimeSlot = "under_100" | "under_120" | "short_series" | "any";

export interface DecideCandidate {
  candidateKey: string; // `${mediaType}:${tmdbId}`
  tmdbId: number;
  mediaType: MediaType;
  title: string;
  originalTitle: string | null;
  releaseYear: number | null;
  runtimeMinutes: number | null;
  numberOfSeasons: number | null;
  overview: string | null;
  posterPath: string | null;
  backdropPath: string | null;
  originalLanguage: string | null;
  originCountries: string[];
  genres: NamedEntity[];
  keywords: NamedEntity[];
  directorsOrCreators: NamedEntity[];
  tmdbVoteAverage: number | null;
  tmdbVoteCount: number | null;
  coProviders: CoProviderEntry[];
  inWatchlist: boolean;
  affinityPercent: number;
  matchedReasons: string[];
  moodBonus: number;
  finalScore: number;
}

export interface CuratedDecisionPick {
  candidateKey: string;
  rank: 1 | 2 | 3;
  badgeLabel: string;
  whyForYou: string;
  aiGenerated: boolean;
  candidate: DecideCandidate;
}

export interface CuratedDecisionResult {
  picks: CuratedDecisionPick[];
  curatorHeadline: string;
  usedGemini: boolean;
}

export interface MoodSignalHints {
  movieGenreIds: number[];
  tvGenreIds: number[];
  preferredCountries: string[];
  preferredLanguages: string[];
  keywordsEsEn: string[];
}

function normalizeClean(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

const MOOD_RULES: Array<{
  patterns: string[];
  movieGenres?: number[];
  tvGenres?: number[];
  countries?: string[];
  languages?: string[];
  keywords?: string[];
}> = [
  {
    patterns: ["thriller", "suspenso", "suspense", "tension", "intriga", "psicologic"],
    movieGenres: [53, 9648],
    tvGenres: [9648, 80],
    keywords: [
      "psychological thriller",
      "suspense",
      "twist",
      "paranoia",
      "mystery",
      "mindbender",
      "neo-noir",
    ],
  },
  {
    patterns: ["ciencia ficcion", "sci-fi", "scifi", "espacio", "futur", "distop"],
    movieGenres: [878],
    tvGenres: [10765],
    keywords: [
      "dystopia",
      "space",
      "time travel",
      "artificial intelligence",
      "sci-fi",
      "cyberpunk",
      "alien",
    ],
  },
  {
    patterns: ["crimen", "policial", "detective", "asesin", "mafia", "noir"],
    movieGenres: [80, 9648],
    tvGenres: [80, 9648],
    keywords: ["detective", "murder", "investigation", "crime", "noir", "heist", "serial killer"],
  },
  {
    patterns: ["comedia", "reir", "divertid", "liger", "humor", "relajad", "desconectar"],
    movieGenres: [35],
    tvGenres: [35],
    keywords: ["dark comedy", "satire", "wit", "buddy", "feel-good", "comedy"],
  },
  {
    patterns: ["terror", "miedo", "horror", "escalofri", "sobrenatural"],
    movieGenres: [27, 53],
    tvGenres: [9648],
    keywords: ["horror", "folk horror", "supernatural", "haunted", "psychological horror"],
  },
  {
    patterns: ["drama", "emotiv", "llorar", "profund", "human", "intimo", "intima"],
    movieGenres: [18],
    tvGenres: [18],
    keywords: ["character study", "family relationships", "grief", "coming of age", "melancholy"],
  },
  {
    patterns: ["accion", "adrenalina", "ritmo rapido", "explosiv", "aventura"],
    movieGenres: [28, 12],
    tvGenres: [10759],
    keywords: ["chase", "survival", "revenge", "martial arts", "action"],
  },
  {
    patterns: ["animad", "animacion", "anime"],
    movieGenres: [16],
    tvGenres: [16],
    keywords: ["anime", "animation", "adult animation"],
  },
  {
    patterns: ["documental", "hechos reales", "historia real", "biograf"],
    movieGenres: [99, 36],
    tvGenres: [99],
    keywords: ["biography", "based on true story", "true crime", "historical"],
  },
  {
    patterns: ["romanc", "amor", "pareja"],
    movieGenres: [10749, 18],
    tvGenres: [18],
    keywords: ["romance", "love", "relationship"],
  },
  {
    patterns: ["fantasia", "magia", "epica", "epico", "mundos"],
    movieGenres: [14, 12],
    tvGenres: [10765],
    keywords: ["fantasy", "mythology", "magic", "worldbuilding"],
  },
  {
    patterns: ["lento", "contemplativ", "autor", "indie", "atmosfer"],
    movieGenres: [18, 9648],
    tvGenres: [18],
    keywords: ["slow burn", "atmospheric", "surrealism", "existential", "arthouse"],
  },
  {
    patterns: ["corean", "corea", "k-drama"],
    countries: ["KR"],
    languages: ["ko"],
  },
  {
    patterns: ["japones", "japon", "anime"],
    countries: ["JP"],
    languages: ["ja"],
  },
  {
    patterns: ["europe", "frances", "español", "espanol", "britanic", "nordic", "danes"],
    countries: ["FR", "ES", "GB", "DK", "SE", "NO", "DE", "IT"],
    languages: ["fr", "es", "da", "sv", "de", "it"],
  },
  {
    patterns: ["latino", "colombian", "argentin", "mexican"],
    countries: ["CO", "AR", "MX", "CL", "BR"],
    languages: ["es", "pt"],
  },
];

export function extractMoodSignals(moodPrompt?: string | null): MoodSignalHints {
  const hints: MoodSignalHints = {
    movieGenreIds: [],
    tvGenreIds: [],
    preferredCountries: [],
    preferredLanguages: [],
    keywordsEsEn: [],
  };

  if (!moodPrompt?.trim()) return hints;
  const norm = normalizeClean(moodPrompt);

  for (const rule of MOOD_RULES) {
    if (rule.patterns.some((p) => norm.includes(p))) {
      if (rule.movieGenres) hints.movieGenreIds.push(...rule.movieGenres);
      if (rule.tvGenres) hints.tvGenreIds.push(...rule.tvGenres);
      if (rule.countries) hints.preferredCountries.push(...rule.countries);
      if (rule.languages) hints.preferredLanguages.push(...rule.languages);
      if (rule.keywords) hints.keywordsEsEn.push(...rule.keywords);
    }
  }

  // También extraemos tokens libres de 4+ letras para buscar coincidencias en sinopsis/keywords
  const freeTokens = norm
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4 && !["algo", "para", "como", "pero", "nada", "menos", "quiero", "ganas", "peli", "serie", "ver"].includes(w));

  hints.movieGenreIds = Array.from(new Set(hints.movieGenreIds));
  hints.tvGenreIds = Array.from(new Set(hints.tvGenreIds));
  hints.preferredCountries = Array.from(new Set(hints.preferredCountries));
  hints.preferredLanguages = Array.from(new Set(hints.preferredLanguages));
  hints.keywordsEsEn = Array.from(new Set([...hints.keywordsEsEn, ...freeTokens]));

  return hints;
}

export function scoreCandidateMoodBonus(
  candidate: {
    mediaType: MediaType;
    title: string;
    overview: string | null;
    genres: NamedEntity[];
    keywords: NamedEntity[];
    originCountries: string[];
    originalLanguage: string | null;
  },
  moodPrompt?: string | null,
  customTastePrompt?: string | null
): { bonus: number; moodMatches: string[] } {
  const combinedPrompt = [moodPrompt?.trim(), customTastePrompt?.trim()]
    .filter(Boolean)
    .join(" ");
  if (!combinedPrompt) return { bonus: 0, moodMatches: [] };

  const primaryHints = extractMoodSignals(moodPrompt);
  const customHints = extractMoodSignals(customTastePrompt);

  let bonus = 0;
  const moodMatches: string[] = [];

  const targetGenreIds = new Set([
    ...(candidate.mediaType === "movie"
      ? primaryHints.movieGenreIds
      : primaryHints.tvGenreIds),
  ]);

  for (const g of candidate.genres) {
    if (targetGenreIds.has(g.id)) {
      bonus += 7;
      moodMatches.push(g.name);
    }
  }

  if (
    primaryHints.preferredCountries.some((c) =>
      candidate.originCountries.map((oc) => oc.toUpperCase()).includes(c)
    ) ||
    (candidate.originalLanguage &&
      primaryHints.preferredLanguages.includes(
        candidate.originalLanguage.toLowerCase()
      ))
  ) {
    bonus += 9;
    if (candidate.originCountries[0]) {
      moodMatches.push(`origen ${formatCountryNameEs(candidate.originCountries[0])}`);
    }
  } else if (
    customHints.preferredCountries.some((c) =>
      candidate.originCountries.map((oc) => oc.toUpperCase()).includes(c)
    )
  ) {
    bonus += 3.5;
  }

  const searchableText = normalizeClean(
    [
      candidate.title,
      candidate.overview ?? "",
      ...candidate.keywords.map((k) => k.name),
      ...candidate.genres.map((g) => g.name),
    ].join(" ")
  );

  let kwHits = 0;
  for (const token of primaryHints.keywordsEsEn) {
    if (searchableText.includes(normalizeClean(token))) {
      kwHits += 1;
      if (kwHits <= 2) moodMatches.push(token);
    }
  }
  bonus += Math.min(12, kwHits * 4);

  let customHits = 0;
  for (const token of customHints.keywordsEsEn) {
    if (searchableText.includes(normalizeClean(token))) {
      customHits += 1;
    }
  }
  bonus += Math.min(6, customHits * 2);

  return {
    bonus: Math.min(24, Math.round(bonus)),
    moodMatches: Array.from(new Set(moodMatches)).slice(0, 3),
  };
}

function buildDeterministicExplanation(
  candidate: DecideCandidate,
  rank: 1 | 2 | 3,
  moodPrompt?: string | null
): { badgeLabel: string; whyForYou: string } {
  const parts: string[] = [];

  if (candidate.inWatchlist) {
    parts.push("Ya la tenías guardada en tu Watchlist y hoy está disponible en tus suscripciones de Colombia");
  }

  if (candidate.matchedReasons.length > 0) {
    parts.push(candidate.matchedReasons.slice(0, 2).join(" · "));
  } else if (candidate.genres.length > 0) {
    parts.push(
      `Destaca en ${candidate.genres
        .slice(0, 2)
        .map((g) => g.name)
        .join(" y ")}`
    );
  }

  if (candidate.directorsOrCreators.length > 0 && !parts.join(" ").includes("Dirección")) {
    const label = candidate.mediaType === "movie" ? "Dirigida por" : "Creada por";
    parts.push(`${label} ${candidate.directorsOrCreators[0].name}`);
  }

  if (candidate.mediaType === "movie" && candidate.runtimeMinutes) {
    parts.push(`${candidate.runtimeMinutes} min de metraje`);
  } else if (candidate.mediaType === "tv" && candidate.numberOfSeasons) {
    parts.push(
      `${candidate.numberOfSeasons} ${
        candidate.numberOfSeasons === 1 ? "temporada" : "temporadas"
      }`
    );
  }

  const badgeLabel = candidate.inWatchlist
    ? "Oro de tu Watchlist"
    : rank === 1
      ? "Mejor Match con tu ADN"
      : rank === 2
        ? moodPrompt?.trim()
          ? "Clavada para tu antojo"
          : "Apuesta de Autor / Crítica"
        : "Joya para variar el ritmo";

  const whyForYou =
    parts.length > 0
      ? `${parts.join(". ")}.`
      : "Encaja sólidamente con las calificaciones altas de tu biblioteca y tiene gran recepción crítica.";

  return { badgeLabel, whyForYou };
}

function selectThreeDiverseCandidates(candidates: DecideCandidate[]): DecideCandidate[] {
  if (candidates.length <= 3) return candidates;

  const chosen: DecideCandidate[] = [];
  const usedPrimaryGenres = new Set<number>();
  const usedDirectors = new Set<string>();

  for (const cand of candidates) {
    if (chosen.length >= 3) break;
    const primaryGenre = cand.genres[0]?.id;
    const primaryDir = cand.directorsOrCreators[0]?.name.toLowerCase();

    // El #1 siempre es el puntaje máximo absoluto
    if (chosen.length === 0) {
      chosen.push(cand);
      if (primaryGenre) usedPrimaryGenres.add(primaryGenre);
      if (primaryDir) usedDirectors.add(primaryDir);
      continue;
    }

    // Evitamos repetir exactamente el mismo director; y para #3 procuramos variar matiz de género si hay margen
    if (primaryDir && usedDirectors.has(primaryDir)) continue;
    if (chosen.length === 2 && primaryGenre && usedPrimaryGenres.has(primaryGenre)) {
      const scoreGap = chosen[0].finalScore - cand.finalScore;
      if (scoreGap > 4) continue;
    }

    chosen.push(cand);
    if (primaryGenre) usedPrimaryGenres.add(primaryGenre);
    if (primaryDir) usedDirectors.add(primaryDir);
  }

  // Si el filtro de diversidad dejó menos de 3, rellenamos por puntaje estricto
  for (const cand of candidates) {
    if (chosen.length >= 3) break;
    if (!chosen.some((c) => c.candidateKey === cand.candidateKey)) {
      chosen.push(cand);
    }
  }

  return chosen.slice(0, 3);
}

export async function curateTopThreePicks(params: {
  candidates: DecideCandidate[];
  profile: TasteProfile;
  topAnchors: string[];
  moodPrompt?: string | null;
  timeSlot: DecideTimeSlot;
}): Promise<CuratedDecisionResult> {
  const { candidates, profile, topAnchors, moodPrompt, timeSlot } = params;

  if (candidates.length === 0) {
    return {
      picks: [],
      curatorHeadline: "No encontramos títulos disponibles con esos filtros exactos.",
      usedGemini: false,
    };
  }

  const topPool = candidates.slice(0, 12);
  const apiKey = process.env.GEMINI_API_KEY?.trim();

  if (apiKey && topPool.length >= 3) {
    try {
      const ai = new GoogleGenAI({ apiKey });
      const modelName = process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash";

      const weights = profile.computedWeights;
      const favGenres = (weights?.favoriteGenres ?? [])
        .slice(0, 5)
        .map((g) => g.name)
        .join(", ");
      const favKeywords = (weights?.favoriteKeywords ?? [])
        .slice(0, 8)
        .map((k) => k.name)
        .join(", ");
      const favDirectors = (weights?.favoriteDirectors ?? [])
        .slice(0, 5)
        .map((d) => d.name)
        .join(", ");
      const disliked = [
        ...(weights?.dislikedGenres ?? []).slice(0, 3).map((g) => g.name),
        ...(weights?.dislikedKeywords ?? []).slice(0, 4).map((k) => k.name),
      ].join(", ");

      const candidateDigest = topPool.map((c) => ({
        candidateKey: c.candidateKey,
        title: c.title,
        year: c.releaseYear,
        type: c.mediaType === "movie" ? "Película" : "Serie",
        runtimeMin: c.runtimeMinutes,
        seasons: c.numberOfSeasons,
        country: c.originCountries.slice(0, 2).join("/"),
        directors: c.directorsOrCreators.map((d) => d.name).join(", "),
        genres: c.genres.map((g) => g.name).join(", "),
        keywords: c.keywords
          .slice(0, 6)
          .map((k) => k.name)
          .join(", "),
        inUserWatchlist: c.inWatchlist,
        affinityPercent: c.affinityPercent,
        platformsCO: c.coProviders.map((p) => p.providerName).join(", "),
        synopsis: (c.overview ?? "").slice(0, 220),
      }));

      const prompt = [
        "Eres el curador cinematográfico personal de CineRadar en Colombia.",
        "Tu misión: eliminar la parálisis por análisis eligiendo EXACTAMENTE 3 opciones ganadoras de la lista cerrada `candidatos_verificados_co`.",
        "REGLAS ESTRICTAS:",
        "1. SOLO puedes elegir `candidateKey` que existan exactamente en `candidatos_verificados_co` (todos ya están verificados hoy en streaming de Colombia y el usuario NO los ha visto).",
        "2. Sin spoilers jamás. Escribe en español natural, directo, cinéfilo y cercano (máximo 2 frases concisas por `whyForYou`, ~28-42 palabras).",
        "3. Conecta cada recomendación con el ADN real del usuario, sus reglas personales o su antojo de hoy.",
        "4. Procura que las 3 elecciones ofrezcan un pequeño contraste útil entre sí (ej. #1 match directo con su ADN, #2 clavada al mood o joya de su Watchlist, #3 alternativa ágil o sorprendente).",
        "",
        `PERFIL DEL USUARIO:`,
        `- Favoritas 4.5★–5★ de referencia: ${topAnchors.length > 0 ? topAnchors.join(", ") : "Aún construyendo historial"}`,
        `- Géneros favoritos: ${favGenres || "Variado"}`,
        `- Subtemas/Keywords favoritas: ${favKeywords || "Variado"}`,
        `- Directores/Creadores afines: ${favDirectors || "N/A"}`,
        `- Elementos que suele calificar bajo: ${disliked || "Ninguno registrado"}`,
        `- Reglas personales explícitas del usuario: ${profile.customTastePrompt || "Ninguna regla adicional"}`,
        `- Tiempo disponible hoy: ${timeSlot}`,
        `- ¿Qué le provoca ver hoy?: ${moodPrompt?.trim() || "Sorpréndeme con lo mejor para mi gusto"}`,
        "",
        `candidatos_verificados_co = ${JSON.stringify(candidateDigest)}`,
      ].join("\n");

      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("Gemini curation timeout")), 8500)
      );

      const response = await Promise.race([
        ai.models.generateContent({
          model: modelName,
          contents: prompt,
          config: {
            temperature: 0.55,
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                curatorHeadline: {
                  type: Type.STRING,
                  description:
                    "Frase breve de 1 línea presentando la selección de esta noche según el mood y ADN del usuario.",
                },
                picks: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      candidateKey: { type: Type.STRING },
                      badgeLabel: {
                        type: Type.STRING,
                        description:
                          "Etiqueta corta de 2 a 4 palabras, ej. 'Match total con tu ADN', 'Tensión pura sin relleno', 'Joya de tu Watchlist'",
                      },
                      whyForYou: {
                        type: Type.STRING,
                        description:
                          "Explicación personalizada en español (sin spoilers, máx 2 frases) de por qué encaja con este usuario hoy.",
                      },
                    },
                    required: ["candidateKey", "badgeLabel", "whyForYou"],
                  },
                },
              },
              required: ["curatorHeadline", "picks"],
            },
          },
        }),
        timeoutPromise,
      ]);

      const rawText = response.text?.trim();
      if (rawText) {
        const parsed = JSON.parse(rawText) as {
          curatorHeadline?: string;
          picks?: Array<{
            candidateKey?: string;
            badgeLabel?: string;
            whyForYou?: string;
          }>;
        };

        const byKey = new Map(topPool.map((c) => [c.candidateKey, c]));
        const validAiPicks: CuratedDecisionPick[] = [];
        const usedKeys = new Set<string>();

        for (const item of parsed.picks ?? []) {
          if (!item.candidateKey || usedKeys.has(item.candidateKey)) continue;
          const found = byKey.get(item.candidateKey);
          if (!found) continue;

          usedKeys.add(item.candidateKey);
          const rank = (validAiPicks.length + 1) as 1 | 2 | 3;
          const fallbackCopy = buildDeterministicExplanation(
            found,
            rank,
            moodPrompt
          );

          validAiPicks.push({
            candidateKey: found.candidateKey,
            rank,
            badgeLabel: item.badgeLabel?.trim() || fallbackCopy.badgeLabel,
            whyForYou: item.whyForYou?.trim() || fallbackCopy.whyForYou,
            aiGenerated: true,
            candidate: found,
          });

          if (validAiPicks.length === 3) break;
        }

        if (validAiPicks.length > 0) {
          // Si Gemini devolvió menos de 3 válidas, completamos con el motor matemático
          if (validAiPicks.length < Math.min(3, topPool.length)) {
            const fallbackPool = selectThreeDiverseCandidates(topPool);
            for (const extra of fallbackPool) {
              if (validAiPicks.length >= 3) break;
              if (usedKeys.has(extra.candidateKey)) continue;
              usedKeys.add(extra.candidateKey);
              const rank = (validAiPicks.length + 1) as 1 | 2 | 3;
              const copy = buildDeterministicExplanation(extra, rank, moodPrompt);
              validAiPicks.push({
                candidateKey: extra.candidateKey,
                rank,
                badgeLabel: copy.badgeLabel,
                whyForYou: copy.whyForYou,
                aiGenerated: false,
                candidate: extra,
              });
            }
          }

          return {
            picks: validAiPicks,
            curatorHeadline:
              parsed.curatorHeadline?.trim() ||
              "Tres apuestas sin margen de fallo filtradas en tus plataformas de Colombia.",
            usedGemini: true,
          };
        }
      }
    } catch {
      // Fallback limpio y transparente al curador determinista de ADN
    }
  }

  const diverseThree = selectThreeDiverseCandidates(topPool);
  const picks: CuratedDecisionPick[] = diverseThree.map((cand, index) => {
    const rank = (index + 1) as 1 | 2 | 3;
    const copy = buildDeterministicExplanation(cand, rank, moodPrompt);
    return {
      candidateKey: cand.candidateKey,
      rank,
      badgeLabel: copy.badgeLabel,
      whyForYou: copy.whyForYou,
      aiGenerated: false,
      candidate: cand,
    };
  });

  const headline = moodPrompt?.trim()
    ? `Tres elecciones filtradas en Colombia para tu antojo («${moodPrompt.trim()}») cruzadas con tu ADN.`
    : "Tres elecciones ganadoras hoy en tus plataformas de Colombia según tu ADN cinematográfico.";

  return {
    picks,
    curatorHeadline: headline,
    usedGemini: false,
  };
}
