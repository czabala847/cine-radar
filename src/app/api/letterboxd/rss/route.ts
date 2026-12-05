import { eq } from "drizzle-orm";
import { connection, NextResponse, type NextRequest } from "next/server";
import { getDb, isDatabaseConfigured } from "@/db";
import { tasteProfile } from "@/db/schema";
import { requireApiAccess, safeApiError } from "@/lib/api-guard";
import { syncLetterboxdRssByUsername } from "@/lib/letterboxd-sync";

export async function GET(request: NextRequest) {
  await connection();

  const denied = await requireApiAccess(request, { bucket: "read" });
  if (denied) return denied;

  if (!isDatabaseConfigured()) {
    return NextResponse.json({
      letterboxdUsername: null,
      lastRssSyncAt: null,
    });
  }

  try {
    const db = getDb();
    const profile = await db.query.tasteProfile.findFirst({
      where: eq(tasteProfile.id, 1),
    });

    return NextResponse.json({
      letterboxdUsername: profile?.letterboxdUsername ?? null,
      lastRssSyncAt: profile?.lastRssSyncAt?.toISOString() ?? null,
    });
  } catch (err) {
    return safeApiError(
      err,
      "Error leyendo configuración RSS de Letterboxd."
    );
  }
}

export async function POST(request: NextRequest) {
  const denied = await requireApiAccess(request, { bucket: "write" });
  if (denied) return denied;

  try {
    const body = (await request.json().catch(() => ({}))) as {
      username?: unknown;
    };

    let targetUsername =
      typeof body.username === "string"
        ? body.username.trim().slice(0, 60)
        : "";

    if (!targetUsername && isDatabaseConfigured()) {
      const db = getDb();
      const profile = await db.query.tasteProfile.findFirst({
        where: eq(tasteProfile.id, 1),
      });
      targetUsername = profile?.letterboxdUsername ?? "";
    }

    if (!targetUsername) {
      return NextResponse.json(
        {
          error:
            "Ingresa tu nombre de usuario de Letterboxd para sincronizar el feed RSS.",
        },
        { status: 400 }
      );
    }

    const report = await syncLetterboxdRssByUsername(targetUsername);
    return NextResponse.json(report);
  } catch (err) {
    return safeApiError(
      err,
      "Error sincronizando el feed RSS de Letterboxd."
    );
  }
}
