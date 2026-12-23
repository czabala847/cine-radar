import { relations } from "drizzle-orm";
import {
  boolean,
  integer,
  jsonb,
  pgTable,
  real,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export type MediaType = "movie" | "tv";
export type LibraryStatus = "watched" | "watchlist" | "dismissed";
export type LibrarySource = "letterboxd_csv" | "letterboxd_rss" | "manual";

export interface NamedEntity {
  id: number;
  name: string;
}

export interface CastMember extends NamedEntity {
  character?: string;
  profilePath?: string | null;
}

export interface CoProviderEntry {
  providerId: number;
  providerName: string;
  logoPath?: string | null;
  monetizationType: "flatrate" | "ads" | "free";
}

export interface WeightedSignal {
  id?: number | string;
  name: string;
  score: number;
  count: number;
  avgRating: number;
}

export interface RuntimeBucketStat {
  bucket: "short" | "medium" | "long";
  label: string;
  count: number;
  avgRating: number;
}

export interface ComputedTasteWeights {
  calculatedAt: string;
  totalRated: number;
  totalWatched?: number;
  moviesWatched?: number;
  seriesWatched?: number;
  highRatedCount?: number;
  lowRatedCount?: number;
  averageRating: number;
  favoriteGenres: WeightedSignal[];
  dislikedGenres: WeightedSignal[];
  favoriteKeywords: WeightedSignal[];
  dislikedKeywords: WeightedSignal[];
  favoriteDirectors: WeightedSignal[];
  favoriteCountries: WeightedSignal[];
  favoriteLanguages: WeightedSignal[];
  favoriteDecades: WeightedSignal[];
  preferredRuntimeBucket?: "short" | "medium" | "long" | "any";
  preferredRuntimeAvgMinutes?: number | null;
  runtimeBuckets?: RuntimeBucketStat[];
}

/**
 * 1. media_items: Caché enriquecida de películas y series (TMDB + Proveedores CO)
 */
export const mediaItems = pgTable(
  "media_items",
  {
    id: serial("id").primaryKey(),
    tmdbId: integer("tmdb_id").notNull(),
    mediaType: text("media_type").$type<MediaType>().notNull(),
    title: text("title").notNull(),
    originalTitle: text("original_title"),
    releaseYear: integer("release_year"),
    runtimeMinutes: integer("runtime_minutes"),
    numberOfSeasons: integer("number_of_seasons"),
    overview: text("overview"),
    posterPath: text("poster_path"),
    backdropPath: text("backdrop_path"),
    originalLanguage: text("original_language"),
    originCountries: jsonb("origin_countries").$type<string[]>().notNull().default([]),
    genres: jsonb("genres").$type<NamedEntity[]>().notNull().default([]),
    keywords: jsonb("keywords").$type<NamedEntity[]>().notNull().default([]),
    directorsOrCreators: jsonb("directors_or_creators")
      .$type<NamedEntity[]>()
      .notNull()
      .default([]),
    castTop: jsonb("cast_top").$type<CastMember[]>().notNull().default([]),
    tmdbVoteAverage: real("tmdb_vote_average"),
    tmdbVoteCount: integer("tmdb_vote_count"),
    coProviders: jsonb("co_providers").$type<CoProviderEntry[]>().notNull().default([]),
    providersUpdatedAt: timestamp("providers_updated_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("media_items_tmdb_media_type_idx").on(table.tmdbId, table.mediaType),
  ]
);

/**
 * 2. user_library: Historial unificado (Letterboxd CSV/RSS + Series/Pelis manuales)
 */
export const userLibrary = pgTable("user_library", {
  id: serial("id").primaryKey(),
  mediaItemId: integer("media_item_id")
    .notNull()
    .references(() => mediaItems.id, { onDelete: "cascade" })
    .unique(),
  status: text("status").$type<LibraryStatus>().notNull(),
  userRating: real("user_rating"), // 0.5 a 5.0 (escala Letterboxd)
  rewatchable: boolean("rewatchable").notNull().default(false),
  watchedDate: timestamp("watched_date", { withTimezone: true }),
  rewatchCount: integer("rewatch_count").notNull().default(0),
  personalNotes: text("personal_notes"),
  source: text("source").$type<LibrarySource>().notNull().default("manual"),
  letterboxdUri: text("letterboxd_uri"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

/**
 * 3. taste_profile: Fila única (id = 1) con tu ADN cinematográfico y reglas personales
 */
export const tasteProfile = pgTable("taste_profile", {
  id: integer("id").primaryKey().default(1),
  letterboxdUsername: text("letterboxd_username"),
  // Por defecto en Colombia: Netflix (8), Amazon Prime Video (119), Max (1899), Disney+ (337), Universal+ Amazon Channel (1889)
  activeProviders: jsonb("active_providers")
    .$type<number[]>()
    .notNull()
    .default([8, 119, 1899, 337, 1889]),
  customTastePrompt: text("custom_taste_prompt"),
  blockedGenres: jsonb("blocked_genres").$type<string[]>().notNull().default([]),
  blockedKeywords: jsonb("blocked_keywords").$type<string[]>().notNull().default([]),
  computedWeights: jsonb("computed_weights").$type<ComputedTasteWeights | null>(),
  lastRssSyncAt: timestamp("last_rss_sync_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

/**
 * 4. security_rate_limits: Control anti-fuerza bruta persistente entre instancias Serverless
 */
export const securityRateLimits = pgTable("security_rate_limits", {
  key: text("key").primaryKey(),
  hits: integer("hits").notNull().default(0),
  resetAt: timestamp("reset_at", { withTimezone: true }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const mediaItemsRelations = relations(mediaItems, ({ one }) => ({
  libraryEntry: one(userLibrary, {
    fields: [mediaItems.id],
    references: [userLibrary.mediaItemId],
  }),
}));

export const userLibraryRelations = relations(userLibrary, ({ one }) => ({
  mediaItem: one(mediaItems, {
    fields: [userLibrary.mediaItemId],
    references: [mediaItems.id],
  }),
}));

export type MediaItem = typeof mediaItems.$inferSelect;
export type NewMediaItem = typeof mediaItems.$inferInsert;
export type UserLibraryEntry = typeof userLibrary.$inferSelect;
export type NewUserLibraryEntry = typeof userLibrary.$inferInsert;
export type TasteProfile = typeof tasteProfile.$inferSelect;
