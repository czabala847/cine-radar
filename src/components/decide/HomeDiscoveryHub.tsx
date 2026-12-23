"use client";

import { useState } from "react";
import { DecideWizard } from "@/components/decide/DecideWizard";
import { ColombiaCatalogExplorer } from "@/components/media/ColombiaCatalogExplorer";
import { WatchlistCoSection } from "@/components/media/WatchlistCoSection";

export function HomeDiscoveryHub() {
  const [refreshSignal, setRefreshSignal] = useState(0);

  function notifyLibraryChange() {
    setRefreshSignal((n) => n + 1);
  }

  return (
    <div className="space-y-8">
      <DecideWizard onLibraryChanged={notifyLibraryChange} />

      <WatchlistCoSection
        maxItems={5}
        refreshSignal={refreshSignal}
        onLibraryChanged={notifyLibraryChange}
      />

      <ColombiaCatalogExplorer
        initialTitle="Top Afinidad hoy en Colombia"
        initialSubtitle="Catálogo combinado de Netflix, Prime Video, Max, Disney+ y Universal+ en Colombia ordenado por % de afinidad contigo y ocultando las que ya viste."
        defaultSortBy="affinity.desc"
        onLibraryChanged={notifyLibraryChange}
      />
    </div>
  );
}
