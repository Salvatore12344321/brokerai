"use server";

import { revalidatePath } from "next/cache";
import {
  avvisoTipoScheda,
  etichettaTipoRapporto,
  identitaSchedaCompatibile,
  leggiAccordoRete,
  parteAttesaPerScheda,
  soggettoAttesoPerScheda,
  type IdentitaLocale,
  type ParteRui,
} from "@/lib/accordo-rete";
import {
  isSoggettoTipo,
  type AmbitoProvvigioni,
  type SoggettoTipo,
} from "@/lib/anagrafiche-soggetto-shared";
import {
  estraiMandatoCompleto,
  leggiMandatoAlbero,
  type EstrazioneMandatoCompleta,
  type LetturaMandatoAlbero,
  type ModalitaMandato,
} from "@/lib/mandato-albero";
import {
  documentoVersoAlberoCompagnie,
  documentoVersoTabellaGemini,
  mergeAlberoMandato,
  salvaVociRegoleAmbito,
} from "@/lib/nodi-provvigionali";
import type { NodoMandatoGemini } from "@/lib/nodi-provvigionali-shared";
import { createServerSupabase } from "@/lib/supabase-server";

function conteggioFoglieAlbero(nodes: NodoMandatoGemini[] | undefined | null): number {
  let n = 0;
  for (const node of nodes ?? []) {
    const kids = node.children ?? [];
    if (!kids.length) n += 1;
    else n += conteggioFoglieAlbero(kids);
  }
  return n;
}

const TIPI = new Set(["mandato", "schema_provvigioni", "altro"]);
const SQL_HINT = "Esegui supabase_migration_v20_provvigioni_rete.sql nel SQL Editor di Supabase.";
const SQL_DOC = "Esegui supabase_migration_v19_documenti_rete.sql nel SQL Editor di Supabase.";
const SQL_NODI = "Esegui supabase_migration_v23_nodi_provvigionali.sql nel SQL Editor di Supabase.";

export type CompagniaAnteprima = {
  nome: string;
  nodiFoglia: number;
  matchSchedaId: string | null;
  matchSchedaNome: string | null;
  /** Canali suggeriti per subagente (diretto / via Partner). */
  canali?: string[];
  canaleDefault?: string;
};

type Esito =
  | {
      ok: true;
      message: string;
      previewMulti?: false;
    }
  | {
      ok: true;
      previewMulti: true;
      message: string;
      documentoId: string;
      compagnie: CompagniaAnteprima[];
      /** Payload serializzato da rimandare a confermaImportMultiMandato. */
      estrazioneJson: string;
      ambito: AmbitoProvvigioni;
      soggettoNome: string;
      soggettoId: string;
    }
  | { ok: false; error: string; mismatch?: false }
  | {
      ok: false;
      mismatch: true;
      error: string;
      scheda: string;
      documento: string;
    };
type UrlEsito = { ok: true; url: string } | { ok: false; error: string };

export async function archiviaDocumentoRete(formData: FormData): Promise<Esito> {
  return { ok: false, error: "In questa vetrina non si inseriscono documenti." };
}

export async function urlDocumentoRete(id: string): Promise<UrlEsito> {
  return { ok: false, error: "In questa vetrina non si aprono documenti." };
}

async function salvaAliquote(
  supabase: Awaited<ReturnType<typeof createServerSupabase>>,
  input: {
    organizzazioneId: string;
    soggettoTipo: SoggettoTipo;
    soggettoChiave: string;
    documentoId: string;
    lettura: Awaited<ReturnType<typeof leggiAccordoRete>>;
  },
) {
  const rows = input.lettura.aliquote.map((voce) => ({
    organizzazione_id: input.organizzazioneId,
    soggetto_tipo: input.soggettoTipo,
    soggetto_chiave: input.soggettoChiave,
    compagnia: voce.compagnia,
    prodotto: voce.prodotto,
    percentuale_nuova: voce.percentualeNuova,
    percentuale_rinnovo: voce.percentualeRinnovo,
    documento_id: input.documentoId,
  }));

  const written = await supabase.from("provvigioni_rete").upsert(rows, {
    onConflict: "organizzazione_id,soggetto_tipo,soggetto_chiave,compagnia,prodotto",
  });
  if (written.error) {
    if (/provvigioni_rete|schema cache|does not exist/i.test(written.error.message)) {
      return { ok: false as const, error: SQL_HINT };
    }
    console.error("provvigioni_rete", written.error.message);
    return { ok: false as const, error: "PDF archiviato, ma le aliquote non sono state salvate." };
  }

  if (input.soggettoTipo === "collaboratore" && input.lettura.codiceSubagenzia) {
    await collegaCodiceSubagenzia(supabase, {
      organizzazioneId: input.organizzazioneId,
      collaboratoreReteId: input.soggettoChiave,
      codice: input.lettura.codiceSubagenzia,
      compagnia: input.lettura.compagnia,
      percentuale: input.lettura.aliquote[0]?.percentualeNuova ?? null,
      percentualeAccessorie: input.lettura.aliquote[0]?.percentualeRinnovo ?? null,
    });
  }

  return { ok: true as const, count: rows.length };
}

async function collegaCodiceSubagenzia(
  supabase: Awaited<ReturnType<typeof createServerSupabase>>,
  input: {
    organizzazioneId: string;
    collaboratoreReteId: string;
    codice: string;
    compagnia: string;
    percentuale: number | null;
    percentualeAccessorie: number | null;
  },
) {
  const existing = await supabase.from("codici_agenzia").select("id").eq("codice", input.codice).maybeSingle();
  const payload: Record<string, unknown> = {
    organizzazione_id: input.organizzazioneId,
    codice: input.codice,
    tipo: "subagenzia",
    collaboratore_rete_id: input.collaboratoreReteId,
    compagnia: input.compagnia || null,
  };
  if (typeof input.percentuale === "number") {
    payload.percentuale = input.percentuale;
    payload.percentuale_accessorie = input.percentualeAccessorie ?? input.percentuale;
  }
  if (existing.data?.id) {
    await supabase.from("codici_agenzia").update(payload).eq("id", existing.data.id);
    return;
  }
  await supabase.from("codici_agenzia").insert(payload);
}

function slugPath(tipo: SoggettoTipo, chiave: string) {
  return `${tipo}/${chiave}`
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-zA-Z0-9/_-]+/g, "_")
    .replace(/_+/g, "_")
    .slice(0, 160);
}

async function trovaMandanteId(
  supabase: Awaited<ReturnType<typeof createServerSupabase>>,
  organizzazioneId: string,
  compagnia: string,
) {
  const nome = compagnia.trim();
  if (!nome) return null;
  const found = await supabase
    .from("mandanti")
    .select("id")
    .eq("organizzazione_id", organizzazioneId)
    .eq("tipo", "compagnia")
    .ilike("denominazione", nome)
    .maybeSingle();
  return (found.data?.id as string | undefined) ?? null;
}

function foldTxt(value: string) {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase("it-IT")
    .replace(/\s+/g, " ")
    .trim();
}

function messaggioTipo(tipo: "mandato" | "schema_provvigioni" | "altro") {
  if (tipo === "mandato") return "Mandato archiviato nella scheda.";
  if (tipo === "schema_provvigioni") return "Schema / accordo archiviato nella scheda.";
  return "Documento archiviato nella scheda.";
}

function riepilogoParti(lettura: Awaited<ReturnType<typeof leggiAccordoRete>>) {
  const pezzi = [etichettaTipoRapporto(lettura.tipoRapporto)];
  if (lettura.agente.denominazione) {
    pezzi.push(etichettaParte("Agente", lettura.agente));
  }
  if (lettura.controparte.denominazione) {
    const ruolo =
      lettura.controparte.sezione === "E"
        ? "Subagente"
        : lettura.tipoRapporto === "collaborazione"
          ? "Intermediario collaborante"
          : "Controparte";
    pezzi.push(etichettaParte(ruolo, lettura.controparte));
  }
  return pezzi.join(". ") + ".";
}

function etichettaParte(ruolo: string, parte: ParteRui) {
  const extra = [
    parte.rui,
    parte.dataNascita ? `nato/a ${parte.dataNascita}` : "",
    parte.partitaIva ? `P.IVA ${parte.partitaIva}` : "",
    parte.codiceFiscale ? `CF ${parte.codiceFiscale}` : "",
  ].filter(Boolean);
  return `${ruolo}: ${parte.denominazione}${extra.length ? ` · ${extra.join(" · ")}` : ""}`;
}

async function integraAnagraficaDaAccordo(
  supabase: Awaited<ReturnType<typeof createServerSupabase>>,
  collaboratoreId: string,
  parte: ParteRui,
) {
  if (!parte.denominazione && !parte.rui && !parte.partitaIva && !parte.codiceFiscale && !parte.dataNascita) return;
  const current = await supabase
    .from("collaboratori_rete")
    .select("codice_fiscale, partita_iva, data_nascita, email, rui")
    .eq("id", collaboratoreId)
    .maybeSingle();
  if (current.error || !current.data) return;
  const patch: Record<string, string> = {};
  if (parte.codiceFiscale && !current.data.codice_fiscale) patch.codice_fiscale = parte.codiceFiscale;
  if (parte.partitaIva && !current.data.partita_iva) patch.partita_iva = parte.partitaIva;
  if (parte.dataNascita && !current.data.data_nascita) patch.data_nascita = parte.dataNascita;
  if (parte.rui && !current.data.rui) patch.rui = parte.rui;
  if (Object.keys(patch).length === 0) return;
  await supabase.from("collaboratori_rete").update(patch).eq("id", collaboratoreId);
}

async function caricaCorrezioniManual(
  supabase: Awaited<ReturnType<typeof createServerSupabase>>,
  organizzazioneId: string,
): Promise<Array<{ etichetta: string; linea_id: string }>> {
  const rows = await supabase
    .from("nodi_provvigionali")
    .select("nome, etichetta_originale, linea_standard")
    .eq("organizzazione_id", organizzazioneId)
    .eq("classificato_manualmente", true)
    .not("linea_standard", "is", null)
    .limit(80);
  if (rows.error || !rows.data) return [];
  const out: Array<{ etichetta: string; linea_id: string }> = [];
  for (const row of rows.data) {
    const linea = String(row.linea_standard ?? "").trim();
    const etichetta = String(row.etichetta_originale || row.nome || "").trim();
    if (!linea || !etichetta) continue;
    out.push({ etichetta, linea_id: linea });
  }
  return out;
}

function contaFoglieAlbero(albero: LetturaMandatoAlbero): number {
  if (albero.voci?.length) return albero.voci.length;
  let n = 0;
  const walk = (nodes: LetturaMandatoAlbero["children"]) => {
    for (const node of nodes) {
      const kids = node.children ?? [];
      if (!kids.length) {
        n += 1;
        continue;
      }
      walk(kids);
    }
  };
  walk(albero.children);
  return n;
}

async function elencoCanaliDisponibili(
  supabase: Awaited<ReturnType<typeof createServerSupabase>>,
  organizzazioneId: string,
  compagnia: string,
): Promise<{ canali: string[]; canaleDefault: string }> {
  const canali = new Set<string>(["diretto"]);
  const regole = await supabase
    .from("regole_provvigionali")
    .select("ambito, intermediario, compagnia")
    .eq("organizzazione_id", organizzazioneId)
    .in("ambito", ["mandato_diretto", "collaborazione"]);
  const target = foldTxt(compagnia);
  for (const row of regole.data ?? []) {
    const c = foldTxt(String(row.compagnia ?? ""));
    if (!(c === target || c.includes(target) || target.includes(c))) continue;
    if (row.ambito === "mandato_diretto") canali.add("diretto");
    if (row.ambito === "collaborazione") {
      const partner = String(row.intermediario ?? "").trim();
      if (partner) canali.add(partner);
    }
  }
  const list = [...canali];
  return { canali: list, canaleDefault: list.includes("diretto") ? "diretto" : list[0] || "diretto" };
}

async function mappaCompagnieAnteprima(
  supabase: Awaited<ReturnType<typeof createServerSupabase>>,
  organizzazioneId: string,
  estrazione: EstrazioneMandatoCompleta,
  ambito: AmbitoProvvigioni = "mandato_diretto",
): Promise<CompagniaAnteprima[]> {
  const mandanti = await supabase
    .from("mandanti")
    .select("id, denominazione")
    .eq("organizzazione_id", organizzazioneId)
    .eq("tipo", "compagnia");
  const elenco = mandanti.data ?? [];
  const out: CompagniaAnteprima[] = [];
  for (const albero of estrazione.alberi) {
    const nome = albero.compagnia;
    const fold = foldTxt(nome);
    const match = elenco.find((m) => {
      const d = foldTxt(String(m.denominazione ?? ""));
      return d === fold || d.includes(fold) || fold.includes(d);
    });
    const item: CompagniaAnteprima = {
      nome,
      nodiFoglia: contaFoglieAlbero(albero),
      matchSchedaId: match ? String(match.id) : null,
      matchSchedaNome: match ? String(match.denominazione) : null,
    };
    if (ambito === "subagente") {
      const canali = await elencoCanaliDisponibili(supabase, organizzazioneId, nome);
      item.canali = canali.canali;
      item.canaleDefault = canali.canaleDefault;
    }
    out.push(item);
  }
  return out;
}

async function importaAlberiMandato(
  supabase: Awaited<ReturnType<typeof createServerSupabase>>,
  input: {
    organizzazioneId: string;
    documentoId: string;
    alberi: LetturaMandatoAlbero[];
    forzaNome?: string | null;
  },
): Promise<{ ok: true; message: string } | { ok: false; message: string }> {
  let creati = 0;
  let aggiornati = 0;
  const nomi: string[] = [];
  for (const albero of input.alberi) {
    const compagnia = (input.forzaNome && input.alberi.length === 1 ? input.forzaNome : albero.compagnia).trim();
    const mandanteId = await trovaMandanteId(supabase, input.organizzazioneId, compagnia);
    const merged = await mergeAlberoMandato(supabase, {
      organizzazioneId: input.organizzazioneId,
      lettura: { ...albero, compagnia },
      documentoId: input.documentoId,
      mandanteId,
    });
    if (!merged.ok) {
      return { ok: false, message: merged.error };
    }
    creati += merged.creati;
    aggiornati += merged.aggiornati;
    nomi.push(compagnia);
  }
  return {
    ok: true,
    message: `Importate ${nomi.length} tabelle mandato diretto (${nomi.join(", ")}): ${creati} voci.`,
  };
}

/** Collaborazione / subagente: solo regole_provvigionali, nessuna nuova mandante/nodo compagnia. */
async function importaAlberiPerAmbito(
  supabase: Awaited<ReturnType<typeof createServerSupabase>>,
  input: {
    organizzazioneId: string;
    documentoId: string;
    alberi: LetturaMandatoAlbero[];
    ambito: AmbitoProvvigioni;
    soggettoNome: string;
    soggettoId: string;
    canaliPerCompagnia?: Record<string, string>;
  },
): Promise<{ ok: true; message: string } | { ok: false; message: string }> {
  if (input.ambito === "mandato_diretto") {
    return importaAlberiMandato(supabase, {
      organizzazioneId: input.organizzazioneId,
      documentoId: input.documentoId,
      alberi: input.alberi,
    });
  }

  // Una sola pulizia per documento+accordo PRIMA del loop compagnie:
  // evita che ogni compagnia cancelli le precedenti (bug Volpato → restava solo l'ultima).
  {
    let delDoc = supabase
      .from("regole_provvigionali")
      .delete()
      .eq("organizzazione_id", input.organizzazioneId)
      .eq("ambito", input.ambito)
      .eq("documento_id", input.documentoId);
    if (input.ambito === "collaborazione" && input.soggettoNome.trim()) {
      delDoc = delDoc.eq("intermediario", input.soggettoNome.trim());
    }
    if (input.ambito === "subagente" && input.soggettoId.trim()) {
      delDoc = delDoc.eq("collaboratore_id", input.soggettoId.trim());
    }
    await delDoc;
  }

  let creati = 0;
  const nomi: string[] = [];
  for (const albero of input.alberi) {
    const compagnia = String(albero.compagnia || "").trim();
    if (!compagnia) continue;
    const voci = albero.voci?.length
      ? albero.voci
      : null;
    if (!voci?.length) {
      // Alberi gerarchici senza voci piatte: sync non supportato senza flatten — skip con errore chiaro.
      return {
        ok: false,
        message: `Nessuna voce tabellare per «${compagnia}». Ricarica il PDF con la pipeline Gemini v25.`,
      };
    }
    const canale =
      input.ambito === "subagente"
        ? String(input.canaliPerCompagnia?.[compagnia] ?? "diretto").trim() || "diretto"
        : null;
    const saved = await salvaVociRegoleAmbito(supabase, {
      organizzazioneId: input.organizzazioneId,
      compagnia,
      voci,
      documentoId: input.documentoId,
      contesto: {
        ambito: input.ambito,
        intermediario: input.ambito === "collaborazione" ? input.soggettoNome : "",
        collaboratoreId: input.ambito === "subagente" ? input.soggettoId : null,
        collaboratoreNome: input.ambito === "subagente" ? input.soggettoNome : null,
        canaleOrigine: canale,
      },
    });
    if (!saved.ok) return { ok: false, message: saved.error };
    creati += saved.creati;
    nomi.push(compagnia);
  }
  const label = input.ambito === "collaborazione" ? "accordo collaborazione" : "subagente";
  return {
    ok: true,
    message: `Salvate ${nomi.length} tabelle ${label} (${nomi.join(", ")}): ${creati} voci. Nessuna nuova compagnia creata.`,
  };
}

/** Conferma import multi-compagnia dopo l'anteprima. */
export async function confermaImportMultiMandato(input: {
  documentoId: string;
  estrazioneJson: string;
  ambito?: AmbitoProvvigioni;
  soggettoNome?: string;
  soggettoId?: string;
  /** Mappa compagnia → canale_origine (solo subagente). */
  canaliPerCompagnia?: Record<string, string>;
}): Promise<Esito> {
  return { ok: false, error: "In questa vetrina non si inseriscono documenti." };
}
