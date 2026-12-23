export interface CoPlatformConfig {
  id: number;
  slug: "netflix" | "prime" | "max" | "disney" | "universal";
  name: string;
  shortName: string;
  logoPath: string;
  badgeClass: string;
  activeRingClass: string;
  buildSearchUrl: (title: string) => string;
}

export const COLOMBIA_STREAMING_PLATFORMS: CoPlatformConfig[] = [
  {
    id: 8,
    slug: "netflix",
    name: "Netflix",
    shortName: "Netflix",
    logoPath: "/rK1KljqmbvO9HQa1PBFLILWah72.png",
    badgeClass: "bg-red-600/20 text-red-300 border-red-500/35",
    activeRingClass: "border-red-500/70 bg-red-500/15 text-red-200",
    buildSearchUrl: (title) =>
      `https://www.netflix.com/search?q=${encodeURIComponent(title)}`,
  },
  {
    id: 119,
    slug: "prime",
    name: "Amazon Prime Video",
    shortName: "Prime",
    logoPath: "/gMZdpavHmxFNnLpMHwVxfqeux2g.png",
    badgeClass: "bg-sky-500/20 text-sky-300 border-sky-400/35",
    activeRingClass: "border-sky-400/70 bg-sky-500/15 text-sky-200",
    buildSearchUrl: (title) =>
      `https://www.primevideo.com/search/ref=atv_nb_sr?phrase=${encodeURIComponent(title)}`,
  },
  {
    id: 1899,
    slug: "max",
    name: "Max (HBO)",
    shortName: "Max",
    logoPath: "/skypuy7SXuugIQeYg0IglmzoKaS.png",
    badgeClass: "bg-indigo-500/20 text-indigo-200 border-indigo-400/35",
    activeRingClass: "border-indigo-400/70 bg-indigo-500/15 text-indigo-100",
    buildSearchUrl: (title) =>
      `https://play.max.com/search?q=${encodeURIComponent(title)}`,
  },
  {
    id: 337,
    slug: "disney",
    name: "Disney+",
    shortName: "Disney+",
    logoPath: "/5eZ872CghnHFLB1j8grszbrx0dx.png",
    badgeClass: "bg-cyan-500/20 text-cyan-200 border-cyan-400/35",
    activeRingClass: "border-cyan-400/70 bg-cyan-500/15 text-cyan-100",
    buildSearchUrl: (title) =>
      `https://www.disneyplus.com/search?q=${encodeURIComponent(title)}`,
  },
  {
    id: 1889,
    slug: "universal",
    name: "Universal+ (Amazon Channel)",
    shortName: "Universal+",
    logoPath: "/j3Q750FwRyIejO5MrNu25Kia57.png",
    badgeClass: "bg-fuchsia-500/20 text-fuchsia-200 border-fuchsia-400/35",
    activeRingClass: "border-fuchsia-400/70 bg-fuchsia-500/15 text-fuchsia-100",
    buildSearchUrl: (title) =>
      `https://www.primevideo.com/search/ref=atv_nb_sr?phrase=${encodeURIComponent(title)}`,
  },
];

export const DEFAULT_CO_PROVIDER_IDS = COLOMBIA_STREAMING_PLATFORMS.map(
  (p) => p.id
);

const PLATFORM_MAP = new Map<number, CoPlatformConfig>(
  COLOMBIA_STREAMING_PLATFORMS.map((p) => [p.id, p])
);

// HBO Max Amazon Channel (1825) u otros canales pagos adicionales no son flatrate directo de las suscripciones base
export function getCoPlatformById(id: number): CoPlatformConfig | undefined {
  return PLATFORM_MAP.get(id);
}

export function isUserCoPlatform(
  providerId: number,
  activeIds: number[] = DEFAULT_CO_PROVIDER_IDS
): boolean {
  return activeIds.includes(providerId);
}

export function getTmdbImageUrl(
  path: string | null | undefined,
  size: "w92" | "w185" | "w342" | "w500" | "w780" | "w1280" | "original" = "w500"
): string | null {
  if (!path) return null;
  return `https://image.tmdb.org/t/p/${size}${path}`;
}
