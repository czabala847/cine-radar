import { ExternalLink } from "lucide-react";
import Image from "next/image";
import type { CoProviderEntry } from "@/db/schema";
import { getCoPlatformById, getTmdbImageUrl } from "@/lib/providers-co";

interface ProviderBadgeProps {
  provider: CoProviderEntry;
  titleForLink?: string;
  compact?: boolean;
}

export function ProviderBadge({
  provider,
  titleForLink,
  compact = false,
}: ProviderBadgeProps) {
  const known = getCoPlatformById(provider.providerId);
  const label = known ? known.shortName : provider.providerName;
  const logoUrl = getTmdbImageUrl(known?.logoPath ?? provider.logoPath, "w92");
  const badgeStyle =
    known?.badgeClass ?? "bg-zinc-800/90 text-zinc-200 border-zinc-700/70";

  const content = (
    <span
      className={`inline-flex items-center gap-1.5 rounded-lg border font-medium backdrop-blur-sm transition ${
        compact ? "px-1.5 py-0.5 text-[10px]" : "px-2.5 py-1 text-xs"
      } ${badgeStyle} ${titleForLink && known ? "hover:brightness-125" : ""}`}
    >
      {logoUrl && (
        <Image
          src={logoUrl}
          alt={label}
          width={compact ? 13 : 16}
          height={compact ? 13 : 16}
          className="rounded-[4px]"
        />
      )}
      <span>{label}</span>
      {titleForLink && known && <ExternalLink className="h-3 w-3 opacity-75" />}
    </span>
  );

  if (titleForLink && known) {
    return (
      <a
        href={known.buildSearchUrl(titleForLink)}
        target="_blank"
        rel="noopener noreferrer"
        title={`Buscar "${titleForLink}" en ${known.name}`}
      >
        {content}
      </a>
    );
  }

  return content;
}
