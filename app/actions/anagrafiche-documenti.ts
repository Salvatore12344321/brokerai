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
import { vetrinaPubblica } from "@/lib/vetrina";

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
  if (vetrinaPubblica) return { ok: false, error: "In questa vetrina non si inseriscono documenti." };
  const supabase = await createServerSupabase();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) return { ok: false, error: "Accedi all'agenzia." };

  const profilo = await supabase.from("profili_utenti").select("organizzazione_id").eq("id", userId).maybeSingle();
  const organizzazioneId = profilo.data?.organizzazione_id;
  if (!organizzazioneId) return { ok: false, error: "Crea l'agenzia prima di archiviare documenti." };

  const soggettoTipo = String(formData.get("soggettoTipo") ?? "");
  const soggettoId = String(formData.get("soggettoId") ?? "").trim();
  const soggettoChiave = String(formData.get("soggettoChiave") ?? "").trim();
  const soggettoNome = String(formData.get("soggettoNome") ?? "").trim();
  const confermaMismatch = String(formData.get("confermaMismatch") ?? "") === "1";
  let tipo = String(formData.get("tipo") ?? "");
  const modalitaImportRaw = String(formData.get("modalitaImport") ?? "singola_compagnia").trim();
  const modalitaImport: ModalitaMandato =
    modalitaImportRaw === "multi_compagnia" || soggettoTipo === "collaborazione"
      ? "multi_compagnia"
      : "singola_compagnia";
  const file = formData.get("file");
  const identitaLocale: IdentitaLocale = {
    denominazione: soggettoNome,
    titolare: String(formData.get("soggettoTitolare") ?? "").trim(),
    nome: String(formData.get("soggettoNomePersona") ?? "").trim(),
    cognome: String(formData.get("soggettoCognome") ?? "").trim(),
    rui: String(formData.get("soggettoRui") ?? "").trim().toUpperCase(),
    codiceFiscale: String(formData.get("soggettoCf") ?? "").trim().toUpperCase(),
    partitaIva: String(formData.get("soggettoPiva") ?? "").trim(),
    dataNascita: String(formData.get("soggettoNascita") ?? "").trim(),
  };

  if (!isSoggettoTipo(soggettoTipo)) return { ok: false, error: "Soggetto non valido." };
  if (!soggettoChiave) return { ok: false, error: "Manca la scheda di destinazione." };
  if (!TIPI.has(tipo)) return { ok: false, error: "Scegli se è mandato, schema provvigioni o altro." };
  if (!(file instanceof File) || file.size <= 0) return { ok: false, error: "Trascina o scegli un PDF." };
  if (!/\.pdf$/i.test(file.name) && file.type !== "application/pdf") {
    return { ok: false, error: "Accetto solo PDF." };
  }

  // unpdf può "detachare" l'ArrayBuffer: copie separate per regex, albero Gemini e upload.
  const originale = await file.arrayBuffer();
  const perRegex = new Uint8Array(originale.slice(0));
  const perAlbero = new Uint8Array(originale.slice(0));
  const perUpload = Buffer.from(originale.slice(0));
  const lettura = await leggiAccordoRete(perRegex);
  if (lettura.aliquote.length > 0 && tipo === "altro") tipo = "schema_provvigioni";

  const parteDoc = parteAttesaPerScheda(soggettoTipo, lettura);
  const nelDocumento = soggettoAttesoPerScheda(soggettoTipo, lettura);
  const tipoFuoriLuogo = avvisoTipoScheda(soggettoTipo, lettura);
  if (!confermaMismatch && (tipoFuoriLuogo || (soggettoNome && nelDocumento))) {
    const check = identitaSchedaCompatibile(identitaLocale, parteDoc);
    if (tipoFuoriLuogo || !check.ok) {
      return {
        ok: false,
        mismatch: true,
        scheda: soggettoNome,
        documento: nelDocumento || lettura.controparte.denominazione || lettura.agente.denominazione,
        error: "I dati del PDF non coincidono con la scheda.",
      };
    }
  }

  const id = crypto.randomUUID();
  const safeName = file.name.replace(/[^\w.\-()+ ]+/g, "_").slice(0, 120) || "documento.pdf";
  const folder = slugPath(soggettoTipo, soggettoChiave);
  const storagePath = `${organizzazioneId}/rete/${folder}/${id}/${safeName}`;

  const upload = await supabase.storage.from("documenti").upload(storagePath, perUpload, {
    contentType: file.type || "application/pdf",
    upsert: false,
  });
  if (upload.error) {
    console.error("documenti_rete upload", upload.error.message, storagePath);
    const msg = upload.error.message || "";
    if (/detached ArrayBuffer|ArrayBuffer\.prototype\.slice/i.test(msg)) {
      return { ok: false, error: "Lettura PDF e salvataggio in conflitto. Ricarica la pagina e riprova." };
    }
    if (/bucket|not found|does not exist/i.test(msg)) {
      return { ok: false, error: "Manca il bucket «documenti» su Supabase. Esegui supabase_migration_v22_storage_documenti.sql." };
    }
    if (/row-level security|policy|permission|not authorized|403/i.test(msg)) {
      return {
        ok: false,
        error: "Permessi storage insufficienti sul bucket documenti. Esegui supabase_migration_v22_storage_documenti.sql.",
      };
    }
    return { ok: false, error: `Non sono riuscito a salvare il PDF nello storage. (${msg})` };
  }

  const inserted = await supabase.from("documenti_rete").insert({
    id,
    organizzazione_id: organizzazioneId,
    soggetto_tipo: soggettoTipo,
    soggetto_chiave: soggettoChiave,
    tipo,
    nome_file: safeName,
    storage_path: storagePath,
    mime_type: file.type || "application/pdf",
    dimensione_byte: file.size,
  });

  if (inserted.error) {
    await supabase.storage.from("documenti").remove([storagePath]);
    if (/documenti_rete|schema cache|does not exist/i.test(inserted.error.message)) {
      return { ok: false, error: SQL_DOC };
    }
    console.error("documenti_rete insert", inserted.error.message);
    return { ok: false, error: "Il PDF è stato caricato ma non registrato. Riprova." };
  }

  let rateNote = "";
  const versoTabella = documentoVersoTabellaGemini({
    soggettoTipo,
    tipoDocumento: tipo,
  });
  const versoAlbero = documentoVersoAlberoCompagnie({
    soggettoTipo,
    tipoDocumento: tipo,
    tipoRapporto: lettura.tipoRapporto,
  });

  if (versoTabella || (versoAlbero && (tipo === "mandato" || tipo === "schema_provvigioni" || lettura.aliquote.length > 0))) {
    const correzioni = await caricaCorrezioniManual(supabase, organizzazioneId);
    const compagniaScheda = (soggettoNome || "").trim();
    const ambito: AmbitoProvvigioni =
      soggettoTipo === "collaborazione"
        ? "collaborazione"
        : soggettoTipo === "collaboratore"
          ? "subagente"
          : "mandato_diretto";

    // Collaborazione / subagente: sempre estrazione multi-capace, solo regole (no nodi compagnia).
    if (ambito === "collaborazione" || ambito === "subagente") {
      const estrazione = await estraiMandatoCompleto(perAlbero, {
        modalita: "multi_compagnia",
        correzioniManual: correzioni,
      });
      const vociMulti = estrazione.alberi.reduce(
        (sum, a) => sum + (a.voci?.length || 0) + conteggioFoglieAlbero(a.children),
        0,
      );
      if (!estrazione.alberi.length || vociMulti <= 0) {
        revalidatePath("/anagrafiche");
        revalidatePath("/provvigioni");
        return {
          ok: false,
          error:
            estrazione.errore ||
            `PDF «${safeName}» archiviato, ma Gemini non ha estratto voci. I dati precedenti NON sono stati aggiornati.`,
        };
      }
      // Subagente: sempre anteprima per scegliere il canale (Diretto / via Partner).
      // Collaborazione multi: anteprima compagnie; mono: salva subito.
      const avvisoChunk = estrazione.avvisi?.length
        ? ` Attenzione: ${estrazione.avvisi.join(" ")}`
        : "";
      const serveAnteprima = ambito === "subagente" || estrazione.alberi.length > 1;
      if (serveAnteprima) {
        const compagnie = await mappaCompagnieAnteprima(supabase, organizzazioneId, estrazione, ambito);
        revalidatePath("/anagrafiche");
        const routeId = soggettoId || soggettoChiave;
        revalidatePath(`/anagrafiche/${soggettoTipo}/${encodeURIComponent(routeId)}`);
        return {
          ok: true,
          previewMulti: true,
          documentoId: id,
          compagnie,
          estrazioneJson: JSON.stringify(estrazione),
          ambito,
          soggettoNome: compagniaScheda,
          soggettoId: soggettoId || soggettoChiave,
          message:
            (ambito === "subagente"
              ? `PDF archiviato. Associa ciascuna compagnia al canale (Diretto o via Partner), poi conferma.`
              : `PDF archiviato. Rilevate ${compagnie.length} compagnie nell'accordo: conferma per salvare (senza creare nuove mandanti).`) +
            avvisoChunk,
        };
      }
      const one = await importaAlberiPerAmbito(supabase, {
        organizzazioneId,
        documentoId: id,
        alberi: estrazione.alberi,
        ambito,
        soggettoNome: compagniaScheda,
        soggettoId: soggettoId || soggettoChiave,
        canaliPerCompagnia: {},
      });
      if (!one.ok) return { ok: false, error: one.message };
      rateNote = ` ${one.message}${avvisoChunk}`;
    } else if (modalitaImport === "multi_compagnia") {
      const estrazione = await estraiMandatoCompleto(perAlbero, {
        modalita: "multi_compagnia",
        correzioniManual: correzioni,
      });
      const vociMulti = estrazione.alberi.reduce(
        (sum, a) => sum + (a.voci?.length || 0) + conteggioFoglieAlbero(a.children),
        0,
      );
      if (!estrazione.alberi.length || vociMulti <= 0) {
        revalidatePath("/anagrafiche");
        revalidatePath("/provvigioni");
        return {
          ok: false,
          error:
            estrazione.errore ||
            `PDF «${safeName}» archiviato, ma Gemini non ha estratto voci multi-compagnia. I dati precedenti NON sono stati aggiornati. Usa «Rielabora %» o riprova.`,
        };
      }
      if (estrazione.alberi.length === 1 && estrazione.modalita === "singola_compagnia") {
        const one = await importaAlberiMandato(supabase, {
          organizzazioneId,
          documentoId: id,
          alberi: estrazione.alberi,
          forzaNome: compagniaScheda || null,
        });
        if (!one.ok) {
          return {
            ok: false,
            error: `PDF archiviato, ma import fallito: ${one.message}`,
          };
        }
        rateNote = ` ${one.message}`;
      } else {
        const compagnie = await mappaCompagnieAnteprima(supabase, organizzazioneId, estrazione, "mandato_diretto");
        revalidatePath("/anagrafiche");
        const routeId = soggettoId || soggettoChiave;
        revalidatePath(`/anagrafiche/${soggettoTipo}/${encodeURIComponent(routeId)}`);
        return {
          ok: true,
          previewMulti: true,
          documentoId: id,
          compagnie,
          estrazioneJson: JSON.stringify(estrazione),
          ambito: "mandato_diretto",
          soggettoNome: compagniaScheda,
          soggettoId: soggettoId || soggettoChiave,
          message: `PDF archiviato. Rilevate ${compagnie.length} compagnie: conferma per importare i mandati diretti.`,
        };
      }
    } else {
      // Mandante singola compagnia → nodi + regole mandato_diretto.
      const albero = await leggiMandatoAlbero(perAlbero, {
        modalita: "singola_compagnia",
        compagniaFocus: compagniaScheda || null,
        correzioniManual: correzioni,
      });
      const letturaPerScheda: LetturaMandatoAlbero = {
        ...albero,
        compagnia: compagniaScheda || albero.compagnia,
      };
      if (!(letturaPerScheda.voci?.length || letturaPerScheda.children.length)) {
        revalidatePath("/anagrafiche");
        revalidatePath("/provvigioni");
        return {
          ok: false,
          error:
            albero.errore ||
            `PDF «${safeName}» archiviato, ma nessuna voce estratta dalla tabella. I dati precedenti NON sono stati aggiornati. Usa «Rielabora %».`,
        };
      }
      const mandanteId = await trovaMandanteId(
        supabase,
        organizzazioneId,
        compagniaScheda || albero.compagnia,
      );
      const merged = await mergeAlberoMandato(supabase, {
        organizzazioneId,
        lettura: letturaPerScheda,
        documentoId: id,
        mandanteId,
      });
      if (!merged.ok) {
        return {
          ok: false,
          error:
            merged.error.includes("v23") ||
            merged.error.includes("v25") ||
            merged.error.includes("v26") ||
            merged.error.includes("nodi_provvigionali") ||
            merged.error.includes("ambito")
              ? merged.error
              : `PDF archiviato, ma salvataggio fallito: ${merged.error}`,
        };
      }
      const nVoci = letturaPerScheda.voci?.length || merged.creati;
      rateNote = ` Tabella mandato diretto aggiornata su ${letturaPerScheda.compagnia} (${albero.fonte}): ${nVoci} voci.`;
    }
  } else if (lettura.aliquote.length > 0) {
    const saved = await salvaAliquote(supabase, {
      organizzazioneId,
      soggettoTipo,
      soggettoChiave,
      documentoId: id,
      lettura,
    });
    if (!saved.ok) rateNote = ` ${saved.error}`;
    else rateNote = ` Registrate ${saved.count} aliquote (nuova produzione e rinnovo).`;
  } else if (tipo === "schema_provvigioni" || tipo === "mandato") {
    rateNote = " Nel PDF non ho trovato una tabella di provvigioni da registrare.";
  }

  if (soggettoTipo === "collaboratore") {
    await integraAnagraficaDaAccordo(supabase, soggettoChiave, parteDoc);
  }

  const ruoloNote = lettura.tipoRapporto !== "sconosciuto" ? ` ${riepilogoParti(lettura)}` : "";
  revalidatePath("/anagrafiche");
  revalidatePath("/provvigioni");
  const routeId = soggettoId || soggettoChiave;
  revalidatePath(`/anagrafiche/${soggettoTipo}/${encodeURIComponent(routeId)}`);
  return {
    ok: true,
    message: `${messaggioTipo(tipo as "mandato" | "schema_provvigioni" | "altro")}${rateNote}${ruoloNote}`,
  };
}

export async function urlDocumentoRete(id: string): Promise<UrlEsito> {
  if (vetrinaPubblica) return { ok: false, error: "In questa vetrina non si aprono documenti." };
  const supabase = await createServerSupabase();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) return { ok: false, error: "Accedi all'agenzia." };

  const row = await supabase.from("documenti_rete").select("storage_path").eq("id", id).maybeSingle();
  if (row.error || !row.data?.storage_path) {
    if (row.error && /documenti_rete|schema cache|does not exist/i.test(row.error.message)) {
      return { ok: false, error: SQL_DOC };
    }
    return { ok: false, error: "Documento non trovato." };
  }

  const signed = await supabase.storage.from("documenti").createSignedUrl(row.data.storage_path, 120);
  if (signed.error || !signed.data?.signedUrl) return { ok: false, error: "Il PDF non è disponibile." };
  return { ok: true, url: signed.data.signedUrl };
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
  if (vetrinaPubblica) return { ok: false, error: "In questa vetrina non si inseriscono documenti." };
  const supabase = await createServerSupabase();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) return { ok: false, error: "Accedi all'agenzia." };
  const profilo = await supabase.from("profili_utenti").select("organizzazione_id").eq("id", userId).maybeSingle();
  const organizzazioneId = profilo.data?.organizzazione_id;
  if (!organizzazioneId) return { ok: false, error: "Organizzazione non trovata." };

  let estrazione: EstrazioneMandatoCompleta;
  try {
    estrazione = JSON.parse(input.estrazioneJson) as EstrazioneMandatoCompleta;
  } catch {
    return { ok: false, error: "Payload estrazione non valido. Ricarica il PDF." };
  }
  if (!estrazione.alberi?.length) {
    return { ok: false, error: "Nessun albero da importare." };
  }

  const ambito = input.ambito ?? "mandato_diretto";
  const result =
    ambito === "mandato_diretto"
      ? await importaAlberiMandato(supabase, {
          organizzazioneId,
          documentoId: input.documentoId,
          alberi: estrazione.alberi,
        })
      : await importaAlberiPerAmbito(supabase, {
          organizzazioneId,
          documentoId: input.documentoId,
          alberi: estrazione.alberi,
          ambito,
          soggettoNome: String(input.soggettoNome ?? "").trim(),
          soggettoId: String(input.soggettoId ?? "").trim(),
          canaliPerCompagnia: input.canaliPerCompagnia ?? {},
        });
  if (!result.ok) {
    return {
      ok: false,
      error:
        result.message.includes("nodi_provvigionali")
          ? SQL_NODI
          : result.message.includes("ambito") || result.message.includes("v26")
            ? result.message
            : result.message,
    };
  }
  revalidatePath("/anagrafiche");
  revalidatePath("/provvigioni");
  return { ok: true, message: result.message };
}
