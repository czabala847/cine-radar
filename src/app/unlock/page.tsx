"use client";

import { Eye, EyeOff, Film, Lock, ShieldAlert, Sparkles } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { sanitizeRedirectPath } from "@/lib/pin-auth";

function UnlockForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = sanitizeRedirectPath(searchParams.get("next"));
  const isConfigLocked = searchParams.get("locked") === "config";

  const [pin, setPin] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const res = await fetch("/api/auth/pin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin }),
      });
      const data = await res.json();

      if (!res.ok) {
        setError(data.error || "Contraseña incorrecta.");
        setLoading(false);
        return;
      }

      router.replace(nextPath);
      router.refresh();
    } catch {
      setError("No se pudo validar el acceso. Intenta nuevamente.");
      setLoading(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="mt-7 space-y-4">
      {isConfigLocked && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-400/30 bg-amber-400/10 p-3 text-left text-xs text-amber-200">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
          <span>
            Modo seguro activo: configura <code>APP_PIN</code> (mín. 8
            caracteres) y <code>AUTH_SECRET</code> (mín. 16 caracteres) en las
            variables de entorno del servidor para habilitar el acceso.
          </span>
        </div>
      )}

      <div>
        <label htmlFor="pin" className="sr-only">
          Contraseña de acceso
        </label>
        <div className="relative">
          <Lock className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
          <input
            id="pin"
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            autoFocus
            maxLength={256}
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            placeholder="Ingresa tu contraseña privada"
            className="w-full rounded-xl border border-zinc-800 bg-zinc-950/90 py-3.5 pl-11 pr-11 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-amber-400/70 focus:outline-none"
            required
          />
          <button
            type="button"
            onClick={() => setShowPassword((prev) => !prev)}
            aria-label={
              showPassword ? "Ocultar contraseña" : "Mostrar contraseña"
            }
            className="absolute right-3.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-zinc-500 transition hover:text-zinc-200"
          >
            {showPassword ? (
              <EyeOff className="h-4 w-4" />
            ) : (
              <Eye className="h-4 w-4" />
            )}
          </button>
        </div>
      </div>

      {error && (
        <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-center text-xs text-rose-300">
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={loading || !pin.trim()}
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-400 px-4 py-3.5 text-sm font-semibold text-zinc-950 transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Sparkles className="h-4 w-4" />
        {loading ? "Verificando acceso..." : "Desbloquear CineRadar"}
      </button>
    </form>
  );
}

export default function UnlockPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-zinc-950 px-4 md:-ml-60">
      <div className="w-full max-w-sm rounded-2xl border border-zinc-800/80 bg-zinc-900/60 p-7 shadow-2xl backdrop-blur">
        <div className="flex flex-col items-center text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-400/15 text-amber-300 ring-1 ring-amber-400/30">
            <Film className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-xl font-semibold tracking-tight text-zinc-100">
            CineRadar Privado
          </h1>
          <p className="mt-1.5 text-xs text-zinc-400">
            Sala personal cifrada · Acceso exclusivo del propietario
          </p>
        </div>

        <Suspense
          fallback={
            <div className="mt-7 h-28 animate-pulse rounded-xl bg-zinc-800/50" />
          }
        >
          <UnlockForm />
        </Suspense>
      </div>
    </main>
  );
}
