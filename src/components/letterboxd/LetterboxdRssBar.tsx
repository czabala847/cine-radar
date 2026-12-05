"use client";

import {
  CheckCircle2,
  Edit3,
  FileArchive,
  Loader2,
  RefreshCw,
  Rss,
} from "lucide-react";
import { useEffect, useState } from "react";

interface LetterboxdRssBarProps {
  onOpenZipModal: () => void;
  onSynced: () => void;
  externalUsernameHint?: string | null;
}

export function LetterboxdRssBar({
  onOpenZipModal,
  onSynced,
  externalUsernameHint,
}: LetterboxdRssBarProps) {
  const [savedUsername, setSavedUsername] = useState<string | null>(null);
  const [usernameDraft, setUsernameDraft] = useState("");
  const [editingUsername, setEditingUsername] = useState(false);
  const [lastSyncIso, setLastSyncIso] = useState<string | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [syncingRss, setSyncingRss] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/letterboxd/rss")
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        if (data.letterboxdUsername) {
          setSavedUsername(data.letterboxdUsername);
          setUsernameDraft(data.letterboxdUsername);
        }
        if (data.lastRssSyncAt) {
          setLastSyncIso(data.lastRssSyncAt);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingProfile(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const effectiveUsername = savedUsername ?? externalUsernameHint ?? null;

  async function handleRssSync(customUsername?: string) {
    const target = (
      customUsername ??
      effectiveUsername ??
      usernameDraft
    ).trim();
    if (!target) {
      setFeedback({
        type: "error",
        message: "Escribe tu usuario público de Letterboxd para sincronizar el RSS.",
      });
      return;
    }

    setSyncingRss(true);
    setFeedback(null);

    try {
      const res = await fetch("/api/letterboxd/rss", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: target }),
      });
      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || "No se pudo sincronizar el RSS.");
      }

      setSavedUsername(data.username);
      setUsernameDraft(data.username);
      setLastSyncIso(data.syncedAt);
      setEditingUsername(false);

      const matched = data.syncResult?.matched ?? 0;
      const created = data.syncResult?.created ?? 0;
      const availableInCo = data.syncResult?.availableInCo ?? 0;

      setFeedback({
        type: "success",
        message: `RSS @${data.username} al día: ${matched} películas recientes procesadas (${created} nuevas en tu biblioteca, ${availableInCo} hoy en tus apps de Colombia).`,
      });
      onSynced();
    } catch (err) {
      setFeedback({
        type: "error",
        message:
          err instanceof Error
            ? err.message
            : "Error conectando con el RSS de Letterboxd.",
      });
    } finally {
      setSyncingRss(false);
    }
  }

  const formattedLastSync = lastSyncIso
    ? new Date(lastSyncIso).toLocaleString("es-CO", {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : null;

  return (
    <section className="rounded-2xl border border-zinc-800/90 bg-zinc-900/50 p-4 sm:p-5">
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
        {/* Izquierda: Estado de Letterboxd + RSS */}
        <div className="flex items-start gap-3.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30">
            <Rss className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-zinc-100">
                Puente Letterboxd (ZIP + RSS 1-clic)
              </h2>
              {effectiveUsername && !editingUsername && (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
                  @{effectiveUsername}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-zinc-400">
              {effectiveUsername
                ? formattedLastSync
                  ? `Última sincronización RSS: ${formattedLastSync}. Trae tus nuevas películas vistas con 1 clic.`
                  : "Usuario vinculado. Sincroniza tu RSS en 1 clic cuando registres nuevas películas en Letterboxd."
                : "Importa tu historial completo en .zip una vez y conecta tu usuario RSS para futuras películas."}
            </p>
          </div>
        </div>

        {/* Derecha: Controles RSS + Botón Importar ZIP */}
        <div className="flex flex-wrap items-center gap-2">
          {!loadingProfile && (!effectiveUsername || editingUsername) ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleRssSync(usernameDraft);
              }}
              className="flex w-full items-center gap-2 sm:w-auto"
            >
              <input
                type="text"
                value={usernameDraft}
                onChange={(e) => setUsernameDraft(e.target.value)}
                placeholder="Usuario Letterboxd..."
                className="min-w-0 flex-1 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-emerald-400/60 focus:outline-none sm:w-44"
              />
              <button
                type="submit"
                disabled={syncingRss}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
              >
                {syncingRss ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                Sincronizar RSS
              </button>
              {effectiveUsername && (
                <button
                  type="button"
                  onClick={() => {
                    setUsernameDraft(effectiveUsername);
                    setEditingUsername(false);
                  }}
                  className="rounded-xl border border-zinc-800 px-2.5 py-2 text-xs text-zinc-400 hover:text-zinc-200"
                >
                  Cancelar
                </button>
              )}
            </form>
          ) : effectiveUsername ? (
            <>
              <button
                type="button"
                disabled={syncingRss}
                onClick={() => handleRssSync(effectiveUsername)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
              >
                {syncingRss ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                Sincronizar RSS (1 clic)
              </button>

              <button
                type="button"
                onClick={() => {
                  setUsernameDraft(effectiveUsername);
                  setEditingUsername(true);
                }}
                title="Cambiar usuario de Letterboxd"
                className="inline-flex items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-xs text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
              >
                <Edit3 className="h-3.5 w-3.5" />
              </button>
            </>
          ) : null}

          <button
            type="button"
            onClick={onOpenZipModal}
            className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/35 bg-amber-400/10 px-3.5 py-2 text-xs font-semibold text-amber-300 transition hover:bg-amber-400/20"
          >
            <FileArchive className="h-3.5 w-3.5" />
            Importar .ZIP / .CSV
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`mt-3 flex items-center gap-2 rounded-xl border px-3 py-2 text-xs ${
            feedback.type === "success"
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
              : "border-rose-500/30 bg-rose-500/10 text-rose-200"
          }`}
        >
          {feedback.type === "success" && (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}
    </section>
  );
}
