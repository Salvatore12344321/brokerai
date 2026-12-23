"use server";

import { revalidatePath } from "next/cache";
import { leggiMandatoAlbero } from "@/lib/mandato-albero";
import { mergeAlberoMandato } from "@/lib/nodi-provvigionali";
import { createServerSupabase } from "@/lib/supabase-server";

export type ImportaTabellaEsito =
  | { ok: true; message: string; creati: number; aggiornati: number; compagnia: string }
  | { ok: false; error: string };

/**
 * Flusso unico e lineare per tabella/schema provvigioni:
 * PDF → Gemini (tutte le %) → albero della compagnia scelta.
 * Niente classificatore polizza/altro, niente scheda-documento.js.
 */
export async function importaTabellaProvvigioni(formData: FormData): Promise<ImportaTabellaEsito> {
  const supabase = await createServerSupabase();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) return { ok: false, error: "Accedi all'agenzia." };

  const profilo = await supabase.from("profili_utenti").select("organizzazione_id").eq("id", userId).maybeSingle();
  const organizzazioneId = profilo.data?.organizzazione_id as string | undefined;
  if (!organizzazioneId) return { ok: false, error: "Organizzazione non trovata." };

  const file = formData.get("file");
  const mandanteId = String(formData.get("mandanteId") ?? "").trim();
  const compagniaNome = String(formData.get("compagniaNome") ?? "").trim();
  if (!(file instanceof File) || file.size <= 0) return { ok: false, error: "Seleziona un PDF." };
  if (!compagniaNome && !mandanteId) return { ok: false, error: "Scegli la compagnia di destinazione." };

  let compagnia = compagniaNome;
  let mandanteUuid: string | null = mandanteId || null;
  if (mandanteId) {
    const row = await supabase
      .from("mandanti")
      .select("id, denominazione")
      .eq("organizzazione_id", organizzazioneId)
      .eq("id", mandanteId)
      .maybeSingle();
    if (row.data?.denominazione) {
      compagnia = String(row.data.denominazione).trim();
      mandanteUuid = String(row.data.id);
    }
  }
  if (!compagnia) return { ok: false, error: "Scegli la compagnia di destinazione." };

  const originale = await file.arrayBuffer();
  const perAlbero = new Uint8Array(originale.slice(0));
  const perUpload = Buffer.from(originale.slice(0));

  const id = crypto.randomUUID();
  const safeName = file.name.replace(/[^\w.\-()+ ]+/g, "_").slice(0, 120) || "tabella-provvigioni.pdf";
  const soggettoChiave = `compagnia|${compagnia.toUpperCase()}`;
  const storagePath = `${organizzazioneId}/rete/${soggettoChiave.replace(/\|/g, "_")}/${id}/${safeName}`;

  const upload = await supabase.storage.from("documenti").upload(storagePath, perUpload, {
    contentType: file.type || "application/pdf",
    upsert: false,
  });
  if (upload.error) {
    return { ok: false, error: `Salvataggio PDF fallito: ${upload.error.message}` };
  }

  const inserted = await supabase.from("documenti_rete").insert({
    id,
    organizzazione_id: organizzazioneId,
    soggetto_tipo: "mandante",
    soggetto_chiave: soggettoChiave,
    tipo: "schema_provvigioni",
    nome_file: safeName,
    storage_path: storagePath,
    mime_type: file.type || "application/pdf",
    dimensione_byte: file.size,
  });
  if (inserted.error) {
    await supabase.storage.from("documenti").remove([storagePath]);
    return { ok: false, error: `Registrazione documento fallita: ${inserted.error.message}` };
  }

  // Nessun filtro “solo se il PDF dice Groupama”: Gemini legge tutte le % della tabella.
  const albero = await leggiMandatoAlbero(perAlbero, {
    modalita: "singola_compagnia",
    compagniaFocus: null,
  });

  if (!(albero.voci?.length || albero.children.length)) {
    return {
      ok: false,
      error:
        albero.errore ||
        "Gemini non ha letto la tabella da questo PDF. Riprova tra un minuto, oppure usa Anagrafiche → Rielabora %.",
    };
  }

  const merged = await mergeAlberoMandato(supabase, {
    organizzazioneId,
    lettura: { ...albero, compagnia },
    documentoId: id,
    mandanteId: mandanteUuid,
  });
  if (!merged.ok) return { ok: false, error: merged.error };

  revalidatePath("/anagrafiche");
  revalidatePath("/provvigioni");
  revalidatePath(`/provvigioni/${merged.radiceId}`);

  const nVoci = albero.voci?.length || merged.creati;
  return {
    ok: true,
    compagnia,
    creati: merged.creati,
    aggiornati: merged.aggiornati,
    message: `Tabella mandato su «${compagnia}»: ${nVoci} voci (${albero.fonte}).`,
  };
}
