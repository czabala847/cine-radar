import { CheckCircle2, FileArchive, Repeat, Sparkles } from "lucide-react";
import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { HomeDiscoveryHub } from "@/components/decide/HomeDiscoveryHub";
import { checkDatabaseHealth } from "@/db";
import {
  getAuthConfigStatus,
  PIN_COOKIE_NAME,
  verifySessionToken,
} from "@/lib/pin-auth";

async function ConnectionPill() {
  await connection();

  const authStatus = getAuthConfigStatus();
  if (authStatus.misconfigured) {
    redirect("/unlock?locked=config");
  }
  if (authStatus.enabled) {
    const cookieStore = await cookies();
    const sessionOk = await verifySessionToken(
      cookieStore.get(PIN_COOKIE_NAME)?.value
    );
    if (!sessionOk) {
      redirect("/unlock");
    }
  }

  const dbHealth = await checkDatabaseHealth();
  const tmdbReady = Boolean(process.env.TMDB_API_KEY?.trim());
  const geminiReady = Boolean(process.env.GEMINI_API_KEY?.trim());

  const allCoreReady = dbHealth.connected && dbHealth.schemaReady && tmdbReady;

  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs sm:gap-2">
      <span
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-medium sm:px-3 ${
          allCoreReady
            ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
            : "border-amber-400/30 bg-amber-400/10 text-amber-300"
        }`}
      >
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
        <span>
          {allCoreReady
            ? "Neon + TMDB CO listos"
            : "Revisa conexión en .env.local"}
        </span>
      </span>
      {geminiReady && (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/25 bg-amber-400/10 px-2.5 py-1 font-medium text-amber-200 sm:px-3">
          <Sparkles className="h-3.5 w-3.5 shrink-0" />
          <span>Gemini AI activa</span>
        </span>
      )}
      <Link
        href="/rewatch"
        className="inline-flex items-center gap-1.5 rounded-full border border-violet-500/30 bg-violet-500/10 px-2.5 py-1 font-medium text-violet-200 transition hover:border-violet-400/60 sm:px-3"
      >
        <Repeat className="h-3.5 w-3.5 shrink-0" />
        <span>Para volver a ver</span>
      </Link>
      <Link
        href="/library"
        className="inline-flex items-center gap-1.5 rounded-full border border-zinc-700 bg-zinc-900/80 px-2.5 py-1 font-medium text-zinc-200 transition hover:border-amber-400/50 hover:text-amber-300 sm:px-3"
      >
        <FileArchive className="h-3.5 w-3.5 shrink-0 text-amber-300" />
        <span>Importar Letterboxd</span>
      </Link>
    </div>
  );
}

export default function HomePage() {
  return (
    <main className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      <Suspense
        fallback={
          <div className="h-7 w-64 animate-pulse rounded-full bg-zinc-900" />
        }
      >
        <ConnectionPill />
      </Suspense>

      <HomeDiscoveryHub />
    </main>
  );
}
