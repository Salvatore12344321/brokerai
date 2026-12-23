import { createServerSupabase } from "@/lib/supabase-server";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return text("Fascicolo non trovato.", 404);
  const supabase = await createServerSupabase();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return text("Accedi all'agenzia per aprire il fascicolo.", 401);
  const document = await supabase.from("set_informativi").select("file_url").eq("id", id).maybeSingle();
  const path = typeof document.data?.file_url === "string" ? document.data.file_url : "";
  if (document.error || !path) return text("Il PDF non è in archivio. Salva di nuovo il set.", 404);
  const saved = await supabase.storage.from("documenti").download(path);
  if (saved.error || !saved.data) return text("Il PDF non è disponibile nello storage. Salva di nuovo il set.", 404);
  const bytes = new Uint8Array(await saved.data.arrayBuffer());
  const pdf = bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
  if (!pdf) return text("Il file in archivio non è un PDF. Salva di nuovo il set.", 404);
  return new Response(new Blob([bytes], { type: "application/pdf" }), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": 'inline; filename="Set informativo.pdf"',
      "Cache-Control": "private, no-store",
    },
  });
}

function text(message: string, status: number) {
  return new Response(message, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
