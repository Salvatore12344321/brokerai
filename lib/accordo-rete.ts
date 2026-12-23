import { extractText } from "unpdf";
import type { SoggettoTipo } from "@/lib/anagrafiche-soggetto-shared";

export type AliquotaRete = {
  compagnia: string;
  prodotto: string;
  percentualeNuova: number;
  percentualeRinnovo: number;
};

export type ParteRui = {
  denominazione: string;
  rui: string;
  sezione: string;
  codiceFiscale: string;
  partitaIva: string;
  dataNascita: string;
};

export type IdentitaLocale = {
  denominazione: string;
  titolare: string;
  nome: string;
  cognome: string;
  rui: string;
  codiceFiscale: string;
  partitaIva: string;
  dataNascita: string;
};

/**
 * Instradamento verso l'albero compagnie (`nodi_provvigionali`):
 * - `mandato_compagnia` → nodi_provvigionali (mandato agenzia)
 * - `subagenzia` / `collaborazione` → restano su `provvigioni_rete` (rete);
 *   in futuro le aliquote collaboratore si agganciano agli stessi nodi senza duplicare l'albero.
 * Vedi `lib/nodi-provvigionali-shared.ts`.
 */
export type TipoRapportoRete = "subagenzia" | "collaborazione" | "mandato_compagnia" | "sconosciuto";

export type LetturaAccordoRete = {
  compagnia: string;
  codiceAgenzia: string;
  codiceSubagenzia: string;
  tipoRapporto: TipoRapportoRete;
  /** Agente / broker titolare della scheda (di solito Sez. A o B). */
  agente: ParteRui;
  /** Subagente Sez. E, oppure altro intermediario A/B in collaborazione. */
  controparte: ParteRui;
  aliquote: AliquotaRete[];
};

export async function leggiAccordoRete(bytes: Uint8Array): Promise<LetturaAccordoRete> {
  const text = await testoPdf(bytes);
  return estraiAccordoRete(text);
}

export function estraiAccordoRete(text: string): LetturaAccordoRete {
  const flat = text.replace(/\s+/g, " ").trim();
  const compagnia = compagniaDa(flat);
  const codiceAgenzia = matchOne(flat, /codice\s+agenzia\s+(\d{2,6})/i) || "";
  const codiceSubagenzia = matchOne(flat, /codice\s+subagenzia\s+(\d{1,6})/i) || "";
  const parti = partiRuiDa(flat);
  const tipoRapporto = tipoRapportoDa(flat, parti);
  const aliquote: AliquotaRete[] = [];
  const seen = new Set<string>();

  const allegato = flat.match(/ALLEGATO\s+A[\s\S]*$/i)?.[0] ?? flat;
  const re =
    /([A-Za-zÀ-ÿ0-9][^%]{2,90}?)\s+(\d{1,2}[,.]\d{2})\s*%\s+(\d{1,3})\s*%\s*\((\d{1,2}[,.]\d{2})\s*%\)\s+(\d{1,3})\s*%\s*\((\d{1,2}[,.]\d{2})\s*%\)/g;

  for (const match of allegato.matchAll(re)) {
    const grezzo = (match[1] ?? "").replace(/\s+/g, " ").trim();
    const prodotto = pulisciProdotto(grezzo);
    const nuova = parsePct(match[4]);
    const rinnovo = parsePct(match[6]);
    if (!prodotto || nuova === null || rinnovo === null) continue;
    if (/da accordo specifico|rami vita|percentuali tra parentesi/i.test(prodotto)) continue;
    const key = `${compagnia}|${prodotto}`.toLocaleLowerCase("it-IT");
    if (seen.has(key)) continue;
    seen.add(key);
    aliquote.push({
      compagnia: compagnia || "—",
      prodotto,
      percentualeNuova: nuova,
      percentualeRinnovo: rinnovo,
    });
  }

  // Fallback: "Nome prodotto 12,50% 8,00%" oppure "Nome 12.5 8.0" (nuova / rinnovo).
  if (!aliquote.length) {
    const reSemplice =
      /([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ0-9/&\-.' ]{2,70}?)\s+(\d{1,2}(?:[,.]\d{1,2})?)\s*%\s+(\d{1,2}(?:[,.]\d{1,2})?)\s*%/g;
    for (const match of allegato.matchAll(reSemplice)) {
      const prodotto = pulisciProdotto((match[1] ?? "").replace(/\s+/g, " ").trim());
      const nuova = parsePct(match[2]);
      const rinnovo = parsePct(match[3]);
      if (!prodotto || nuova === null || rinnovo === null) continue;
      if (/provvigione|percentuale|nuova|rinnovo|tabella|allegato|compagnia/i.test(prodotto)) continue;
      const key = `${compagnia}|${prodotto}`.toLocaleLowerCase("it-IT");
      if (seen.has(key)) continue;
      seen.add(key);
      aliquote.push({
        compagnia: compagnia || "—",
        prodotto,
        percentualeNuova: nuova,
        percentualeRinnovo: rinnovo,
      });
    }
  }

  return {
    compagnia,
    codiceAgenzia,
    codiceSubagenzia,
    tipoRapporto,
    agente: parti.agente,
    controparte: parti.controparte,
    aliquote,
  };
}

/** Nominativo da confrontare con la scheda aperta, in base al tipo di anagrafica. */
export function soggettoAttesoPerScheda(tipo: SoggettoTipo, lettura: LetturaAccordoRete) {
  return parteAttesaPerScheda(tipo, lettura).denominazione;
}

export function parteAttesaPerScheda(tipo: SoggettoTipo, lettura: LetturaAccordoRete): ParteRui {
  if (tipo === "mandante") {
    return {
      ...parteVuota(),
      denominazione: lettura.compagnia.trim(),
      partitaIva: "",
    };
  }
  if (tipo === "collaboratore") {
    if (lettura.controparte.sezione === "E" || lettura.tipoRapporto === "subagenzia") return lettura.controparte;
    return lettura.controparte.denominazione ? lettura.controparte : lettura.agente;
  }
  if (lettura.tipoRapporto === "collaborazione") return lettura.controparte;
  return lettura.controparte.denominazione ? lettura.controparte : lettura.agente;
}

export function ruiAttesoPerScheda(tipo: SoggettoTipo, lettura: LetturaAccordoRete) {
  return parteAttesaPerScheda(tipo, lettura).rui;
}

/** Avviso se il tipo di documento non combacia con la scheda (es. accordo E su collaborazione A/B). */
export function avvisoTipoScheda(tipo: SoggettoTipo, lettura: LetturaAccordoRete) {
  if (lettura.tipoRapporto === "sconosciuto") return "";
  if (tipo === "collaboratore" && lettura.tipoRapporto === "collaborazione") {
    return "Questo PDF sembra una collaborazione tra intermediari (Sez. A/B), non un accordo di subagenzia (Sez. E).";
  }
  if (tipo === "collaborazione" && lettura.tipoRapporto === "subagenzia") {
    return "Questo PDF sembra un accordo di subagenzia (Sez. E), non una collaborazione tra intermediari (Sez. A/B).";
  }
  if (tipo === "mandante" && (lettura.tipoRapporto === "subagenzia" || lettura.tipoRapporto === "collaborazione")) {
    return "Questo PDF non è il mandato della compagnia: riguarda un rapporto di rete.";
  }
  return "";
}

/**
 * Confronta solo anagrafica locale (scheda aperta) e testo del PDF.
 * Non interroga il registro RUI. Bastano i nomi; nascita / P.IVA / CF / RUI
 * rinforzano il controllo se presenti su entrambi i lati.
 * L'agente può essere censito come PF (titolare) e/o PG (società).
 */
export function identitaSchedaCompatibile(scheda: IdentitaLocale, documento: ParteRui) {
  const nomiScheda = [scheda.denominazione, scheda.titolare, [scheda.nome, scheda.cognome].filter(Boolean).join(" ")].filter(
    Boolean,
  );
  const nomeOk =
    !documento.denominazione ||
    nomiScheda.some((nome) => nomiSchedaCompatibili(nome, documento.denominazione));
  if (!nomeOk) return { ok: false as const, motivo: "nominativo" as const };

  if (scheda.rui && documento.rui && scheda.rui.toUpperCase() !== documento.rui.toUpperCase()) {
    return { ok: false as const, motivo: "rui" as const };
  }
  if (scheda.partitaIva && documento.partitaIva && normalizzaPiva(scheda.partitaIva) !== normalizzaPiva(documento.partitaIva)) {
    return { ok: false as const, motivo: "partita_iva" as const };
  }
  if (
    scheda.codiceFiscale &&
    documento.codiceFiscale &&
    scheda.codiceFiscale.toUpperCase() !== documento.codiceFiscale.toUpperCase()
  ) {
    return { ok: false as const, motivo: "codice_fiscale" as const };
  }
  if (scheda.dataNascita && documento.dataNascita && scheda.dataNascita !== documento.dataNascita) {
    return { ok: false as const, motivo: "data_nascita" as const };
  }
  return { ok: true as const, motivo: null };
}

export function nomiSchedaCompatibili(scheda: string, documento: string) {
  const left = foldNome(scheda);
  const right = foldNome(documento);
  if (!left || !right) return true;
  if (left === right) return true;
  if (left.includes(right) || right.includes(left)) return true;
  const a = left.split(" ").filter((t) => t.length >= 2);
  const b = right.split(" ").filter((t) => t.length >= 2);
  if (a.length === 0 || b.length === 0) return false;
  const setB = new Set(b);
  if (a.every((token) => setB.has(token)) && a.length === b.length) return true;
  const short = a.length <= b.length ? a : b;
  const long = a.length <= b.length ? b : a;
  return short.every((token) => long.includes(token));
}

function normalizzaPiva(value: string) {
  return value.replace(/\D/g, "");
}

export function etichettaTipoRapporto(tipo: TipoRapportoRete) {
  if (tipo === "subagenzia") return "Accordo di subagenzia (Agente + Subagente Sez. E)";
  if (tipo === "collaborazione") return "Collaborazione tra intermediari (Sez. A/B)";
  if (tipo === "mandato_compagnia") return "Mandato con la compagnia";
  return "Rapporto non riconosciuto";
}

async function testoPdf(bytes: Uint8Array) {
  try {
    // Copia: extractText/unpdf può detachare il buffer originale.
    const copia = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
      ? bytes.slice()
      : new Uint8Array(bytes);
    const parsed = extractText(copia, { mergePages: true }).then(
      (result) => result,
      () => null,
    );
    const result = await Promise.race([
      parsed,
      new Promise<null>((resolve) => {
        setTimeout(() => resolve(null), 8000);
      }),
    ]);
    if (!result) return "";
    const value = result.text;
    const joined = Array.isArray(value) ? value.join("\n") : String(value ?? "");
    return joined.replace(/\s+\n/g, "\n").trim();
  } catch {
    return "";
  }
}

/**
 * Legge le due parti dal blocco «TRA … E …» del contratto.
 * Solo testo del PDF: nessun accesso al registro RUI.
 * Il RUI stampato, se c’è, è un dato in più da confrontare con l’anagrafica già in scheda.
 */
function partiRuiDa(text: string): { agente: ParteRui; controparte: ParteRui } {
  const daTraE = partiDaTraE(text);
  if (daTraE) return daTraE;

  const vuota = parteVuota();
  const nomeE =
    matchOne(text, /\bE\s+([A-ZÀ-Ÿ][A-ZÀ-Ÿ' ]{2,70}?),\s+nat[ao]\b/) ||
    matchOne(text, /«Subagente»[\s\S]{0,40}?([A-ZÀ-Ÿ][A-Za-zÀ-ÿ' ]{2,70}?)(?:,|\s+nat)/i);
  return {
    agente: vuota,
    controparte: nomeE
      ? { ...parteVuota(), denominazione: pulisciDenominazioneParte(nomeE) }
      : vuota,
  };
}

function parteVuota(): ParteRui {
  return { denominazione: "", rui: "", sezione: "", codiceFiscale: "", partitaIva: "", dataNascita: "" };
}

function partiDaTraE(text: string): { agente: ParteRui; controparte: ParteRui } | null {
  // Contratti tipo: TRA / NOME… / E / NOME… / «Parti»
  const blocco = text.match(
    /\bTRA\b\s*([\s\S]+?)\bE\b\s*([\s\S]+?)(?=Di seguito congiuntamente|le\s*«Parti»|Premesse\b|Art\.\s*1\b|$)/i,
  );
  if (!blocco) return null;
  const agente = parteDaChunk(blocco[1] ?? "", "agente");
  const controparte = parteDaChunk(blocco[2] ?? "", "controparte");
  if (!agente.denominazione && !controparte.denominazione) return null;
  return { agente, controparte };
}

function parteDaChunk(chunk: string, ruolo: "agente" | "controparte"): ParteRui {
  const grezzo =
    matchOne(chunk, /^\s*([A-ZÀ-Ÿ][A-ZÀ-Ÿ' ]{2,70}?),\s+nat[ao]\b/m) ||
    matchOne(chunk, /([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ' ]{2,70}?),\s+nat[ao]\b/) ||
    "";
  const denominazione = grezzo ? pulisciDenominazioneParte(grezzo) : "";

  const sezione =
    matchOne(chunk, /Sezione\s+([A-G])\s+n/i).toUpperCase() ||
    (/«Subagente»/i.test(chunk) ? "E" : "") ||
    (/«Agente»/i.test(chunk) ? "A" : "") ||
    (ruolo === "controparte" && /subagente/i.test(chunk) ? "E" : "");

  const ruiGrezzo =
    matchOne(chunk, /Sezione\s+[A-G]\s+n\.?\s*([A-G]?\d{3,})/i) ||
    matchOne(chunk, /\b([A-G]\d{6,})\b/) ||
    "";
  const rui = ruiGrezzo.toUpperCase().replace(/\s+/g, "");
  const sezioneFinale = sezione || (rui ? rui.slice(0, 1) : "");
  const codiceFiscale = matchOne(chunk, /C\.?\s*F\.?\s*([A-Z0-9]{11,16})/i).toUpperCase();
  const partitaIva = matchOne(chunk, /P\.?\s*IVA\s*([0-9]{11})/i);
  const dataNascita = dataNascitaDa(chunk);

  return { denominazione, rui, sezione: sezioneFinale, codiceFiscale, partitaIva, dataNascita };
}

function dataNascitaDa(chunk: string) {
  const m =
    chunk.match(/nat[ao]\s+a\s+[^,]{2,40}?,\s*il\s+(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})/i) ||
    chunk.match(/nat[ao]\s+a\s+[A-Za-zÀ-ÿ' ]{2,40}?\s+il\s+(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})/i);
  if (!m) return "";
  return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
}

function tipoRapportoDa(text: string, parti: { agente: ParteRui; controparte: ParteRui }): TipoRapportoRete {
  if (
    /accordo\s+di\s+collaborazione\s+di\s+subagenzia/i.test(text) ||
    /«Subagente»/i.test(text) ||
    parti.controparte.sezione === "E"
  ) {
    return "subagenzia";
  }
  if (
    /collaborazione\s+(?:orizzontale|tra\s+intermediari)|accordo\s+di\s+collaborazione(?!\s+di\s+subagenzia)/i.test(text) ||
    ((parti.agente.sezione === "A" || parti.agente.sezione === "B") &&
      (parti.controparte.sezione === "A" || parti.controparte.sezione === "B"))
  ) {
    return "collaborazione";
  }
  if (/mandato\s+(?:agenziale|diretto)/i.test(text) && !parti.controparte.denominazione) {
    return "mandato_compagnia";
  }
  return "sconosciuto";
}

function compagniaDa(text: string) {
  if (/veritas/i.test(text)) return "Veritas Assicurazioni";
  const esplicita = matchOne(
    text,
    /compagnia\s+([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ0-9 .&'-]{2,80}?)(?:\s+S\.?\s*p\.?\s*A\.?|\s+Spa)?(?=\s|\(|,|;|$)/i,
  );
  if (esplicita) return normalizzaCompagnia(esplicita);
  return "";
}

function pulisciDenominazioneParte(value: string) {
  let out = value.replace(/\s+/g, " ").trim();
  out = out.replace(/^(TRA|E|AND|CON|FRA)\s+/i, "");
  const tokens = out.split(" ").filter(Boolean);
  if (tokens.length > 4) out = tokens.slice(-3).join(" ");
  return titoloNome(out);
}

function titoloNome(value: string) {
  return value
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleLowerCase("it-IT")
    .replace(/(^|[\s'-])(\S)/g, (_, sep: string, ch: string) => sep + ch.toLocaleUpperCase("it-IT"));
}

function foldNome(value: string) {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function normalizzaCompagnia(value: string) {
  return value
    .replace(/\s+/g, " ")
    .replace(/\bS\.?p\.?A\.?\b/gi, "")
    .trim();
}

function pulisciProdotto(value: string) {
  let out = value
    .replace(/^.*?ALLEGATO A\b[^A-Za-zÀ-ÿ0-9]*/i, "")
    .replace(/^.*?Prodotti e provvigioni\b/i, "")
    .replace(/^.*?premio imponibile[^.]*\.\s*/i, "")
    .replace(/^Ramo\s*\/\s*Prodotto\s+/i, "")
    .replace(/^Provvigione\s+Agenzia\s+/i, "")
    .replace(/\bNuova\s+produzione\b/gi, "")
    .replace(/\bSubagente\s+Rinnovo\s+Subagente\b/gi, "")
    .replace(/\bproduzione\s+Subagente\s+Rinnovo\s+Subagente\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  const coda = out.match(
    /((?:Casa|Famiglia|Impresa|Tutela|Salute|Auto|Infortuni|Vita|Multirischi|RC|Patrimonio)[\s\S]*)$/i,
  );
  if (coda?.[1]) out = coda[1].trim();
  return out;
}

function parsePct(value: string) {
  const n = Number(String(value).replace(",", "."));
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : null;
}

function matchOne(text: string, re: RegExp) {
  const m = text.match(re);
  return m?.[1]?.trim() ?? "";
}
