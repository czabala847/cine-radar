import { neon } from "@neondatabase/serverless";
import { sql } from "drizzle-orm";
import { drizzle, type NeonHttpDatabase } from "drizzle-orm/neon-http";
import * as schema from "./schema";

let cachedDb: NeonHttpDatabase<typeof schema> | null = null;

export function isDatabaseConfigured(): boolean {
  const url = process.env.DATABASE_URL?.trim();
  return Boolean(url && !url.includes("usuario:password@ep-ejemplo"));
}

export function getDb(): NeonHttpDatabase<typeof schema> {
  if (cachedDb) return cachedDb;

  const url = process.env.DATABASE_URL?.trim();
  if (!url || url.includes("usuario:password@ep-ejemplo")) {
    throw new Error(
      "DATABASE_URL no está configurada. Agrégala en tu archivo .env.local con la cadena de conexión de Neon PostgreSQL."
    );
  }

  const client = neon(url);
  cachedDb = drizzle(client, { schema });
  return cachedDb;
}

export async function checkDatabaseHealth(): Promise<{
  configured: boolean;
  connected: boolean;
  schemaReady: boolean;
  error?: string;
}> {
  if (!isDatabaseConfigured()) {
    return {
      configured: false,
      connected: false,
      schemaReady: false,
      error: "Falta configurar DATABASE_URL en .env.local",
    };
  }

  try {
    const db = getDb();
    await db.execute(sql`SELECT 1`);

    try {
      await db.query.tasteProfile.findFirst();
      return { configured: true, connected: true, schemaReady: true };
    } catch {
      return {
        configured: true,
        connected: true,
        schemaReady: false,
        error: "Conectado a Neon, pero falta ejecutar `npm run db:push` para crear las tablas.",
      };
    }
  } catch (err) {
    return {
      configured: true,
      connected: false,
      schemaReady: false,
      error: err instanceof Error ? err.message : "Error desconocido al conectar con Neon",
    };
  }
}

export { schema };
