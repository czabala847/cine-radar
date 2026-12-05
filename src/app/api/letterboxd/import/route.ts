import { NextResponse, type NextRequest } from "next/server";
import { requireApiAccess, safeApiError } from "@/lib/api-guard";
import {
  parseLetterboxdFileBuffer,
  type NormalizedLetterboxdItem,
} from "@/lib/letterboxd";
import {
  saveLetterboxdProfileUsername,
  syncLetterboxdBatch,
} from "@/lib/letterboxd-sync";
import { recomputeAndSaveTasteProfile } from "@/lib/taste-engine";

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

interface ImportBatchRequestBody {
  items?: NormalizedLetterboxdItem[];
  letterboxdUsername?: string | null;
  isFinalBatch?: boolean;
}

export async function POST(request: NextRequest) {
  const denied = await requireApiAccess(request, { bucket: "import" });
  if (denied) return denied;

  try {
    const contentType = request.headers.get("content-type") ?? "";

    // Modo A: Subida directa de archivo (.zip o .csv) por FormData
    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      const file = formData.get("file");
      const manualUsername = formData.get("username");

      if (!(file instanceof File)) {
        return NextResponse.json(
          { error: "Adjunta un archivo .zip o .csv válido en el campo 'file'." },
          { status: 400 }
        );
      }

      if (file.size > MAX_UPLOAD_BYTES) {
        return NextResponse.json(
          { error: "El archivo supera el tamaño máximo permitido (10 MB)." },
          { status: 413 }
        );
      }

      const arrayBuffer = await file.arrayBuffer();
      const parsed = await parseLetterboxdFileBuffer(arrayBuffer, file.name);

      const usernameToSave =
        typeof manualUsername === "string" && manualUsername.trim()
          ? manualUsername.trim().slice(0, 60)
          : parsed.detectedUsername;

      if (usernameToSave) {
        await saveLetterboxdProfileUsername(usernameToSave, false);
      }

      const result = await syncLetterboxdBatch(
        parsed.items,
        "letterboxd_csv",
        5
      );
      await recomputeAndSaveTasteProfile().catch(() => {});

      return NextResponse.json({
        parsedStats: parsed.stats,
        detectedUsername: usernameToSave ?? null,
        ...result,
      });
    }

    // Modo B: Lotes JSON progresivos desde la interfaz con barra de progreso en vivo
    const body = (await request.json()) as ImportBatchRequestBody;

    if (body.letterboxdUsername?.trim()) {
      await saveLetterboxdProfileUsername(
        body.letterboxdUsername.trim().slice(0, 60),
        false
      );
    }

    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0) {
      return NextResponse.json(
        { error: "No se recibieron películas en el lote para sincronizar." },
        { status: 400 }
      );
    }

    // Limitamos cada lote a máximo 25 elementos para mantener respuesta rápida y estable
    const safeBatch = rawItems.slice(0, 25);
    const result = await syncLetterboxdBatch(safeBatch, "letterboxd_csv", 5);

    if (body.isFinalBatch) {
      await recomputeAndSaveTasteProfile().catch(() => {});
    }

    return NextResponse.json(result);
  } catch (err) {
    return safeApiError(
      err,
      "Error procesando la importación de Letterboxd."
    );
  }
}
