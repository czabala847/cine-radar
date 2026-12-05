import { sql } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { getDb, isDatabaseConfigured } from "@/db";
import {
  getAuthConfigStatus,
  isProductionEnv,
  PIN_COOKIE_NAME,
  verifySessionToken,
} from "@/lib/pin-auth";

export type RateLimitBucket = "read" | "write" | "decide" | "import";

const BUCKET_LIMITS: Record<
  RateLimitBucket,
  { maxRequests: number; windowMs: number }
> = {
  read: { maxRequests: 120, windowMs: 60_000 }, // 120 lecturas / min
  write: { maxRequests: 45, windowMs: 60_000 }, // 45 escrituras / min
  decide: { maxRequests: 12, windowMs: 60_000 }, // 12 consultas IA + TMDB / min
  import: { maxRequests: 35, windowMs: 60_000 }, // 35 lotes CSV / min
};

const LOGIN_MAX_FAILURES = 5;
const LOGIN_WINDOW_MS = 15 * 60 * 1000; // 15 minutos

interface MemoryCounter {
  hits: number;
  resetAt: number;
}

const memoryBuckets = new Map<string, MemoryCounter>();
const memoryLoginFailures = new Map<string, MemoryCounter>();
let rateLimitTableEnsured = false;

function pruneMemoryMap(store: Map<string, MemoryCounter>, now: number) {
  if (store.size < 800) return;
  for (const [key, entry] of store.entries()) {
    if (entry.resetAt <= now) {
      store.delete(key);
    }
  }
}

export function getClientIp(request: NextRequest): string {
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 64);

  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first.slice(0, 64);
  }

  return "127.0.0.1";
}

function getExpectedHost(request: NextRequest): string {
  return (
    request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ||
    request.headers.get("host")?.trim() ||
    request.nextUrl.host
  ).toLowerCase();
}

/**
 * Protección Anti-CSRF para métodos que modifican estado o consumen IA (POST, PUT, PATCH, DELETE).
 */
export function verifySameOrigin(request: NextRequest): boolean {
  const secFetchSite = request.headers.get("sec-fetch-site")?.toLowerCase();
  if (secFetchSite === "cross-site") {
    return false;
  }

  const expectedHost = getExpectedHost(request);
  const originHeader = request.headers.get("origin");

  if (originHeader) {
    try {
      const originHost = new URL(originHeader).host.toLowerCase();
      return originHost === expectedHost;
    } catch {
      return false;
    }
  }

  const refererHeader = request.headers.get("referer");
  if (refererHeader) {
    try {
      const refererHost = new URL(refererHeader).host.toLowerCase();
      return refererHost === expectedHost;
    } catch {
      return false;
    }
  }

  // En producción exigimos cabecera Origin/Referer o Sec-Fetch-Site same-origin del navegador
  if (isProductionEnv()) {
    return secFetchSite === "same-origin";
  }

  return true;
}

function consumeMemoryLimit(
  key: string,
  maxRequests: number,
  windowMs: number
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  pruneMemoryMap(memoryBuckets, now);

  const existing = memoryBuckets.get(key);
  if (!existing || existing.resetAt <= now) {
    memoryBuckets.set(key, { hits: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSec: 0 };
  }

  if (existing.hits >= maxRequests) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }

  existing.hits += 1;
  return { allowed: true, retryAfterSec: 0 };
}

async function ensureNeonRateLimitTable(): Promise<boolean> {
  if (!isDatabaseConfigured()) return false;
  if (rateLimitTableEnsured) return true;

  try {
    const db = getDb();
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS security_rate_limits (
        key TEXT PRIMARY KEY,
        hits INTEGER NOT NULL DEFAULT 0,
        reset_at TIMESTAMPTZ NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    rateLimitTableEnsured = true;
    return true;
  } catch {
    return false;
  }
}

/**
 * Verifica si una IP está bloqueada por demasiados intentos fallidos de contraseña.
 * Combina memoria local (0 consultas a Neon durante ráfagas) + persistencia en Neon entre lambdas.
 */
export async function checkLoginRateLimit(
  ip: string
): Promise<{ allowed: boolean; retryAfterSec: number }> {
  const now = Date.now();
  const memKey = `login:${ip}`;
  const mem = memoryLoginFailures.get(memKey);

  if (mem && mem.resetAt > now && mem.hits >= LOGIN_MAX_FAILURES) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((mem.resetAt - now) / 1000)),
    };
  }

  if (await ensureNeonRateLimitTable()) {
    try {
      const db = getDb();
      const res = await db.execute(sql`
        SELECT hits, reset_at
        FROM security_rate_limits
        WHERE key = ${memKey}
        LIMIT 1
      `);
      const row = res.rows[0] as
        | { hits?: number; reset_at?: string | Date }
        | undefined;

      if (row && row.reset_at) {
        const resetAtMs = new Date(row.reset_at).getTime();
        const hits = Number(row.hits ?? 0);
        if (resetAtMs > now) {
          memoryLoginFailures.set(memKey, { hits, resetAt: resetAtMs });
          if (hits >= LOGIN_MAX_FAILURES) {
            return {
              allowed: false,
              retryAfterSec: Math.max(1, Math.ceil((resetAtMs - now) / 1000)),
            };
          }
        }
      }
    } catch {
      // Si Neon falla temporalmente, seguimos protegiendo con el contador en memoria
    }
  }

  return { allowed: true, retryAfterSec: 0 };
}

export async function recordLoginFailure(ip: string): Promise<void> {
  const now = Date.now();
  const memKey = `login:${ip}`;
  pruneMemoryMap(memoryLoginFailures, now);

  const current = memoryLoginFailures.get(memKey);
  const nextResetAt =
    current && current.resetAt > now ? current.resetAt : now + LOGIN_WINDOW_MS;
  const nextHits = current && current.resetAt > now ? current.hits + 1 : 1;
  memoryLoginFailures.set(memKey, { hits: nextHits, resetAt: nextResetAt });

  if (await ensureNeonRateLimitTable()) {
    try {
      const db = getDb();
      const resetIso = new Date(now + LOGIN_WINDOW_MS).toISOString();
      await db.execute(sql`
        INSERT INTO security_rate_limits (key, hits, reset_at, updated_at)
        VALUES (${memKey}, 1, ${resetIso}::timestamptz, NOW())
        ON CONFLICT (key) DO UPDATE SET
          hits = CASE
            WHEN security_rate_limits.reset_at <= NOW() THEN 1
            ELSE security_rate_limits.hits + 1
          END,
          reset_at = CASE
            WHEN security_rate_limits.reset_at <= NOW() THEN ${resetIso}::timestamptz
            ELSE security_rate_limits.reset_at
          END,
          updated_at = NOW()
      `);
    } catch {
      // Fallback silencioso a memoria
    }
  }
}

export async function clearLoginFailures(ip: string): Promise<void> {
  const memKey = `login:${ip}`;
  memoryLoginFailures.delete(memKey);

  if (await ensureNeonRateLimitTable()) {
    try {
      const db = getDb();
      await db.execute(sql`
        DELETE FROM security_rate_limits WHERE key = ${memKey}
      `);
    } catch {
      // Ignorar si no existe
    }
  }
}

/**
 * Guardián de segunda capa (Defense in Depth) para todos los Route Handlers de `/api/*`.
 */
export async function requireApiAccess(
  request: NextRequest,
  options?: { bucket?: RateLimitBucket }
): Promise<NextResponse | null> {
  const authStatus = getAuthConfigStatus();
  if (authStatus.misconfigured) {
    return NextResponse.json(
      {
        error:
          "Servidor bloqueado por seguridad: configura APP_PIN y AUTH_SECRET en las variables de entorno.",
      },
      {
        status: 503,
        headers: { "Cache-Control": "no-store" },
      }
    );
  }

  const method = request.method.toUpperCase();
  const isMutating =
    method === "POST" ||
    method === "PUT" ||
    method === "PATCH" ||
    method === "DELETE";

  if (isMutating && !verifySameOrigin(request)) {
    return NextResponse.json(
      { error: "Solicitud bloqueada por validación de origen (CSRF)." },
      {
        status: 403,
        headers: { "Cache-Control": "no-store" },
      }
    );
  }

  if (authStatus.enabled) {
    const cookieToken = request.cookies.get(PIN_COOKIE_NAME)?.value;
    const valid = await verifySessionToken(cookieToken);
    if (!valid) {
      return NextResponse.json(
        { error: "No autorizado. Inicia sesión primero." },
        {
          status: 401,
          headers: { "Cache-Control": "no-store" },
        }
      );
    }
  }

  const bucket: RateLimitBucket =
    options?.bucket ?? (isMutating ? "write" : "read");
  const { maxRequests, windowMs } = BUCKET_LIMITS[bucket];
  const ip = getClientIp(request);
  const rate = consumeMemoryLimit(`${bucket}:${ip}`, maxRequests, windowMs);

  if (!rate.allowed) {
    return NextResponse.json(
      {
        error:
          "Demasiadas peticiones seguidas. Espera unos segundos antes de volver a intentar.",
      },
      {
        status: 429,
        headers: {
          "Cache-Control": "no-store",
          "Retry-After": String(rate.retryAfterSec),
        },
      }
    );
  }

  return null;
}

/**
 * Evita filtrar mensajes SQL internos, URLs o trazas de proveedores en producción.
 */
export function safeApiError(
  err: unknown,
  publicFallbackMessage: string,
  status = 500
): NextResponse {
  console.error("[CineRadar API Error]:", err);

  const message =
    !isProductionEnv() && err instanceof Error
      ? err.message
      : publicFallbackMessage;

  return NextResponse.json(
    { error: message },
    {
      status,
      headers: { "Cache-Control": "no-store" },
    }
  );
}
