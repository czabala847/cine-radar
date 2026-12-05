import { NextResponse, type NextRequest } from "next/server";
import {
  getAuthConfigStatus,
  PIN_COOKIE_NAME,
  sanitizeRedirectPath,
  verifySessionToken,
} from "@/lib/pin-auth";

const PUBLIC_PATHS = ["/unlock", "/api/auth/pin", "/robots.txt"];

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (
    PUBLIC_PATHS.some(
      (path) => pathname === path || pathname.startsWith(`${path}/`)
    )
  ) {
    return NextResponse.next();
  }

  const authStatus = getAuthConfigStatus();

  // Modo Fail-Closed: en producción nunca abrimos la app si falta APP_PIN o AUTH_SECRET
  if (authStatus.misconfigured) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json(
        {
          error:
            "Servidor bloqueado por seguridad: configura APP_PIN y AUTH_SECRET en producción.",
        },
        {
          status: 503,
          headers: { "Cache-Control": "no-store" },
        }
      );
    }

    const unlockUrl = new URL("/unlock", request.url);
    unlockUrl.searchParams.set("locked", "config");
    return NextResponse.redirect(unlockUrl);
  }

  if (!authStatus.enabled) {
    return NextResponse.next();
  }

  const currentCookie = request.cookies.get(PIN_COOKIE_NAME)?.value;
  const isValid = await verifySessionToken(currentCookie);

  if (isValid) {
    return NextResponse.next();
  }

  if (pathname.startsWith("/api/")) {
    return NextResponse.json(
      { error: "No autorizado. Inicia sesión con tu contraseña primero." },
      {
        status: 401,
        headers: { "Cache-Control": "no-store" },
      }
    );
  }

  const unlockUrl = new URL("/unlock", request.url);
  const safeNext = sanitizeRedirectPath(pathname);
  if (safeNext !== "/") {
    unlockUrl.searchParams.set("next", safeNext);
  }
  return NextResponse.redirect(unlockUrl);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
