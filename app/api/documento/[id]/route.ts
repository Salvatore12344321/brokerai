import { createServerSupabase } from "@/lib/supabase-server";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return text("Documento non trovato.", 404);
  const supabase = await createServerSupabase();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return text("Accedi all'agenzia per aprire il documento.", 401);
  const document = await supabase.from("documenti").select("storage_path, mime_type, nome_file").eq("id", id).maybeSingle();
  const path = document.data?.storage_path ?? "";
  if (document.error || !path) return text("Il file non è in archivio.", 404);
  const saved = await supabase.storage.from("documenti").download(path);
  if (saved.error || !saved.data) return text("Il file non è disponibile nello storage.", 404);
  const bytes = new Uint8Array(await saved.data.arrayBuffer());
  const mime = document.data?.mime_type || "application/pdf";
  if (mime === "application/pdf" && !(bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46)) {
    return text("Il file in archivio non è un PDF. Salva di nuovo il documento.", 404);
  }
  const name = (document.data?.nome_file || "documento").replace(/["\\]/g, "");
  return new Response(new Blob([bytes], { type: mime }), {
    headers: {
      "Content-Type": mime,
      "Content-Disposition": `inline; filename="${name}"`,
      "Cache-Control": "private, no-store",
    },
  });
}

function text(message: string, status: number) {
  return new Response(message, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
