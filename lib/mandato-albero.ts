import { PDFDocument } from "pdf-lib";
import { extractText } from "unpdf";
import { estraiAccordoRete } from "@/lib/accordo-rete";
import { geminiModels } from "@/lib/gemini-channel";
import type {
  BaseCalcoloNodo,
  CondizioneMatchingNodo,
  NodoMandatoGemini,
  StatoValoreNodo,
  VoceMandatoPiatta,
} from "@/lib/nodi-provvigionali-shared";
import {
  classificaNomeProdotto,
  eLineaDiMacro,
  eMacroAreaStandard,
  getLineaById,
  getLineaByNomeOrId,
  LINEA_IDS_ENUM,
  normalizzaLineaId,
  tassonomiaComeTesto,
  tassonomiaPerPromptClassificazione,
  type ClassificazioneProdotto,
  type LineaId,
  type MacroAreaStandard,
} from "@/lib/tassonomia-prodotti";

/** Chunk da 1 pagina: massima qualità su tabelle ruotate/scansioni (es. Tayar pag. 8). */
const PAGES_PER_CHUNK = 1;
const CONFIDENZA_SOGLIA = 0.75;
/** Sotto questa soglia di caratteri OCR la pagina è considerata scansione: niente post-check %. */
const OCR_PAGINA_MIN_CHARS = 50;
/** Fase 2: batch piccoli, elaborati in sequenza (no Promise.all → meno 429/503). */
const FASE2_BATCH_SIZE = 10;
const FASE2_BATCH_RETRIES = 2;
const FASE2_RETRY_WAIT_MS = 1000;

export type ModalitaMandato = "singola_compagnia" | "multi_compagnia";

export type LetturaMandatoOpzioni = {
  /** Nome compagnia già selezionata in scheda (filtra Fase 1). */
  compagniaFocus?: string | null;
  /** Forza modalità; default auto dalla scheda. */
  modalita?: ModalitaMandato | "auto";
  /** Esempi da correzioni manuali precedenti. */
  correzioniManual?: Array<{ etichetta: string; linea_id: string }>;
};

export type LetturaMandatoAlbero = {
  compagnia: string;
  children: NodoMandatoGemini[];
  /** Lista piatta fedele al PDF (ordine + sezione). Fonte primaria per la tabella UI. */
  voci: VoceMandatoPiatta[];
  fonte: "gemini" | "regex";
  errore?: string;
  modalita?: ModalitaMandato;
  compagnieTrovate?: string[];
};

/** Risultato grezzo post Fase 1+2, utile all'anteprima multi-compagnia. */
export type EstrazioneMandatoCompleta = {
  modalita: ModalitaMandato;
  compagnieTrovate: string[];
  alberi: LetturaMandatoAlbero[];
  ocrText: string;
  errore?: string;
  /** Chunk pagina falliti definitivamente (503/429) dopo i retry. */
  avvisi?: string[];
};

type NodoEstrattoFase1 = {
  temp_id: string;
  parent_temp_id: string | null;
  compagnia: string;
  etichetta_originale: string;
  sezione_mandato: string;
  ordine_riga: number | null;
  n: number | null;
  r: number | null;
  ricorrente: boolean;
  base_calcolo: BaseCalcoloNodo;
  stato_valore: StatoValoreNodo;
  valore_testuale: string | null;
  condizioni: CondizioneMatchingNodo | null;
  pagina: number | null;
  citazione: string | null;
  confidenza: number | null;
};

type Fase1Payload = {
  modalita_rilevata: ModalitaMandato;
  compagnie_trovate: string[];
  nodi: NodoEstrattoFase1[];
};

const CONDIZIONI_SCHEMA = {
  type: "object",
  nullable: true,
  properties: {
    criterio: { type: "string", nullable: true },
    operatore: { type: "string", nullable: true },
    valore: { type: "string", nullable: true },
    testo: { type: "string", nullable: true },
  },
} as const;

const FASE1_SCHEMA = {
  type: "object",
  properties: {
    modalita_rilevata: { type: "string", enum: ["singola_compagnia", "multi_compagnia"] },
    compagnie_trovate: { type: "array", items: { type: "string" } },
    nodi: {
      type: "array",
      items: {
        type: "object",
        properties: {
          temp_id: { type: "string" },
          parent_temp_id: { type: "string", nullable: true },
          compagnia: { type: "string" },
          etichetta_originale: { type: "string" },
          sezione_mandato: { type: "string" },
          ordine_riga: { type: "integer", nullable: true },
          n: { type: "number", nullable: true },
          r: { type: "number", nullable: true },
          ricorrente: { type: "boolean" },
          base_calcolo: { type: "string", enum: ["imponibile", "lordo", "non_specificato"] },
          stato_valore: {
            type: "string",
            enum: ["percentuale", "fisso_euro", "formula", "riservato_direzione", "non_disponibile"],
          },
          valore_testuale: { type: "string", nullable: true },
          condizioni: CONDIZIONI_SCHEMA,
          pagina: { type: "integer", nullable: true },
          citazione: { type: "string", nullable: true },
          confidenza: { type: "number", nullable: true },
        },
        required: [
          "temp_id",
          "compagnia",
          "etichetta_originale",
          "sezione_mandato",
          "ricorrente",
          "base_calcolo",
          "stato_valore",
        ],
      },
    },
  },
  required: ["modalita_rilevata", "compagnie_trovate", "nodi"],
} as const;

/**
 * Schema Fase 2 senza enum enorme / nullable: Gemini può rifiutare (400) schemi con
 * enum lunghi o campi nullable opzionali; validiamo linea_id in parseFase2.
 */
const FASE2_SCHEMA = {
  type: "object",
  properties: {
    items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          temp_id: { type: "string" },
          label_check: { type: "string" },
          linea_id: { type: "string" },
          linea_ids: {
            type: "array",
            items: { type: "string" },
          },
          confidenza: { type: "number" },
        },
        required: ["temp_id", "label_check", "linea_id"],
      },
    },
  },
  required: ["items"],
} as const;

function labelCheckVoce(etichetta: string): string {
  return etichetta.replace(/\s+/g, " ").trim().slice(0, 30);
}

function displayNomeLinea(lineaId: string): string {
  return getLineaById(lineaId)?.nome ?? getLineaByNomeOrId(lineaId)?.nome ?? lineaId;
}

function trovaRamoFiglio(area: NodoMandatoGemini, lineaId: string): NodoMandatoGemini | undefined {
  const display = displayNomeLinea(lineaId);
  return (area.children ?? []).find((c) => {
    const cId = normalizzaLineaId(c.linea_standard || c.nome);
    return cId === lineaId || foldNome(c.nome) === foldNome(display);
  });
}

/**
 * Pipeline mandato a 2 fasi (multimodale PDF → classificazione tassonomia chiusa).
 * Compatibile col path singola compagnia storico.
 */
export async function leggiMandatoAlbero(
  bytes: Uint8Array,
  opzioni: LetturaMandatoOpzioni = {},
): Promise<LetturaMandatoAlbero> {
  const full = await estraiMandatoCompleto(bytes, opzioni);
  if (!full.alberi.length) {
    const text = full.ocrText;
    const regex = estraiAccordoRete(text);
    const fromFlat = alberoDaAliquotePiatte(
      opzioni.compagniaFocus || regex.compagnia || "Compagnia",
      regex.aliquote,
    );
    return {
      compagnia: fromFlat.compagnia,
      children: await ricalibraAlberoSuTassonomia(fromFlat.children),
      voci: fromFlat.voci,
      fonte: "regex",
      errore: full.errore || "Nessuna tabella provvigionale riconosciuta da Gemini.",
      modalita: "singola_compagnia",
      compagnieTrovate: [],
    };
  }

  const focus = (opzioni.compagniaFocus || "").trim();
  if (focus && full.modalita === "singola_compagnia") {
    const hit =
      full.alberi.find((a) => foldNome(a.compagnia) === foldNome(focus)) ||
      full.alberi.find(
        (a) => foldNome(a.compagnia).includes(foldNome(focus)) || foldNome(focus).includes(foldNome(a.compagnia)),
      ) ||
      full.alberi[0];
    return {
      ...hit,
      compagnia: focus || hit.compagnia,
      compagnieTrovate: full.compagnieTrovate,
      modalita: full.modalita,
      errore: full.errore,
    };
  }

  if (full.alberi.length === 1) {
    return {
      ...full.alberi[0],
      compagnieTrovate: full.compagnieTrovate,
      modalita: full.modalita,
      errore: full.errore,
    };
  }

  // Multi: restituisce il primo albero; il caller multi usa estraiMandatoCompleto.
  return {
    ...full.alberi[0],
    compagnieTrovate: full.compagnieTrovate,
    modalita: full.modalita,
    errore: full.errore || `Rilevate ${full.compagnieTrovate.length} compagnie: usa l'import multi-compagnia.`,
  };
}

/** Estrazione completa (tutti gli alberi compagnia) per UI multi. */
export async function estraiMandatoCompleto(
  bytes: Uint8Array,
  opzioni: LetturaMandatoOpzioni = {},
): Promise<EstrazioneMandatoCompleta> {
  const ocr = await testoPdfPagine(bytes.slice());
  const fase1 = await eseguiFase1Estrazione(bytes, opzioni);
  if (!fase1.ok) {
    return {
      modalita: opzioni.modalita === "multi_compagnia" ? "multi_compagnia" : "singola_compagnia",
      compagnieTrovate: [],
      alberi: [],
      ocrText: ocr.full,
      errore: fase1.errore,
    };
  }

  let nodi = fase1.data.nodi;
  if (opzioni.compagniaFocus?.trim() && (opzioni.modalita === "singola_compagnia" || opzioni.modalita === "auto")) {
    const focus = foldNome(opzioni.compagniaFocus);
    const filtrati = nodi.filter((n) => {
      const c = foldNome(n.compagnia);
      return c === focus || c.includes(focus) || focus.includes(c);
    });
    if (filtrati.length) nodi = filtrati;
  }

  nodi = applicaVerificaOcr(nodi, ocr.pages);

  // temp_id puliti e univoci (R_1…R_N) prima di Fase 2: evita confusione/duplicati da Gemini.
  nodi = nodi.map((n, i) => ({
    ...n,
    temp_id: `R_${i + 1}`,
    parent_temp_id: null,
  }));

  const classifica = await eseguiFase2Classificazione(nodi, opzioni.correzioniManual ?? []);
  const alberi = costruisciAlberiDaNodiClassificati(nodi, classifica, fase1.data);

  return {
    modalita: fase1.data.modalita_rilevata,
    compagnieTrovate: fase1.data.compagnie_trovate.length
      ? fase1.data.compagnie_trovate
      : [...new Set(nodi.map((n) => n.compagnia).filter(Boolean))],
    alberi,
    ocrText: ocr.full,
    avvisi: fase1.avvisi?.length ? fase1.avvisi : undefined,
  };
}

/**
 * Post-check OCR solo sulla pagina della voce.
 * Su PDF misti (pagine testo + scansione senza OCR) non penalizzare voci di pagine scan.
 */
function applicaVerificaOcr(nodi: NodoEstrattoFase1[], pagineOcr: string[]): NodoEstrattoFase1[] {
  if (!pagineOcr.length) return nodi;
  return nodi.map((n) => {
    const nums: number[] = [];
    if (n.n != null) nums.push(n.n);
    if (n.r != null && n.r !== n.n) nums.push(n.r);
    if (!nums.length) return n;
    const pageIdx = n.pagina != null && n.pagina > 0 ? n.pagina - 1 : -1;
    if (pageIdx < 0 || pageIdx >= pagineOcr.length) return n; // pagina sconosciuta: non penalizzare
    const pageText = (pagineOcr[pageIdx] || "").replace(/\s+/g, " ").trim();
    if (pageText.length < OCR_PAGINA_MIN_CHARS) return n; // scansione / senza OCR utile
    const manca = nums.some((v) => !numeroNelTesto(pageText, v));
    if (!manca) return n;
    return {
      ...n,
      confidenza: Math.min(n.confidenza ?? 1, 0.6),
    };
  });
}

function numeroNelTesto(testo: string, value: number): boolean {
  const variants = [
    String(value),
    value.toFixed(2),
    value.toFixed(2).replace(".", ","),
    String(value).replace(".", ","),
  ];
  return variants.some((v) => testo.includes(v));
}

const FASE1_CHUNK_RETRIES = 2;
const FASE1_RETRY_WAIT_MS = 1500;

async function eseguiFase1Estrazione(
  bytes: Uint8Array,
  opzioni: LetturaMandatoOpzioni,
): Promise<
  { ok: true; data: Fase1Payload; avvisi: string[] } | { ok: false; errore: string }
> {
  const chunks = await splitPdfChunks(bytes);
  const merged: Fase1Payload = {
    modalita_rilevata:
      opzioni.modalita === "multi_compagnia"
        ? "multi_compagnia"
        : opzioni.modalita === "singola_compagnia"
          ? "singola_compagnia"
          : "singola_compagnia",
    compagnie_trovate: [],
    nodi: [],
  };
  let lastError = "";
  const avvisi: string[] = [];

  for (const chunk of chunks) {
    const paginaLabel = chunk.pageOffset + 1;
    let part: { ok: true; data: Fase1Payload } | { ok: false; errore: string; retryable?: boolean } =
      await chiediFase1Gemini(chunk.bytes, opzioni, chunk.pageOffset);

    // Retry su 503/429: non perdere la pagina in silenzio.
    for (let attempt = 1; !part.ok && part.retryable && attempt <= FASE1_CHUNK_RETRIES; attempt += 1) {
      console.error(
        `[mandato Fase1] retry chunk pagina=${paginaLabel} attempt=${attempt}/${FASE1_CHUNK_RETRIES}: ${part.errore}`,
      );
      await sleepMs(FASE1_RETRY_WAIT_MS);
      part = await chiediFase1Gemini(chunk.bytes, opzioni, chunk.pageOffset);
    }

    if (!part.ok) {
      lastError = part.errore;
      const msg = `Pagina ${paginaLabel}: estrazione fallita (${part.errore}).`;
      avvisi.push(msg);
      console.error(`[mandato Fase1] chunk perso definitivamente pagina=${paginaLabel}: ${part.errore}`);
      continue;
    }
    if (part.data.modalita_rilevata === "multi_compagnia") {
      merged.modalita_rilevata = "multi_compagnia";
    }
    for (const c of part.data.compagnie_trovate) {
      if (!merged.compagnie_trovate.some((x) => foldNome(x) === foldNome(c))) {
        merged.compagnie_trovate.push(c);
      }
    }
    const prefix = chunks.length > 1 ? `p${chunk.pageOffset}_` : "";
    for (const n of part.data.nodi) {
      // Chunk da 1 pagina: se Gemini omette pagina o usa 1-based relativo al blocco, normalizza all'assoluto.
      let paginaAbs: number | null = null;
      if (n.pagina != null && n.pagina > 0) {
        // Relativo al blocco (1..chunkSize) oppure già assoluto: se ≤ chunkSize tratta come relativo.
        paginaAbs =
          n.pagina <= PAGES_PER_CHUNK ? chunk.pageOffset + n.pagina : n.pagina;
      } else {
        paginaAbs = chunk.pageOffset + 1;
      }
      merged.nodi.push({
        ...n,
        temp_id: `${prefix}${n.temp_id}`,
        parent_temp_id: n.parent_temp_id ? `${prefix}${n.parent_temp_id}` : null,
        pagina: paginaAbs,
      });
    }
  }

  if (!merged.nodi.length) {
    return { ok: false, errore: lastError || "Gemini Fase 1 non ha estratto nodi provvigionali." };
  }
  return { ok: true, data: merged, avvisi };
}

async function splitPdfChunks(
  bytes: Uint8Array,
): Promise<Array<{ bytes: Uint8Array; pageOffset: number }>> {
  try {
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
    const total = doc.getPageCount();
    if (total <= PAGES_PER_CHUNK) {
      return [{ bytes, pageOffset: 0 }];
    }
    const out: Array<{ bytes: Uint8Array; pageOffset: number }> = [];
    for (let start = 0; start < total; start += PAGES_PER_CHUNK) {
      const end = Math.min(start + PAGES_PER_CHUNK, total);
      const part = await PDFDocument.create();
      const pages = await part.copyPages(
        doc,
        Array.from({ length: end - start }, (_, i) => start + i),
      );
      for (const p of pages) part.addPage(p);
      const saved = await part.save();
      out.push({ bytes: new Uint8Array(saved), pageOffset: start });
    }
    return out;
  } catch {
    return [{ bytes, pageOffset: 0 }];
  }
}

async function chiediFase1Gemini(
  bytes: Uint8Array,
  opzioni: LetturaMandatoOpzioni,
  pageOffset: number,
): Promise<{ ok: true; data: Fase1Payload } | { ok: false; errore: string; retryable?: boolean }> {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  if (!apiKey) return { ok: false, errore: "Chiave Gemini assente." };

  const prompt = promptFase1(opzioni, pageOffset);
  const pdfBase64 = Buffer.from(bytes).toString("base64");
  const models = geminiModels(process.env.GEMINI_MODEL || undefined);
  let lastStatus = 0;
  let sawRetryable = false;

  for (const model of models) {
    console.info(`[mandato Fase1] model=${model} pageOffset=${pageOffset}`);
    const seen = await requestGeminiJson(apiKey, model, prompt, pdfBase64, FASE1_SCHEMA, 45_000);
    if (seen.stop && seen.status !== 429 && seen.status !== 503) {
      return {
        ok: false,
        errore:
          seen.status === 403
            ? "Questa chiave blocca l'API Gemini."
            : "Gemini non ha accettato la chiave API.",
      };
    }
    if (seen.json) {
      const parsed = parseFase1(seen.json);
      if (parsed) return { ok: true, data: parsed };
      if (seen.finishReason === "MAX_TOKENS") {
        console.error(
          `[mandato Fase1] JSON incompleto (MAX_TOKENS) model=${model} pageOffset=${pageOffset}`,
        );
      }
    }
    lastStatus = seen.status || lastStatus;
    if (seen.status === 503 || seen.status === 429) {
      sawRetryable = true;
      continue; // prova modello fallback, poi retry esterno
    }
    if (seen.status !== 404) break;
  }
  const retryable = sawRetryable || lastStatus === 503 || lastStatus === 429;
  return {
    ok: false,
    retryable,
    errore:
      lastStatus === 503
        ? "Gemini sovraccarico (503)"
        : lastStatus === 429
          ? "Quota Gemini (429)"
          : lastStatus
            ? `Gemini Fase 1 senza nodi (${lastStatus})`
            : "Gemini Fase 1 senza risposta.",
  };
}

function promptFase1(opzioni: LetturaMandatoOpzioni, pageOffset: number): string {
  const focus = opzioni.compagniaFocus?.trim();
  const mode =
    opzioni.modalita === "multi_compagnia"
      ? "MULTI-COMPAGNIA: estrai TUTTE le compagnie presenti nelle tabelle (es. Allegato collaborazione / matrice RCA)."
      : focus
        ? `SINGOLA COMPAGNIA (scheda destinazione «${focus}»). Estrai TUTTE le voci/aliquote della tabella nel PDF (rami, prodotti, %). Non filtrare via le righe solo perché il logo/intestazione del PDF indica un'altra compagnia (es. RSA vs scheda Groupama): leggi comunque le %. In ogni nodo metti compagnia=nome letto dal PDF (logo/testata); la scheda destinazione è gestita a parte.`
        : "Rileva se il documento è a compagnia singola o multi-compagnia e popola compagnie_trovate.";

  return [
    "Sei un assistente per intermediari assicurativi italiani.",
    "FASE 1 — ESTRAZIONE FEDELE da PDF mandato/schema provvigioni.",
    "Il PDF è allegato in multimodalità: leggilo direttamente (anche scansioni, testo poco nitido, pagine ruotate di 90°).",
    "TABELLE RUOTATE DI 90°: ruota mentalmente la pagina e leggi riga per riga con estrema precisione le etichette di sinistra. NON fondere righe adiacenti (es. «CARRELLI», «MACCHINE AGRICOLE», «NATANTI» sono 3 nodi distinti). Controlla parole italiane come «D'EPOCA» (apostrofo).",
    "Pagine legali IVASS (Allegati 3/4, privacy) senza tabella di %: puoi saltarle. MA: il file può chiamarsi «allegati-3-4» e avere testo legale nelle prime pagine e la TABELLA PROVVIGIONI solo nelle ultime — NON ignorare pagine che contengono tabelle/matrici di aliquote solo perché il nome file o le pagine iniziali sono IVASS.",
    mode,
    "MATRICE 2D (CRITICO): se trovi una tabella a matrice con rischi/veicoli sulle RIGHE (es. Autovetture, Autobus, Autocarri, Ciclomotori, Motocicli, Macchine agricole, Carrelli, Natanti, Cicli, D'epoca, …) e più COMPAGNIE sulle COLONNE (es. UnipolSai, Assicoop, Genial+, Generali, Allianz, Zurich, Groupama, …), DEVI estrarre OGNI CELLA = ogni incrocio riga×colonna. Un nodo per cella: compagnia=<intestazione colonna>, etichetta_originale=<etichetta riga>. NON fermarti alla prima riga (es. solo AUTOVETTURE). NON fondere le colonne in un solo nodo.",
    "Nella matrice, se una cella riporta «come sopra» / idem / freccia verso l'alto, copia il valore della cella superiore nella STESSA colonna.",
    "Per celle di matrice usa citazione SINTETICA compatta, es. «Pag. 8 - Riga AUTOBUS / Col. ZURICH: 8,00%» (non ripetere paragrafi lunghi).",
    "Formato tipico anche «Tabella delle Provvigioni» verticale: intestazioni ramo/tabella (es. «05 INCENDIO», «04 INFORTUNI», «ALLEGATO 1 (R.C. AUTO)») e sotto-righe prodotto/rischio con %.",
    pageOffset > 0
      ? `Questo blocco è la pagina globale ${pageOffset + 1} del documento originale: metti pagina=${pageOffset + 1} su ogni nodo estratto da questo blocco.`
      : "Se il blocco è una sola pagina, metti pagina=1 (o il numero reale se noto).",
    "Restituisci SOLO JSON piatto (lista nodi). NIENTE alberi ricorsivi. NIENTE compattazione/unione di sottorighe.",
    "ordine_riga: intero 1-based nell'ordine esatto di apparizione nel PDF (1,2,3…).",
    "sezione_mandato: SEMPRE il titolo della sezione/tabella/allegato copiato dal PDF (es. «ALLEGATO 1 (R.C. AUTO)», «05 INCENDIO», «04 INFORTUNI», «09 TRASPORTI», «07 Polizze MULTIRISCHI»).",
    "VIETATO usare come sezione_mandato il nome della prima riga dati (es. «AUTOVETTURE», «AUTOBUS», «CICLOMOTORI»): quelli sono etichetta_originale delle voci, non il titolo sezione.",
    "INTESTAZIONI DI SEZIONE (solo titolo ramo/tabella, colonna provvigioni vuota, senza aliquota propria): NON crearne un nodo. Servono SOLO a valorizzare sezione_mandato sulle righe prodotto figlie.",
    "Esempi da NON emettere come nodi: «05 INCENDIO», «04 INFORTUNI», «03 MALATTIA», «07 Polizze MULTIRISCHI», «18 RISCHI TECNOLOGICI», «01 R.C. AUTO - R.C. NATANTI», «ALLEGATO 1 (R.C. AUTO)» se non hanno %/ND/RISERVATO nella colonna.",
    "etichetta_originale = testo INTEGRALE della riga prodotto/rischio COPIATO dal PDF (mai inventato, non spezzare/fondere blocchi).",
    "NON scartare righe prodotto senza % numerica se hanno un valore reale in colonna: RISERVATO DIREZIONE → stato_valore=riservato_direzione; ND/N.D./«-» espliciti → non_disponibile; formule → formula + valore_testuale.",
    "Esempi da TENERE: «10 R.C.D. - R.C.O.» con 23%; «09 TRASPORTI» con RISERVATO DIREZIONE; ogni riga veicolo RCA con la sua %.",
    "n = % nuova/acquisizione; r = % rinnovo/incasso. null se assente o non numerico.",
    "Se l'intestazione indica «Provvigione Ricorrente» (valida sia per N che R): ricorrente=true e valorizza n e r con lo stesso numero.",
    "base_calcolo: deduci da intestazione tabella ('imponibile'|'lordo'|'non_specificato').",
    "stato_valore: 'percentuale' | 'fisso_euro' | 'formula' | 'riservato_direzione' | 'non_disponibile'. Usa non_disponibile SOLO se sul PDF c'è scritto esplicitamente ND / N.D. / «-» sulla voce prodotto.",
    "valore_testuale: stringa esatta per RISERVATO DIREZIONE, ND, N.D., «-», formule (es. «70% delle provvigioni di polizza»).",
    "pagina + citazione + confidenza 0..1.",
    "temp_id: stringa univoca stabile per ogni nodo (es. v1, v2…). Non riusare lo stesso temp_id.",
    "Non inventare aliquote assenti. Non classificare in linee prodotto (lo farà Fase 2).",
  ]
    .filter(Boolean)
    .join("\n");
}

function parseFase1(raw: unknown): Fase1Payload | null {
  if (!raw || typeof raw !== "object") return null;
  const data = raw as Record<string, unknown>;
  const modalita =
    data.modalita_rilevata === "multi_compagnia" ? "multi_compagnia" : "singola_compagnia";
  const compagnie = Array.isArray(data.compagnie_trovate)
    ? data.compagnie_trovate.map((c) => String(c).trim()).filter(Boolean)
    : [];
  const nodiRaw = Array.isArray(data.nodi) ? data.nodi : [];
  const nodi: NodoEstrattoFase1[] = [];
  let ordineAuto = 0;
  for (const item of nodiRaw) {
    const row = item as Record<string, unknown>;
    const etichetta = String(row.etichetta_originale ?? "").replace(/\s+/g, " ").trim();
    const tempId = String(row.temp_id ?? "").trim();
    if (!etichetta || !tempId) continue;
    const parentRaw = row.parent_temp_id;
    const sezione = String(row.sezione_mandato ?? "").replace(/\s+/g, " ").trim() || etichetta;
    const ordineRaw = row.ordine_riga == null || row.ordine_riga === "" ? null : Number(row.ordine_riga);
    ordineAuto += 1;
    const valoreTestuale = testoONull(row.valore_testuale);
    nodi.push({
      temp_id: tempId,
      parent_temp_id: parentRaw == null || parentRaw === "" ? null : String(parentRaw),
      compagnia: String(row.compagnia ?? "").trim() || compagnie[0] || "Compagnia",
      etichetta_originale: etichetta,
      sezione_mandato: sezione,
      ordine_riga: Number.isFinite(ordineRaw as number) && (ordineRaw as number) > 0 ? (ordineRaw as number) : ordineAuto,
      n: normalizzaPerc(row.n),
      r: normalizzaPerc(row.r),
      ricorrente: Boolean(row.ricorrente),
      base_calcolo: normalizzaBase(row.base_calcolo),
      stato_valore: normalizzaStato(row.stato_valore, valoreTestuale, row.n, row.r),
      valore_testuale: valoreTestuale,
      condizioni: normalizzaCondizioni(row.condizioni),
      pagina: row.pagina == null || row.pagina === "" ? null : Number(row.pagina) || null,
      citazione: testoONull(row.citazione),
      confidenza: row.confidenza == null || row.confidenza === "" ? null : Number(row.confidenza),
    });
  }
  if (!nodi.length) return null;
  // Propaga sezione dai genitori e riempie buchi.
  const byId = new Map(nodi.map((n) => [n.temp_id, n]));
  for (const n of nodi) {
    if (n.sezione_mandato && n.sezione_mandato !== n.etichetta_originale) continue;
    let cur: NodoEstrattoFase1 | undefined = n;
    let guard = 0;
    while (cur?.parent_temp_id && guard++ < 8) {
      const parent = byId.get(cur.parent_temp_id);
      if (!parent) break;
      if (parent.sezione_mandato) {
        n.sezione_mandato = parent.sezione_mandato;
        break;
      }
      if (parent.etichetta_originale && parent.etichetta_originale !== n.etichetta_originale) {
        n.sezione_mandato = parent.etichetta_originale;
        break;
      }
      cur = parent;
    }
  }
  // Filtra intestazioni di sezione senza aliquota: restano solo per propagare sezione_mandato.
  const filtrati = filtraIntestazioniSezione(nodi);
  if (!filtrati.length) return null;
  return { modalita_rilevata: modalita, compagnie_trovate: compagnie, nodi: filtrati };
}

/** ND / N.D. / trattino espliciti nella colonna provvigioni del PDF. */
function eNdEsplicito(testo: string | null | undefined): boolean {
  const t = String(testo ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleLowerCase("it-IT");
  if (!t) return false;
  return /^(n\.?\s*d\.?|nd|n\/d|-{1,3}|—|–)$/i.test(t) || /\bn\.?\s*d\.?\b/.test(t);
}

/** La riga ha un valore di provvigione reale (%, riservato, formula, ND esplicito). */
function haValoreProvvigioneReale(n: NodoEstrattoFase1): boolean {
  if (n.n != null || n.r != null) return true;
  if (n.stato_valore === "riservato_direzione" || n.stato_valore === "formula" || n.stato_valore === "fisso_euro") {
    return true;
  }
  if (eNdEsplicito(n.valore_testuale)) return true;
  const t = String(n.valore_testuale ?? "").trim();
  if (t && /riservat/i.test(t)) return true;
  return false;
}

/**
 * Intestazione di sezione (solo titolo ramo) senza colonna provvigioni:
 * non deve diventare una riga tabella; serve solo a valorizzare sezione_mandato.
 */
function eIntestazioneSezioneSenzaAliquota(n: NodoEstrattoFase1): boolean {
  if (haValoreProvvigioneReale(n)) return false;
  const etichetta = n.etichetta_originale.replace(/\s+/g, " ").trim();
  const sezione = (n.sezione_mandato || "").replace(/\s+/g, " ").trim();
  const etFold = foldNome(etichetta);
  const sezFold = foldNome(sezione);
  if (etFold && sezFold && etFold === sezFold) return true;
  // Titoli ramo tipici RSA: "05 INCENDIO", "07 Polizze MULTIRISCHI", "01 R.C. AUTO - R.C. NATANTI"
  if (/^\d{1,2}\s+\S/.test(etichetta) && !/\//.test(etichetta)) return true;
  if (/^(polizze\s+)?multirisch/i.test(etichetta) && !/\//.test(etichetta)) return true;
  return false;
}

/** Propaga sezione dalle intestazioni e scarta le intestazioni senza aliquota. */
function filtraIntestazioniSezione(nodi: NodoEstrattoFase1[]): NodoEstrattoFase1[] {
  const ordinati = [...nodi].sort(
    (a, b) => (a.ordine_riga ?? 0) - (b.ordine_riga ?? 0) || a.etichetta_originale.localeCompare(b.etichetta_originale, "it"),
  );
  let lastSezione = "";
  const out: NodoEstrattoFase1[] = [];
  for (const n of ordinati) {
    if (eIntestazioneSezioneSenzaAliquota(n)) {
      lastSezione = n.etichetta_originale.replace(/\s+/g, " ").trim() || lastSezione;
      continue;
    }
    const sezione =
      n.sezione_mandato && foldNome(n.sezione_mandato) !== foldNome(n.etichetta_originale)
        ? n.sezione_mandato
        : lastSezione || n.sezione_mandato || n.etichetta_originale;
    if (sezione) lastSezione = sezione;
    // ND inventato su voce senza testo esplicito → trattalo come percentuale assente solo se ha già %; altrimenti lascia.
    let stato = n.stato_valore;
    if (stato === "non_disponibile" && !eNdEsplicito(n.valore_testuale) && n.n == null && n.r == null) {
      // Voce prodotto con ND non esplicito: se non è intestazione (già esclusa), resta non_disponibile solo con marker.
      // Qui non forziamo ND: senza marker esplicito e senza %, resta da verificare come formula/assente.
      stato = "percentuale";
    }
    out.push({ ...n, sezione_mandato: sezione, stato_valore: stato });
  }
  // Rinumerazione ordine_riga stabile dopo il filtro.
  return out.map((n, i) => ({ ...n, ordine_riga: i + 1 }));
}

function sleepMs(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

async function eseguiFase2Classificazione(
  nodi: NodoEstrattoFase1[],
  correzioni: Array<{ etichetta: string; linea_id: string }>,
): Promise<Map<string, { linee: LineaId[]; confidenza: number | null }>> {
  const out = new Map<string, { linee: LineaId[]; confidenza: number | null }>();
  if (!nodi.length) return out;

  // Tutte le righe vanno a Gemini (niente euristica locale fragile).
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  if (!apiKey) {
    console.error("[mandato Fase2] chiave Gemini assente → tutte non_classificato");
    for (const n of nodi) out.set(n.temp_id, { linee: ["non_classificato"], confidenza: 0.2 });
    return out;
  }

  const batches: NodoEstrattoFase1[][] = [];
  for (let i = 0; i < nodi.length; i += FASE2_BATCH_SIZE) {
    batches.push(nodi.slice(i, i + FASE2_BATCH_SIZE));
  }
  const models = geminiModels(process.env.GEMINI_MODEL || undefined);
  console.info(
    `[mandato Fase2] voci=${nodi.length} batch=${batches.length}×≤${FASE2_BATCH_SIZE} sequenziale modelli=${models.join(" → ")}`,
  );

  for (const model of models) {
    let matched = 0;
    let stopAll = false;
    // Sequenziale: un batch alla volta evita picchi 429/503 su Gemini.
    for (let idx = 0; idx < batches.length; idx += 1) {
      const part = await classificaBatchFase2(apiKey, model, batches[idx], correzioni, idx);
      if (part.stop) stopAll = true;
      for (const [tempId, hit] of part.map) {
        out.set(tempId, hit);
        matched += 1;
      }
      if (stopAll) break;
    }
    console.info(`[mandato Fase2] model=${model} matched=${matched}/${nodi.length}`);
    if (matched > 0) break;
    if (stopAll) break;
    console.error(`[mandato Fase2] nessun match con model=${model}, provo il successivo`);
  }

  let fallback = 0;
  for (const n of nodi) {
    if (!out.has(n.temp_id)) {
      out.set(n.temp_id, { linee: ["non_classificato"], confidenza: n.confidenza ?? 0.3 });
      fallback += 1;
    }
  }
  if (fallback) {
    console.error(`[mandato Fase2] ${fallback}/${nodi.length} voci senza classificazione → non_classificato`);
  }
  return out;
}

async function classificaBatchFase2(
  apiKey: string,
  model: string,
  batch: NodoEstrattoFase1[],
  correzioni: Array<{ etichetta: string; linea_id: string }>,
  batchIndex: number,
): Promise<{
  map: Map<string, { linee: LineaId[]; confidenza: number | null }>;
  stop: boolean;
}> {
  const map = new Map<string, { linee: LineaId[]; confidenza: number | null }>();
  if (!batch.length) return { map, stop: false };

  const byId = new Map(batch.map((n) => [n.temp_id, n]));
  const byLabel = new Map(batch.map((n) => [foldNome(labelCheckVoce(n.etichetta_originale)), n.temp_id]));
  const prompt = promptFase2(batch, correzioni);

  let seen: { json: unknown | null; status: number; stop: boolean; errorDetail?: string } | null = null;
  for (let attempt = 0; attempt <= FASE2_BATCH_RETRIES; attempt += 1) {
    seen = await requestGeminiJson(apiKey, model, prompt, null, FASE2_SCHEMA, 35_000);
    const retryable =
      seen.status === 429 ||
      seen.status === 503 ||
      (!seen.json && seen.status === 200); // JSON non valido / vuoto
    if (seen.json || seen.stop || !retryable || attempt === FASE2_BATCH_RETRIES) break;
    console.error(
      `[mandato Fase2] retry batch=${batchIndex} attempt=${attempt + 1}/${FASE2_BATCH_RETRIES} status=${seen.status}`,
    );
    await sleepMs(FASE2_RETRY_WAIT_MS);
  }

  if (!seen) return { map, stop: false };

  if (seen.stop) {
    console.error(
      `[mandato Fase2] batch fallito batch=${batchIndex} model=${model} status=${seen.status} stop=true ${seen.errorDetail || ""}`.trim(),
    );
    return { map, stop: true };
  }
  if (!seen.json) {
    console.error(
      `[mandato Fase2] batch fallito batch=${batchIndex} model=${model} status=${seen.status} errore=JSON non valido o vuoto ${seen.errorDetail || ""}`.trim(),
    );
    return { map, stop: false };
  }

  const items = parseFase2(seen.json);
  let matched = 0;
  for (const item of items) {
    let tempId = item.temp_id;
    const expected = byId.get(tempId);
    const labelFold = foldNome(item.label_check || "");
    // Anti-slittamento: se temp_id assente/errato ma label_check combacia, recupera l'id.
    if (!expected && labelFold && byLabel.has(labelFold)) {
      tempId = byLabel.get(labelFold)!;
    }
    const nodo = byId.get(tempId);
    if (!nodo) {
      console.error(
        `[mandato Fase2] batch=${batchIndex} temp_id sconosciuto=${item.temp_id} label=${item.label_check || ""}`,
      );
      continue;
    }
    // temp_id valido nel batch: usa sempre quella voce. label_check serve solo come warning.
    if (item.label_check) {
      const want = foldNome(labelCheckVoce(nodo.etichetta_originale));
      const got = foldNome(item.label_check);
      if (want && got && want !== got && !want.startsWith(got) && !got.startsWith(want)) {
        const alt = byLabel.get(got);
        if (alt && alt !== tempId && !expected) {
          // Solo se temp_id non era nel batch: riallinea per label.
          console.warn(
            `[mandato Fase2] batch=${batchIndex} slittamento corretto: ${tempId}→${alt} (label=${item.label_check})`,
          );
          tempId = alt;
        } else {
          console.warn(
            `[mandato Fase2] batch=${batchIndex} label_check soft-mismatch temp_id=${tempId} want="${nodo.etichetta_originale}" got="${item.label_check}" → tengo classificazione su temp_id`,
          );
        }
      }
    }
    map.set(tempId, { linee: item.linee, confidenza: item.confidenza });
    matched += 1;
  }
  console.info(`[mandato Fase2] batch=${batchIndex} model=${model} items=${items.length} matched=${matched}`);
  return { map, stop: false };
}

function promptFase2(
  nodi: NodoEstrattoFase1[],
  correzioni: Array<{ etichetta: string; linea_id: string }>,
): string {
  const elenco = nodi
    .map((n) => {
      const check = labelCheckVoce(n.etichetta_originale);
      return `temp_id=${n.temp_id} | label_check="${check}" | sezione_mandato="${n.sezione_mandato || ""}" | prodotto="${n.etichetta_originale}" | compagnia="${n.compagnia}" | n=${n.n} r=${n.r}`;
    })
    .join("\n");
  const esempi = correzioni.length
    ? correzioni
        .slice(0, 40)
        .map((c) => `- "${c.etichetta}" → ${c.linea_id}`)
        .join("\n")
    : "(nessuna)";

  return [
    "FASE 2 — CLASSIFICAZIONE nella tassonomia chiusa BrokerAI.",
    "Assegna a ogni temp_id un linea_id (id stabile, snake_case) SOLO dall'elenco tassonomia sotto.",
    "OBBLIGATORIO: riporta il temp_id ESATTO e label_check ESATTO ricevuti (prime 30 lettere del prodotto). Matching per id, NON per posizione/ordine. Non inventare temp_id.",
    "OBBLIGATORIO: considera SEMPRE insieme sezione_mandato + prodotto (mai il solo testo prodotto).",
    "Regole di disambiguazione (prioritarie):",
    "- sezione/prodotto «09 TRASPORTI» o sezione trasporti → trasporti_merci (NON credito, NON altro)",
    "- sezione «18 RISCHI TECNOLOGICI» + prodotti come «Elettronica», «C.A.R.», «E.A.R.», «Sun Power Plan», guasti macchinari → rischi_tecnologici (NON trasporti_merci, NON rc_professionale, NON credito)",
    "- «Polizze Abandonment» / «Annullamento manifestazioni» → viaggi oppure sport_tempo_libero (NON multirischio_aziende / property)",
    "Altri esempi:",
    '- sezione «05 INCENDIO» + prodotto «Rischi industriali, depositi e vari» → multirischio_aziende',
    '- sezione «05 INCENDIO» + prodotto «Piccole industrie» → multirischio_aziende',
    '- sezione «05 INCENDIO» + prodotto «Rischi civili, agricoli, commerciali e vari» → multirischio_aziende (NON trasporti_merci: «commerciali» ≠ merci/cargo)',
    '- prodotto «08 PLAN FABBRICATI CIVILI» → casa_abitazione',
    '- sezione «04 INFORTUNI» → infortuni',
    '- sezione RCA/ALLEGATO 1 + «AUTOVETTURE» → auto_rca; «CICLOMOTORI E MOTOCICLI» → moto_ciclomotori; «NATANTI» → nautica; «AUTOCARRI»/«AUTOBUS» → altri_veicoli',
    "NON rispondere non_classificato se il prodotto è chiaro. Se davvero incerto, linea_id=non_classificato.",
    "Se una voce raggruppa categorie diverse con la STESSA aliquota, popola linea_ids.",
    "Tassonomia (id, nome, descrizione, sinonimi, esclusioni):",
    tassonomiaPerPromptClassificazione(),
    "Correzioni manuali precedenti da seguire come esempi:",
    esempi,
    "Voci da classificare (temp_id + label_check + sezione_mandato + prodotto):",
    elenco,
    "Rispondi SOLO JSON { items: [{ temp_id, label_check, linea_id, linea_ids?, confidenza? }] }.",
  ].join("\n");
}

function parseFase2(
  raw: unknown,
): Array<{ temp_id: string; label_check: string; linee: LineaId[]; confidenza: number | null }> {
  if (!raw || typeof raw !== "object") return [];
  const items = Array.isArray((raw as { items?: unknown }).items)
    ? ((raw as { items: unknown[] }).items as Array<Record<string, unknown>>)
    : [];
  const out: Array<{ temp_id: string; label_check: string; linee: LineaId[]; confidenza: number | null }> = [];
  for (const item of items) {
    const tempId = String(item.temp_id ?? "").trim();
    if (!tempId) continue;
    const multi = Array.isArray(item.linea_ids) ? item.linea_ids : [];
    const primary = item.linea_id ?? item.linea_standard ?? "";
    const candidates = (multi.length ? multi : [primary]).map((id) => {
      const rawId = String(id ?? "").trim();
      return normalizzaLineaId(rawId) || rawId;
    });
    const linee = candidates.filter((id): id is LineaId =>
      (LINEA_IDS_ENUM as readonly string[]).includes(id),
    ) as LineaId[];
    if (!linee.length && primary) {
      console.error(`[mandato Fase2] linea_id non riconosciuto temp_id=${tempId} raw=${String(primary)}`);
    }
    out.push({
      temp_id: tempId,
      label_check: String(item.label_check ?? "").trim(),
      linee: linee.length ? linee : ["non_classificato"],
      confidenza: item.confidenza == null || item.confidenza === "" ? null : Number(item.confidenza),
    });
  }
  return out;
}

function costruisciAlberiDaNodiClassificati(
  nodi: NodoEstrattoFase1[],
  classifica: Map<string, { linee: LineaId[]; confidenza: number | null }>,
  fase1: Fase1Payload,
): LetturaMandatoAlbero[] {
  const byCompagnia = new Map<string, NodoEstrattoFase1[]>();
  for (const n of nodi) {
    const key = n.compagnia.trim() || "Compagnia";
    const list = byCompagnia.get(key) ?? [];
    list.push(n);
    byCompagnia.set(key, list);
  }

  const alberi: LetturaMandatoAlbero[] = [];
  for (const [compagnia, lista] of byCompagnia) {
    const ordinati = [...lista].sort(
      (a, b) => (a.ordine_riga ?? 0) - (b.ordine_riga ?? 0) || a.etichetta_originale.localeCompare(b.etichetta_originale, "it"),
    );
    const voci: VoceMandatoPiatta[] = [];
    const fogliePiatte: NodoMandatoGemini[] = [];

    for (const n of ordinati) {
      const hit = classifica.get(n.temp_id) || { linee: ["non_classificato" as LineaId], confidenza: n.confidenza };
      const lineaId = (hit.linee[0] || "non_classificato") as LineaId;
      const conf = hit.confidenza ?? n.confidenza;
      const daVerificare = lineaId === "non_classificato" || conf == null || conf < CONFIDENZA_SOGLIA;
      const nVal = n.ricorrente && n.n != null ? n.n : n.n;
      const rVal = n.ricorrente && n.n != null ? n.n : n.r ?? (n.ricorrente ? n.n : null);
      const sezione = (n.sezione_mandato || n.etichetta_originale).trim();
      const ordine = n.ordine_riga && n.ordine_riga > 0 ? n.ordine_riga : voci.length + 1;

      voci.push({
        ordine_riga: ordine,
        sezione_mandato: sezione,
        etichetta_originale: n.etichetta_originale,
        compagnia,
        perc_nuova: nVal,
        perc_rinnovo: rVal,
        ricorrente: n.ricorrente || (nVal != null && rVal != null && nVal === rVal),
        base_calcolo: n.base_calcolo,
        stato_valore: n.stato_valore,
        valore_testuale: n.valore_testuale,
        linea_standard: lineaId,
        pagina: n.pagina,
        citazione: n.citazione,
        confidenza: conf,
        da_verificare: daVerificare,
      });

      fogliePiatte.push({
        nome: n.etichetta_originale,
        tipo: "prodotto",
        macro_area_standard: getLineaById(lineaId)?.macro ?? null,
        linea_standard: lineaId,
        perc_nuova: nVal,
        perc_rinnovo: rVal,
        etichetta_originale: n.etichetta_originale,
        base_calcolo: n.base_calcolo,
        stato_valore: n.stato_valore,
        valore_testuale: n.valore_testuale,
        ricorrente: n.ricorrente,
        condizioni: n.condizioni,
        citazione: n.citazione,
        pagina: n.pagina,
        confidenza: conf,
        da_verificare: daVerificare,
        linea_originale_ai: lineaId,
        sezione_mandato: sezione,
        ordine_riga: ordine,
        children: [],
      });
    }

    alberi.push({
      compagnia,
      children: fogliePiatte,
      voci,
      fonte: "gemini",
      modalita: fase1.modalita_rilevata,
      compagnieTrovate: fase1.compagnie_trovate,
    });
  }
  return alberi;
}

async function requestGeminiJson(
  apiKey: string,
  model: string,
  prompt: string,
  pdfBase64: string | null,
  schema: unknown,
  timeoutMs: number,
): Promise<{
  json: unknown | null;
  status: number;
  stop: boolean;
  errorDetail?: string;
  finishReason?: string;
}> {
  // Schema prima; senza schema solo se 400 (schema rifiutato). Mai 2×90s su 503.
  for (const withSchema of schema ? [true, false] : [false]) {
    const generationConfig: Record<string, unknown> = {
      temperature: 0,
      responseMimeType: "application/json",
      // Matrici multi-compagnia (100+ celle) non devono troncare a ~8k.
      maxOutputTokens: 32768,
    };
    if (withSchema && schema) generationConfig.responseSchema = schema;
    const parts: Array<Record<string, unknown>> = [{ text: prompt }];
    if (pdfBase64) {
      parts.push({ inlineData: { data: pdfBase64, mimeType: "application/pdf" } });
    }
    let response: Response;
    try {
      response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": apiKey,
          },
          signal: AbortSignal.timeout(timeoutMs),
          body: JSON.stringify({
            contents: [{ role: "user", parts }],
            generationConfig,
          }),
        },
      );
    } catch (err) {
      const aborted =
        err instanceof Error &&
        (err.name === "TimeoutError" || err.name === "AbortError" || /aborted|timeout/i.test(err.message));
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`Gemini mandato ${model} ${aborted ? "timeout" : "rete"}: ${msg}`);
      // Timeout/rete: stop subito, non concatenare altri tentativi lunghi.
      return { json: null, status: 503, stop: aborted, errorDetail: msg };
    }

    if (response.ok) {
      const payload = (await response.json()) as {
        candidates?: Array<{
          finishReason?: string;
          content?: { parts?: Array<{ text?: string }> };
        }>;
      };
      const candidate = payload.candidates?.[0];
      const finishReason = String(candidate?.finishReason ?? "").trim() || undefined;
      if (finishReason === "MAX_TOKENS") {
        console.error(
          `[mandato Gemini] finishReason=MAX_TOKENS model=${model} — output probabilmente troncato; alza maxOutputTokens o riduci citazioni.`,
        );
      }
      const raw = candidate?.content?.parts?.map((p) => p.text ?? "").join("\n") ?? "";
      const parsed = parseJsonLoose(raw);
      if (parsed) return { json: parsed, status: 200, stop: false, finishReason };
      if (withSchema) continue;
      return {
        json: null,
        status: 200,
        stop: false,
        finishReason,
        errorDetail: `JSON non valido${finishReason ? ` (${finishReason})` : ""} (raw=${raw.slice(0, 200)})`,
      };
    }

    const detail = await response.text();
    console.error(`Gemini mandato ${model} ${response.status}: ${detail.slice(0, 300)}`);
    // Alcuni modelli rifiutano 32768: riprova con 16384.
    if (
      response.status === 400 &&
      generationConfig.maxOutputTokens === 32768 &&
      /maxOutputTokens|max_output_tokens|invalid/i.test(detail)
    ) {
      generationConfig.maxOutputTokens = 16384;
      try {
        const retry = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-goog-api-key": apiKey,
            },
            signal: AbortSignal.timeout(timeoutMs),
            body: JSON.stringify({
              contents: [{ role: "user", parts }],
              generationConfig,
            }),
          },
        );
        if (retry.ok) {
          const payload = (await retry.json()) as {
            candidates?: Array<{
              finishReason?: string;
              content?: { parts?: Array<{ text?: string }> };
            }>;
          };
          const candidate = payload.candidates?.[0];
          const finishReason = String(candidate?.finishReason ?? "").trim() || undefined;
          if (finishReason === "MAX_TOKENS") {
            console.error(
              `[mandato Gemini] finishReason=MAX_TOKENS model=${model} (maxOutputTokens=16384)`,
            );
          }
          const raw = candidate?.content?.parts?.map((p) => p.text ?? "").join("\n") ?? "";
          const parsed = parseJsonLoose(raw);
          if (parsed) return { json: parsed, status: 200, stop: false, finishReason };
        } else {
          console.error(`Gemini mandato ${model} retry-16k ${retry.status}`);
        }
      } catch (err) {
        console.error(`Gemini mandato ${model} retry-16k rete:`, err instanceof Error ? err.message : err);
      }
    }
    if (response.status === 400 && withSchema) continue;
    const missing = response.status === 404 || /not found|not supported|no longer available/i.test(detail);
    const disabled =
      response.status === 403 && /SERVICE_DISABLED|has not been used|are blocked|PERMISSION_DENIED/i.test(detail);
    // 429: non stop definitivo — il caller Fase2 può ritentare il batch dopo ~1s.
    if (response.status === 429) {
      return { json: null, status: 429, stop: false, errorDetail: detail.slice(0, 400) };
    }
    if (disabled) return { json: null, status: response.status, stop: true, errorDetail: detail.slice(0, 400) };
    // 503 high demand: esci subito (il caller può ritentare il batch).
    if (response.status === 503) {
      return { json: null, status: 503, stop: false, errorDetail: detail.slice(0, 400) };
    }
    if (missing) return { json: null, status: response.status, stop: false, errorDetail: detail.slice(0, 400) };
    return {
      json: null,
      status: response.status,
      stop: response.status === 401 || response.status === 403,
      errorDetail: detail.slice(0, 400),
    };
  }
  return { json: null, status: 400, stop: false, errorDetail: "schema rifiutato / nessuna risposta" };
}

function parseJsonLoose(raw: string): unknown | null {
  const cleaned = raw
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  if (!cleaned) return null;
  try {
    return JSON.parse(cleaned);
  } catch {
    return null;
  }
}

function normalizzaBase(value: unknown): BaseCalcoloNodo {
  const t = String(value ?? "").trim();
  if (t === "imponibile" || t === "lordo" || t === "non_specificato") return t;
  return "non_specificato";
}

function normalizzaStato(
  value: unknown,
  valoreTestuale?: unknown,
  n?: unknown,
  r?: unknown,
): StatoValoreNodo {
  const testoRaw = String(valoreTestuale ?? "").trim();
  const testo = testoRaw.toLocaleLowerCase("it-IT");
  if (/riservat/.test(testo)) return "riservato_direzione";
  // ND solo se esplicito sul PDF (ND / N.D. / -), mai inventato da assenza di %.
  if (eNdEsplicito(testoRaw)) return "non_disponibile";
  const t = String(value ?? "").trim();
  if (t === "non_disponibile") {
    // Gemini ha marcato ND senza testo esplicito: non fidarsi.
    if (normalizzaPerc(n) == null && normalizzaPerc(r) == null && !testo) return "percentuale";
    if (!eNdEsplicito(testoRaw)) {
      if (/%/.test(testo)) return "formula";
      if (testo) return "formula";
      return "percentuale";
    }
  }
  if (t === "percentuale" || t === "fisso_euro" || t === "formula" || t === "riservato_direzione") {
    return t;
  }
  if (/%/.test(testo) && normalizzaPerc(n) == null && normalizzaPerc(r) == null) return "formula";
  if (normalizzaPerc(n) == null && normalizzaPerc(r) == null && testo) return "formula";
  return "percentuale";
}

function normalizzaCondizioni(value: unknown): CondizioneMatchingNodo | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  return {
    criterio: row.criterio == null ? undefined : String(row.criterio),
    operatore: row.operatore == null ? undefined : String(row.operatore),
    valore: row.valore == null ? undefined : (row.valore as string | number | boolean),
    testo: row.testo == null ? undefined : String(row.testo),
  };
}

function normalizzaPerc(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = typeof value === "number" ? value : Number(String(value).replace(",", "."));
  if (!Number.isFinite(n) || n < 0 || n > 100) return null;
  return Math.round(n * 1000) / 1000;
}

function testoONull(value: unknown) {
  const text = String(value ?? "")
    .replace(/\s+/g, " ")
    .trim();
  return text || null;
}

async function testoPdfPagine(bytes: Uint8Array): Promise<{ full: string; pages: string[] }> {
  try {
    const parsed = extractText(bytes, { mergePages: false }).then(
      (result) => result,
      () => null,
    );
    const result = await Promise.race([
      parsed,
      new Promise<null>((resolve) => {
        setTimeout(() => resolve(null), 8000);
      }),
    ]);
    if (!result) return { full: "", pages: [] };
    const value = result.text;
    const pages = (Array.isArray(value) ? value : [String(value ?? "")]).map((p) =>
      String(p ?? "")
        .replace(/\s+\n/g, "\n")
        .trim(),
    );
    const full = pages.join("\n").trim();
    return { full, pages };
  } catch {
    return { full: "", pages: [] };
  }
}

/* ——— Retrocompat / helper usati da auto-raggruppa ——— */

export function foldNomeProdotto(value: string) {
  return foldNome(value);
}

function foldNome(value: string) {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase("it-IT")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export async function ricalibraAlberoSuTassonomia(
  children: NodoMandatoGemini[],
): Promise<NodoMandatoGemini[]> {
  type Foglia = {
    nome: string;
    tipo: "prodotto" | "variante";
    perc_nuova: number | null;
    perc_rinnovo: number | null;
    condizioni_matching: string | null;
    macroHint: string | null;
    lineaHint: string | null;
    ramoHint: string | null;
    meta?: Partial<NodoMandatoGemini>;
  };

  const foglie: Foglia[] = [];

  function walk(
    nodes: NodoMandatoGemini[],
    percN: number | null,
    percR: number | null,
    macro: string | null,
    linea: string | null,
    ramoHint: string | null,
  ) {
    for (const node of nodes) {
      const n = node.perc_nuova ?? percN;
      const r = node.perc_rinnovo ?? percR;
      const macroNodo =
        (node.macro_area_standard && eMacroAreaStandard(node.macro_area_standard)
          ? node.macro_area_standard
          : null) ||
        (eMacroAreaStandard(node.nome) ? (node.nome as MacroAreaStandard) : null) ||
        macro;
      const lineaNodo =
        (macroNodo &&
        node.linea_standard &&
        eLineaDiMacro(macroNodo, node.linea_standard)
          ? node.linea_standard
          : null) || linea;
      const kids = node.children ?? [];
      if (!kids.length) {
        if (node.tipo === "prodotto" || node.tipo === "variante" || n != null || r != null) {
          foglie.push({
            nome: node.nome,
            tipo: node.tipo === "variante" ? "variante" : "prodotto",
            perc_nuova: n,
            perc_rinnovo: r,
            condizioni_matching: node.condizioni_matching ?? null,
            macroHint: macroNodo,
            lineaHint: lineaNodo,
            ramoHint: ramoHint || node.linea_standard || null,
            meta: {
              etichetta_originale: node.etichetta_originale,
              base_calcolo: node.base_calcolo,
              stato_valore: node.stato_valore,
              valore_testuale: node.valore_testuale,
              ricorrente: node.ricorrente,
              condizioni: node.condizioni,
              citazione: node.citazione,
              pagina: node.pagina,
              confidenza: node.confidenza,
              da_verificare: node.da_verificare,
              linea_originale_ai: node.linea_originale_ai,
            },
          });
        }
        continue;
      }
      walk(kids, n, r, macroNodo, lineaNodo, ramoHint || node.linea_standard || node.nome);
    }
  }
  walk(children, null, null, null, null, null);

  const resolved = new Map<string, ClassificazioneProdotto>();
  const daGemini: string[] = [];

  for (const f of foglie) {
    const key = foldNome(f.nome);
    if (
      f.macroHint &&
      eMacroAreaStandard(f.macroHint) &&
      f.lineaHint &&
      eLineaDiMacro(f.macroHint, f.lineaHint)
    ) {
      const lineaId = (normalizzaLineaId(f.lineaHint) ?? f.lineaHint) as LineaId;
      resolved.set(key, {
        macroArea: f.macroHint as MacroAreaStandard,
        linea: lineaId,
      });
      continue;
    }
    const locale = classificaNomeProdotto(f.nome, f.ramoHint || f.lineaHint || f.macroHint);
    if (locale) {
      resolved.set(key, locale);
      continue;
    }
    daGemini.push(f.nome);
  }

  if (daGemini.length) {
    const geminiMap = await classificaProdottiGemini(daGemini);
    for (const nome of daGemini) {
      const hit =
        geminiMap.get(foldNomeProdotto(nome)) ||
        geminiMap.get(nome.toLocaleUpperCase("it-IT")) ||
        null;
      if (hit) resolved.set(foldNome(nome), hit);
    }
  }

  const areas = new Map<MacroAreaStandard, NodoMandatoGemini>();
  const orphans: NodoMandatoGemini[] = [];
  const seenLeaf = new Set<string>();

  for (const f of foglie) {
    const key = foldNome(f.nome);
    if (seenLeaf.has(key)) continue;
    seenLeaf.add(key);
    const hit = resolved.get(key);
    if (!hit) {
      orphans.push({
        nome: f.nome,
        tipo: f.tipo,
        perc_nuova: f.perc_nuova,
        perc_rinnovo: f.perc_rinnovo,
        condizioni_matching: f.condizioni_matching,
        macro_area_standard: null,
        linea_standard: null,
        da_verificare: true,
        linea_originale_ai: null,
        ...f.meta,
        children: [],
      });
      continue;
    }

    let area = areas.get(hit.macroArea);
    if (!area) {
      area = {
        nome: hit.macroArea,
        tipo: "area",
        macro_area_standard: hit.macroArea,
        linea_standard: null,
        perc_nuova: null,
        perc_rinnovo: null,
        condizioni_matching: null,
        children: [],
      };
      areas.set(hit.macroArea, area);
    }
    let ramo = trovaRamoFiglio(area, hit.linea);
    if (!ramo) {
      ramo = {
        nome: displayNomeLinea(hit.linea),
        tipo: "ramo",
        macro_area_standard: hit.macroArea,
        linea_standard: hit.linea,
        perc_nuova: null,
        perc_rinnovo: null,
        condizioni_matching: null,
        children: [],
      };
      area.children = [...(area.children ?? []), ramo];
    }
    ramo.children = [
      ...(ramo.children ?? []),
      {
        nome: f.nome,
        tipo: f.tipo,
        macro_area_standard: hit.macroArea,
        linea_standard: hit.linea,
        perc_nuova: f.perc_nuova,
        perc_rinnovo: f.perc_rinnovo,
        condizioni_matching: f.condizioni_matching,
        linea_originale_ai: hit.linea,
        da_verificare: hit.linea === "non_classificato",
        ...f.meta,
        children: [],
      },
    ];
  }

  return [...areas.values(), ...orphans];
}

export function alberoDaAliquotePiatte(
  compagnia: string,
  aliquote: Array<{ prodotto: string; percentualeNuova: number; percentualeRinnovo: number; ramo?: string }>,
): LetturaMandatoAlbero {
  const nomeCompagnia = (compagnia || "Compagnia").trim() || "Compagnia";
  const foglie: NodoMandatoGemini[] = [];
  const voci: VoceMandatoPiatta[] = [];
  const seen = new Set<string>();
  let ordine = 0;

  for (const voce of aliquote) {
    const prodotto = voce.prodotto.trim();
    if (!prodotto) continue;
    const key = prodotto.toLocaleUpperCase("it-IT");
    if (seen.has(key)) continue;
    seen.add(key);
    ordine += 1;
    const hit = classificaNomeProdotto(prodotto, voce.ramo);
    const sezione = (voce.ramo || "").trim() || prodotto;
    const linea = hit?.linea || null;
    foglie.push({
      nome: prodotto,
      tipo: "prodotto",
      perc_nuova: voce.percentualeNuova,
      perc_rinnovo: voce.percentualeRinnovo,
      macro_area_standard: hit?.macroArea ?? null,
      linea_standard: linea,
      linea_originale_ai: linea,
      etichetta_originale: prodotto,
      sezione_mandato: sezione,
      ordine_riga: ordine,
      ricorrente: voce.percentualeNuova === voce.percentualeRinnovo,
      stato_valore: "percentuale",
      base_calcolo: "non_specificato",
      da_verificare: !hit,
      children: [],
    });
    voci.push({
      ordine_riga: ordine,
      sezione_mandato: sezione,
      etichetta_originale: prodotto,
      compagnia: nomeCompagnia,
      perc_nuova: voce.percentualeNuova,
      perc_rinnovo: voce.percentualeRinnovo,
      ricorrente: voce.percentualeNuova === voce.percentualeRinnovo,
      base_calcolo: "non_specificato",
      stato_valore: "percentuale",
      valore_testuale: null,
      linea_standard: linea,
      pagina: null,
      citazione: null,
      confidenza: hit ? 0.7 : 0.3,
      da_verificare: !hit,
    });
  }

  return {
    compagnia: nomeCompagnia,
    children: foglie,
    voci,
    fonte: "regex",
  };
}

export async function classificaProdottiGemini(nomi: string[]): Promise<Map<string, ClassificazioneProdotto>> {
  const map = new Map<string, ClassificazioneProdotto>();
  const unici = [...new Set(nomi.map((n) => n.trim()).filter(Boolean))];
  if (!unici.length) return map;

  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  if (!apiKey) return map;

  const models = geminiModels(process.env.GEMINI_MODEL || undefined);
  const prompt = [
    "Classifica ogni prodotto nella tassonomia standard (macro_area_standard = L1, linea_standard = id L2).",
    'Rispondi SOLO con JSON: { "items": [ { "indice": number, "macro_area_standard": string, "linea_standard": string } ] }.',
    "Se incerto usa linea_standard=non_classificato e macro Non classificato.",
    "Tassonomia:",
    tassonomiaComeTesto(),
    "Prodotti:",
    unici.map((n, i) => `${i + 1}. ${n}`).join("\n"),
  ].join("\n");

  for (const model of models) {
    const seen = await requestGeminiJson(apiKey, model, prompt, null, null, 45_000);
    if (seen.stop) break;
    if (seen.json) {
      const items = Array.isArray((seen.json as { items?: unknown }).items)
        ? ((seen.json as { items: unknown[] }).items as Array<Record<string, unknown>>)
        : [];
      for (const row of items) {
        const macro = String(row.macro_area_standard ?? "").trim();
        const lineaRaw = String(row.linea_standard ?? "").trim();
        const linea = normalizzaLineaId(lineaRaw) ?? lineaRaw;
        if (!eMacroAreaStandard(macro) || !eLineaDiMacro(macro, linea)) continue;
        const idx = Number(row.indice);
        const nome =
          Number.isInteger(idx) && idx >= 1 && idx <= unici.length
            ? unici[idx - 1]
            : String(row.nome ?? "").trim();
        if (!nome) continue;
        map.set(foldNome(nome), { macroArea: macro as MacroAreaStandard, linea: linea as LineaId });
      }
      if (map.size) break;
    }
    if (seen.status !== 404 && seen.status !== 503) break;
  }
  return map;
}
