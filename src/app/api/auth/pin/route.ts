import { NextResponse, type NextRequest } from "next/server";
import {
  checkLoginRateLimit,
  clearLoginFailures,
  getClientIp,
  recordLoginFailure,
  verifySameOrigin,
} from "@/lib/api-guard";
import {
  createSessionToken,
  getAuthConfigStatus,
  PIN_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  verifySubmittedPin,
} from "@/lib/pin-auth";

function isHttpsRequest(request: NextRequest): boolean {
  return (
    request.nextUrl.protocol === "https:" ||
    request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() === "https"
  );
}

export async function POST(request: NextRequest) {
  const authStatus = getAuthConfigStatus();

  if (authStatus.misconfigured) {
    return NextResponse.json(
      {
        error:
          authStatus.reason ??
          "Servidor bloqueado: configura APP_PIN y AUTH_SECRET en el entorno.",
      },
      {
        status: 503,
        headers: { "Cache-Control": "no-store" },
      }
    );
  }

  if (!verifySameOrigin(request)) {
    return NextResponse.json(
      { error: "Solicitud bloqueada por validación de origen." },
      {
        status: 403,
        headers: { "Cache-Control": "no-store" },
      }
    );
  }

  if (!authStatus.enabled) {
    return NextResponse.json(
      { ok: true, pinRequired: false },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  const clientIp = getClientIp(request);
  const rateLimit = await checkLoginRateLimit(clientIp);
  if (!rateLimit.allowed) {
    const minutes = Math.max(1, Math.ceil(rateLimit.retryAfterSec / 60));
    return NextResponse.json(
      {
        error: `Demasiados intentos fallidos. Acceso bloqueado temporalmente por ~${minutes} min.`,
      },
      {
        status: 429,
        headers: {
          "Cache-Control": "no-store",
          "Retry-After": String(rateLimit.retryAfterSec),
        },
      }
    );
  }

  let body: { pin?: unknown };
  try {
    body = (await request.json()) as { pin?: unknown };
  } catch {
    return NextResponse.json(
      { error: "Solicitud inválida." },
      {
        status: 400,
        headers: { "Cache-Control": "no-store" },
      }
    );
  }

  const submittedPin =
    typeof body.pin === "string" ? body.pin.trim() : "";

  if (!submittedPin || submittedPin.length > 256) {
    return NextResponse.json(
      { error: "Ingresa una contraseña válida." },
      {
        status: 400,
        headers: { "Cache-Control": "no-store" },
      }
    );
  }

  const isValid = await verifySubmittedPin(submittedPin);
  if (!isValid) {
    await recordLoginFailure(clientIp);
    // Pausa defensiva adicional contra ataques automatizados
    await new Promise((resolve) => setTimeout(resolve, 450));

    return NextResponse.json(
      { error: "Contraseña incorrecta." },
      {
        status: 401,
        headers: { "Cache-Control": "no-store" },
      }
    );
  }

  await clearLoginFailures(clientIp);
  const token = await createSessionToken(SESSION_TTL_SECONDS);

  const response = NextResponse.json(
    { ok: true },
    { headers: { "Cache-Control": "no-store" } }
  );

  response.cookies.set(PIN_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "strict",
    secure: isHttpsRequest(request),
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });

  return response;
}

export async function DELETE(request: NextRequest) {
  if (!verifySameOrigin(request)) {
    return NextResponse.json(
      { error: "Solicitud bloqueada por validación de origen." },
      {
        status: 403,
        headers: { "Cache-Control": "no-store" },
      }
    );
  }

  const authStatus = getAuthConfigStatus();
  const response = NextResponse.json(
    { ok: true, pinEnabled: authStatus.enabled },
    { headers: { "Cache-Control": "no-store" } }
  );
  response.cookies.delete(PIN_COOKIE_NAME);
  return response;
}
