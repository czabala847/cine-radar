import { connection, NextResponse, type NextRequest } from "next/server";
import { checkDatabaseHealth } from "@/db";
import { requireApiAccess } from "@/lib/api-guard";
import { getAuthConfigStatus, isProductionEnv } from "@/lib/pin-auth";

export async function GET(request: NextRequest) {
  await connection();

  const denied = await requireApiAccess(request, { bucket: "read" });
  if (denied) return denied;

  const dbHealth = await checkDatabaseHealth();
  const authStatus = getAuthConfigStatus();

  return NextResponse.json(
    {
      ok: dbHealth.connected && dbHealth.schemaReady,
      database: isProductionEnv()
        ? {
            configured: dbHealth.configured,
            connected: dbHealth.connected,
            schemaReady: dbHealth.schemaReady,
          }
        : dbHealth,
      tmdbConfigured: Boolean(process.env.TMDB_API_KEY?.trim()),
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      pinEnabled: authStatus.enabled,
      region: "CO",
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
