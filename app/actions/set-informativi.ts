"use server";

import { revalidatePath } from "next/cache";
import { splitPdf } from "@/lib/pdf-parts";
import { ensureProductLibrary, identityOf, productFiles, withIdentityName } from "@/lib/product-library";
import { companiesMatch } from "@/lib/set-informativi";
import { createServerSupabase } from "@/lib/supabase-server";

const MAX_BYTES = 50 * 1024 * 1024;
const SQL_HINT = "Esegui supabase_migration_v6_set_informativi.sql nel SQL Editor di Supabase.";

export async function saveInformativeSet(
  formData: FormData,
): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const supabase = await createServerSupabase();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (!userId) return { ok: false, error: "Accedi all'agenzia per caricare un fascicolo." };
  const profile = await supabase.from("profili_utenti").select("organizzazione_id").eq("id", userId).maybeSingle();
  if (!profile.data?.organizzazione_id) return { ok: false, error: "Crea l'agenzia prima di caricare un fascicolo." };

  const validoA = dateOrNull(text(formData, "validoA"));
  const note = text(formData, "note");
  const file = formData.get("file");
  if (!(file instanceof File) || file.size <= 0) return { ok: false, error: "Seleziona il PDF del fascicolo master." };
  if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
    return { ok: false, error: "Il fascicolo master è un PDF." };
  }
  if (file.size > MAX_BYTES) return { ok: false, error: "Il PDF supera 50 MB." };

  const organizzazioneId = profile.data.organizzazione_id;
  const bytes = new Uint8Array(await file.arrayBuffer());
  const parts = await splitPdf(bytes, file.name);
  const picked = await productFiles(parts);
  let setBytes = picked.setBytes;
  let setName = picked.setName;
  let contrattoBytes = picked.contrattoBytes;
  let contrattoName = picked.contrattoName;
  if (!setBytes && !contrattoBytes) {
    setBytes = bytes;
    setName = "Set Informativo.pdf";
  }
  const contrattoField = formData.get("contratto");
  if (contrattoField instanceof File && contrattoField.size > 0 && !setName.startsWith("Set Informativo")) {
    const extra = new Uint8Array(await contrattoField.arrayBuffer());
    const extraPicked = await productFiles(await splitPdf(extra, contrattoField.name));
    contrattoBytes = extraPicked.contrattoBytes ?? extraPicked.setBytes ?? extra;
    contrattoName = "Condizioni di assicurazione.pdf";
  }
  const identity = await identityOf(setBytes ?? contrattoBytes ?? bytes);
  if (!identity.compagnia || !identity.prodotto || !identity.validoDa) {
    return { ok: false, error: "Nel DIP aggiuntivo servono compagnia, prodotto e data di validità." };
  }
  if (validoA && validoA < identity.validoDa) {
    return { ok: false, error: "La data di fine validità è precedente all'inizio." };
  }
  const named = withIdentityName(
    { setBytes, setName, contrattoBytes, contrattoName },
    { compagnia: identity.compagnia, prodotto: identity.prodotto, validoDa: identity.validoDa },
  );
  const saved = await ensureProductLibrary(supabase, {
    organizzazioneId,
    compagnia: identity.compagnia,
    prodotto: identity.prodotto,
    codice: "",
    validoDa: identity.validoDa,
    setBytes: named.setBytes,
    setName: named.setName,
    contrattoBytes: named.contrattoBytes,
    contrattoName: named.contrattoName,
  });
  if (!saved?.id) return { ok: false, error: saved?.message || "Il PDF non è stato archiviato nello storage." };
  if (validoA || note) {
    await supabase
      .from("set_informativi")
      .update({
        ...(validoA ? { valido_a: validoA } : {}),
        ...(note ? { note } : {}),
      })
      .eq("id", saved.id);
  }
  revalidatePath("/libreria");
  revalidatePath("/polizze");
  return { ok: true, message: saved.message };
}

export async function assignPolicyCga(
  polizzaId: string,
  setId: string,
): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const supabase = await createServerSupabase();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return { ok: false, error: "Accedi all'agenzia per modificare il fascicolo." };
  if (!/^[0-9a-f-]{36}$/i.test(polizzaId)) return { ok: false, error: "Polizza non trovata." };
  if (setId && !/^[0-9a-f-]{36}$/i.test(setId)) return { ok: false, error: "Fascicolo non trovato." };

  const policy = await supabase.from("polizze").select("id, numero_polizza, compagnia").eq("id", polizzaId).maybeSingle();
  if (policy.error || !policy.data) return { ok: false, error: "Polizza non trovata." };

  let codice: string | null = null;
  let denominazione = "";
  let titolo = "";
  if (setId) {
    const rich = await supabase
      .from("set_informativi")
      .select("id, titolo_edizione, prodotto, codice_modello_cga, compagnia")
      .eq("id", setId)
      .maybeSingle();
    const plain = rich.error
      ? await supabase.from("set_informativi").select("id, titolo_edizione, prodotto, compagnia").eq("id", setId).maybeSingle()
      : rich;
    if (plain.error || !plain.data) return { ok: false, error: "Fascicolo non trovato." };
    const compagniaSet =
      "compagnia" in plain.data && typeof plain.data.compagnia === "string" ? plain.data.compagnia : "";
    const compagniaPolizza = typeof policy.data.compagnia === "string" ? policy.data.compagnia : "";
    if (compagniaSet && compagniaPolizza && !companiesMatch(compagniaSet, compagniaPolizza)) {
      return { ok: false, error: "Il fascicolo non appartiene alla compagnia di questa polizza." };
    }
    denominazione = "prodotto" in plain.data && typeof plain.data.prodotto === "string" ? plain.data.prodotto : "";
    titolo = denominazione || plain.data.titolo_edizione;
    codice =
      "codice_modello_cga" in plain.data && typeof plain.data.codice_modello_cga === "string" && plain.data.codice_modello_cga
        ? plain.data.codice_modello_cga
        : null;
  }

  const payload: Record<string, unknown> = {
    set_informativo_id: setId || null,
    codice_modello_cga: codice,
    ...(denominazione ? { prodotto: denominazione } : {}),
  };
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const result = await supabase.from("polizze").update(payload).eq("numero_polizza", policy.data.numero_polizza);
    if (!result.error) {
      revalidatePath("/polizze");
      return {
        ok: true,
        message: setId
          ? `Fascicolo aggiornato: ${titolo}. Sostituisce quello precedente e vale anche per i rinnovi.`
          : "Fascicolo rimosso da questa polizza e dai suoi rinnovi.",
      };
    }
    const missing = result.error.message.match(/column "?([a-z0-9_]+)"?/i)?.[1];
    if (!missing || !(missing in payload)) {
      return {
        ok: false,
        error: /set_informativo_id|schema cache|relation/i.test(result.error.message) ? SQL_HINT : result.error.message,
      };
    }
    delete payload[missing];
    if (Object.keys(payload).length === 0) return { ok: false, error: SQL_HINT };
  }
  return { ok: false, error: "Il fascicolo non è stato aggiornato." };
}

export async function openInformativeSet(
  id: string,
  quale: "set" | "contratto" = "set",
): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const supabase = await createServerSupabase();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return { ok: false, error: "Accedi all'agenzia per aprire il fascicolo." };
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, error: "Fascicolo non trovato." };
  const column = quale === "contratto" ? "contratto_url" : "file_url";
  const document = await supabase.from("set_informativi").select(column).eq("id", id).maybeSingle();
  const path = document.data && column in document.data ? String(document.data[column as keyof typeof document.data] ?? "") : "";
  if (document.error || !path) return { ok: false, error: "Fascicolo non trovato." };
  const signed = await supabase.storage.from("documenti").createSignedUrl(path, 120);
  if (signed.error || !signed.data?.signedUrl) return { ok: false, error: "Il PDF non è disponibile nello storage." };
  return { ok: true, url: signed.data.signedUrl };
}

function text(formData: FormData, key: string) {
  return String(formData.get(key) ?? "").replace(/\s+/g, " ").trim();
}

function dateOrNull(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}
