export const PIN_COOKIE_NAME = "cine_radar_session";
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 días

const MIN_PROD_PASSWORD_LENGTH = 8;
const MIN_PROD_SECRET_LENGTH = 16;

export interface AuthConfigStatus {
  enabled: boolean;
  misconfigured: boolean;
  reason?: string;
}

export function isProductionEnv(): boolean {
  return process.env.NODE_ENV === "production";
}

export function getConfiguredPin(): string | null {
  const raw = (process.env.APP_PASSWORD ?? process.env.APP_PIN)?.trim();
  return raw && raw.length > 0 ? raw : null;
}

function getRawAuthSecret(): string | null {
  const secret = process.env.AUTH_SECRET?.trim();
  return secret && secret.length > 0 ? secret : null;
}

export function getAuthConfigStatus(): AuthConfigStatus {
  const pin = getConfiguredPin();
  const secret = getRawAuthSecret();
  const isProd = isProductionEnv();

  if (!pin) {
    if (isProd) {
      return {
        enabled: true,
        misconfigured: true,
        reason:
          "Falta configurar APP_PIN en las variables de entorno de producción.",
      };
    }
    return { enabled: false, misconfigured: false };
  }

  if (isProd && pin.length < MIN_PROD_PASSWORD_LENGTH) {
    return {
      enabled: true,
      misconfigured: true,
      reason: `APP_PIN debe tener al menos ${MIN_PROD_PASSWORD_LENGTH} caracteres en producción.`,
    };
  }

  if (isProd && (!secret || secret.length < MIN_PROD_SECRET_LENGTH)) {
    return {
      enabled: true,
      misconfigured: true,
      reason: `Falta configurar AUTH_SECRET (mínimo ${MIN_PROD_SECRET_LENGTH} caracteres) en las variables de entorno de producción.`,
    };
  }

  return { enabled: true, misconfigured: false };
}

function resolveSigningSecret(pin: string): string {
  const explicit = getRawAuthSecret();
  if (explicit) return explicit;
  // Solo usado en desarrollo local cuando APP_PIN está definido pero AUTH_SECRET se dejó vacío
  return `cine-radar-local-dev-secret:${pin}`;
}

function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

function hexToBytes(hex: string): Uint8Array | null {
  if (hex.length === 0 || hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) {
    return null;
  }
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function hmacSha256Bytes(secret: string, message: string): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return new Uint8Array(sig);
}

/**
 * Compara la contraseña enviada contra APP_PIN en tiempo constante (sin filtrar longitud).
 */
export async function verifySubmittedPin(submitted: string): Promise<boolean> {
  const status = getAuthConfigStatus();
  if (status.misconfigured) return false;

  const configured = getConfiguredPin();
  if (!configured) return !isProductionEnv();

  const key = resolveSigningSecret(configured);
  const [submittedDigest, expectedDigest] = await Promise.all([
    hmacSha256Bytes(key, `pin-check:${submitted}`),
    hmacSha256Bytes(key, `pin-check:${configured}`),
  ]);

  return timingSafeEqualBytes(submittedDigest, expectedDigest);
}

async function computePinFingerprint(pin: string, secret: string): Promise<string> {
  const digest = await hmacSha256Bytes(secret, `pin-fingerprint-v1:${pin}`);
  return bytesToHex(digest.slice(0, 16));
}

/**
 * Crea un token de sesión firmado: `v1.<expUnix>.<nonceHex>.<hmacHex>`
 * Si cambias APP_PIN o AUTH_SECRET en Vercel, todas las sesiones previas quedan invalidadas al instante.
 */
export async function createSessionToken(
  ttlSeconds = SESSION_TTL_SECONDS
): Promise<string> {
  const status = getAuthConfigStatus();
  const pin = getConfiguredPin();
  if (status.misconfigured || !pin) {
    throw new Error(
      status.reason ?? "No se puede emitir sesión sin APP_PIN configurado."
    );
  }

  const secret = resolveSigningSecret(pin);
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const nonceBytes = new Uint8Array(16);
  crypto.getRandomValues(nonceBytes);
  const nonceHex = bytesToHex(nonceBytes);

  const pinFp = await computePinFingerprint(pin, secret);
  const payloadToSign = `v1:${exp}:${nonceHex}:${pinFp}`;
  const sigBytes = await hmacSha256Bytes(secret, payloadToSign);

  return `v1.${exp}.${nonceHex}.${bytesToHex(sigBytes)}`;
}

/**
 * Verifica firma HMAC, expiración y vigencia de APP_PIN en tiempo constante.
 */
export async function verifySessionToken(
  token: string | undefined | null
): Promise<boolean> {
  const status = getAuthConfigStatus();
  if (status.misconfigured) return false;
  if (!status.enabled) return true;

  const pin = getConfiguredPin();
  if (!pin || !token) return false;

  const parts = token.split(".");
  if (parts.length !== 4 || parts[0] !== "v1") return false;

  const [, expRaw, nonceHex, sigHex] = parts;
  if (!/^\d+$/.test(expRaw) || nonceHex.length !== 32) return false;

  const exp = Number.parseInt(expRaw, 10);
  const now = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(exp) || exp <= now || exp > now + SESSION_TTL_SECONDS + 3600) {
    return false;
  }

  const providedSig = hexToBytes(sigHex);
  if (!providedSig || providedSig.length !== 32) return false;

  const secret = resolveSigningSecret(pin);
  const pinFp = await computePinFingerprint(pin, secret);
  const expectedSig = await hmacSha256Bytes(
    secret,
    `v1:${exp}:${nonceHex}:${pinFp}`
  );

  return timingSafeEqualBytes(providedSig, expectedSig);
}

/**
 * Limpia el parámetro `next` en `/unlock?next=...` para evitar Open Redirects a dominios externos.
 */
export function sanitizeRedirectPath(rawNext: string | null | undefined): string {
  if (!rawNext) return "/";
  const trimmed = rawNext.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.startsWith("/\\") ||
    trimmed.includes("://")
  ) {
    return "/";
  }
  return trimmed;
}
