"use client";

import { useState } from "react";
import { ColombiaCatalogExplorer } from "@/components/media/ColombiaCatalogExplorer";
import { WatchlistCoSection } from "@/components/media/WatchlistCoSection";

export default function ExplorePage() {
  const [refreshSignal, setRefreshSignal] = useState(0);

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 space-y-8 px-4 py-6 sm:px-6 sm:py-8">
      <ColombiaCatalogExplorer
        initialTitle="Explorador Unificado de tus Plataformas"
        initialSubtitle="Catálogo combinado de Netflix, Prime Video, Max, Disney+ y Universal+ en Colombia ordenado por % de afinidad contigo (ocultando vistas por defecto) + buscador universal."
        defaultSortBy="affinity.desc"
        autoFocusSearchDesktop
        onLibraryChanged={() => setRefreshSignal((n) => n + 1)}
      />

      <WatchlistCoSection
        refreshSignal={refreshSignal}
        onLibraryChanged={() => setRefreshSignal((n) => n + 1)}
      />
    </main>
  );
}
