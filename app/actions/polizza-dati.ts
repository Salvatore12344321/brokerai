"use server";

import { revalidatePath } from "next/cache";
import { clienteDaContraente, eEtichettaRuoloContraente, parseItalianNumber, pulisciContraente } from "@/lib/policy";
import { createServerSupabase } from "@/lib/supabase-server";

const FRAZIONI = new Set(["annuale", "semestrale", "quadrimestrale", "trimestrale", "mensile"]);
const MODALITA = new Set([
  "pagamento_diretto",
  "contanti",
  "bonifico",
  "carta_credito",
  "carta_prepagata",
  "assegno",
  "altro",
  "rateale",
]);
const PRIMA_RATA = new Set([
  "pagamento_diretto",
  "contanti",
  "bonifico",
  "carta_credito",
  "carta_prepagata",
  "assegno",
  "altro",
]);
const CANALI = new Set(["mandato_diretto", "altra_agenzia", "altro_broker", "altro"]);

export type EsitoDati = { ok: true } | { ok: false; error: string };

export async function aggiornaDatiPolizza(formData: FormData): Promise<EsitoDati> {
  const id = testo(formData.get("id"));
  if (!id) return { ok: false, error: "Polizza non trovata." };

  const supabase = await createServerSupabase();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return { ok: false, error: "Accedi all'agenzia per modificare la polizza." };

  const trovata = await supabase.from("polizze").select("id, contraente_id").eq("id", id).maybeSingle();
  if (trovata.error || !trovata.data) return { ok: false, error: "Polizza non trovata." };

  const completa = testo(formData.get("ambito")) !== "quietanza";
  const decorrenza = iso(formData.get("decorrenza"));
  const prossima = iso(formData.get("prossimaScadenza"));
  const scadenza = iso(formData.get("scadenza"));
  const frazionamento = testo(formData.get("frazionamento"));
  if (!decorrenza || !prossima || !scadenza) return { ok: false, error: "Indica decorrenza, prossima scadenza e scadenza." };
  if (!FRAZIONI.has(frazionamento)) return { ok: false, error: "Il frazionamento non è valido." };
  if (scadenza < decorrenza) return { ok: false, error: "La scadenza non può precedere la decorrenza." };
  if (prossima < decorrenza || prossima > scadenza) {
    return { ok: false, error: "La prossima scadenza deve stare tra decorrenza e scadenza." };
  }

  const incassata = testo(formData.get("incassata")) === "incassata";
  const dataIncasso = incassata ? iso(formData.get("dataIncasso")) : "";
  const modalita = incassata ? voce(formData.get("modalita"), MODALITA) : "";
  if (incassata && !dataIncasso) {
    return { ok: false, error: "Per una quietanza pagata indica la data di incasso." };
  }
  if (incassata && !modalita) {
    return { ok: false, error: "Scegli la modalità di pagamento, oppure Altro." };
  }
  if (incassata && modalita === "rateale" && !voce(formData.get("modalitaPrimaRata"), PRIMA_RATA)) {
    return { ok: false, error: "Scegli la modalità della prima rata, oppure Altro." };
  }

  const importi = {
    premio_netto: denaro(formData.get("premioNetto")),
    premio_netto_rca: denaro(formData.get("premioNettoRca")),
    premio_netto_accessorie: denaro(formData.get("premioNettoAccessorie")),
    imposte: denaro(formData.get("imposte")),
    contributo_ssn: denaro(formData.get("contributoSsn")),
    premio_lordo: denaro(formData.get("premioLordo")),
    importo_prima_rata: denaro(formData.get("importoPrimaRata")),
    importo_cassa: denaro(formData.get("importoCassa")),
  };
  if (Object.values(importi).some((value) => value === null)) {
    return { ok: false, error: "Controlla gli importi: usa solo numeri, come 1.234,56." };
  }

  const payload: Record<string, string | number | null> = {
    frazionamento,
    decorrenza,
    prossima_scadenza_rata: prossima,
    scadenza,
    stato_incasso: incassata ? "incassata" : "da_incassare",
    data_incasso: dataIncasso || null,
    modalita_pagamento: modalita || null,
    modalita_prima_rata: voce(formData.get("modalitaPrimaRata"), PRIMA_RATA) || null,
    note: testo(formData.get("note")) || null,
    ...importi,
  };

  if (completa) {
    const compagnia = testo(formData.get("compagnia"));
    const prodotto = testo(formData.get("prodotto"));
    const ramo = testo(formData.get("ramo"));
    if (!compagnia || !prodotto) return { ok: false, error: "Compagnia e prodotto restano obbligatori." };
    const canale = voce(formData.get("canale"), CANALI);
    if (canale && canale !== "mandato_diretto" && !testo(formData.get("fornitoreMonte"))) {
      return { ok: false, error: "Cerca l'intermediario con il codice RUI." };
    }
    Object.assign(payload, {
      compagnia,
      prodotto,
      ramo,
      codice_ramo: testo(formData.get("codiceRamo")) || null,
      targa: testo(formData.get("targa")) || null,
      canale_monte: canale || null,
      codice_agenzia: testo(formData.get("codiceAgenzia")) || null,
      codice_subagenzia: testo(formData.get("codiceSubagenzia")) || null,
      fornitore_monte: testo(formData.get("fornitoreMonte")) || null,
      produttore_esterno: testo(formData.get("produttoreEsterno")) || null,
    });
  }

  const updated = await supabase.from("polizze").update(payload).eq("id", id);
  if (updated.error) return { ok: false, error: messaggio(updated.error.message) };

  if (completa && trovata.data.contraente_id) {
    const contraente = testo(formData.get("contraente"));
    const fiscale = await supabase
      .from("clienti")
      .select("partita_iva, codice_fiscale")
      .eq("id", trovata.data.contraente_id)
      .maybeSingle();
    const anagrafica: Record<string, string | null> = {
      indirizzo: testo(formData.get("indirizzo")) || null,
      telefono: testo(formData.get("telefono")) || null,
      email: testo(formData.get("email")) || null,
    };
    if (contraente && !eEtichettaRuoloContraente(contraente)) {
      const nome = clienteDaContraente(
        pulisciContraente(contraente),
        fiscale.data?.partita_iva ?? fiscale.data?.codice_fiscale ?? null,
      );
      anagrafica.nome = nome.nome;
      anagrafica.cognome = nome.cognome;
    }
    const cliente = await supabase.from("clienti").update(anagrafica).eq("id", trovata.data.contraente_id);
    if (cliente.error) return { ok: false, error: "La quietanza è aggiornata, ma l'anagrafica non ha accettato la modifica." };
  }

  revalidatePath("/");
  revalidatePath("/polizze");
  revalidatePath("/clienti");
  return { ok: true };
}

function testo(value: FormDataEntryValue | null) {
  return String(value ?? "").trim();
}

function iso(value: FormDataEntryValue | null) {
  const raw = testo(value).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : "";
}

function voce(value: FormDataEntryValue | null, ammessi: Set<string>) {
  const raw = testo(value);
  return ammessi.has(raw) ? raw : "";
}

function denaro(value: FormDataEntryValue | null) {
  const raw = testo(value);
  if (!raw) return 0;
  const numero = parseItalianNumber(raw);
  if (numero === null || numero < 0) return null;
  return numero;
}

export async function incassaPolizza(formData: FormData): Promise<EsitoDati> {
  const id = testo(formData.get("id"));
  if (!id) return { ok: false, error: "Polizza non trovata." };
  const supabase = await createServerSupabase();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return { ok: false, error: "Accedi all'agenzia per modificare la polizza." };
  const incassata = testo(formData.get("incassata")) !== "da_incassare";
  const dataIncasso = incassata ? iso(formData.get("dataIncasso")) : "";
  const modalita = incassata ? voce(formData.get("modalita"), MODALITA) : "";
  if (incassata && !dataIncasso) return { ok: false, error: "Indica la data di incasso." };
  if (incassata && !modalita) return { ok: false, error: "Scegli la modalità di pagamento, oppure Altro." };
  const updated = await supabase
    .from("polizze")
    .update({
      stato_incasso: incassata ? "incassata" : "da_incassare",
      data_incasso: dataIncasso || null,
      modalita_pagamento: modalita || null,
    })
    .eq("id", id);
  if (updated.error) return { ok: false, error: messaggio(updated.error.message) };
  revalidatePath("/lavorazione");
  revalidatePath("/polizze");
  revalidatePath("/");
  return { ok: true };
}

function messaggio(errore: string) {
  if (/polizze_incasso_coerenza/i.test(errore)) {
    return "Per segnare pagata una quietanza senza modalità esegui supabase_migration_v16_incasso_senza_modalita.sql nel SQL Editor.";
  }
  if (/polizze_date_check/i.test(errore)) return "Controlla decorrenza, prossima scadenza e scadenza.";
  if (/polizze_importi|premio_/i.test(errore)) return "Gli importi non sono accettati.";
  return "Non riesco a salvare queste modifiche.";
}
