import { archiveIntake } from "@/lib/archive-intake";
import { parseIncomingDocument, type IntakeResult } from "@/lib/document-intake";

const MAX_BYTES = 20 * 1024 * 1024;

export async function POST(request: Request) {
  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File)) {
    return Response.json({ ok: false, error: "Seleziona un documento." }, { status: 400 });
  }
  const mimeType = mimeOf(file);
  if (!mimeType) {
    return Response.json({ ok: false, error: "Sono accettati PDF, JPG e PNG." }, { status: 400 });
  }
  if (file.size === 0 || file.size > MAX_BYTES) {
    return Response.json({ ok: false, error: "Il file è vuoto oppure supera 20 MB." }, { status: 413 });
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const parsed = await parseIncomingDocument({
    bytes: new Uint8Array(buffer),
    fileName: file.name,
    mimeType,
    base64Data: buffer.toString("base64"),
  });
  if (!parsed.ok) return Response.json({ ok: false, error: parsed.error });

  const saved = await archiveIntake(file, parsed.result, {
    rca: String(form.get("aliquotaRca") ?? ""),
    accessorie: String(form.get("aliquotaAccessorie") ?? ""),
  });
  const letto = riepilogo(parsed.result);
  if (!saved.ok) {
    return Response.json({
      ok: false,
      error: saved.error,
      letto,
      manuale: "manuale" in saved ? saved.manuale : "",
      auto: "auto" in saved ? saved.auto : false,
    });
  }
  return Response.json({ ok: true, message: saved.message, letto });
}

function riepilogo(result: IntakeResult) {
  if (result.tipo === "polizza") {
    return [result.draft.compagnia, result.draft.numeroPolizza, result.draft.contraente].filter(Boolean).join(" · ");
  }
  if (result.tipo === "libretto") return result.libretto.targa;
  if (result.tipo === "identita") return [result.identita.cognome, result.identita.nome].filter(Boolean).join(" ");
  if (result.tipo === "mandato") {
    return [result.mandato.compagnia, result.mandato.titolo].filter(Boolean).join(" · ") || "Schema provvigioni";
  }
  return [result.altro.cognome, result.altro.nome, result.altro.titolo].filter(Boolean).join(" · ");
}

function mimeOf(file: File) {
  const name = file.name.toLowerCase();
  if (file.type === "application/pdf" || name.endsWith(".pdf")) return "application/pdf";
  if (file.type === "image/png" || name.endsWith(".png")) return "image/png";
  if (file.type === "image/jpeg" || file.type === "image/jpg" || name.endsWith(".jpg") || name.endsWith(".jpeg")) {
    return "image/jpeg";
  }
  return "";
}
