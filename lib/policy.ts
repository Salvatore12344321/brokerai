import { extractText } from "unpdf";
import { geminiModels } from "@/lib/gemini-channel";

export type PolicySource = "documento" | "simulazione" | "gemini" | "openai";

export const FRAZIONAMENTI = [
  { value: "annuale", label: "Annuale" },
  { value: "semestrale", label: "Semestrale" },
  { value: "quadrimestrale", label: "Quadrimestrale" },
  { value: "trimestrale", label: "Trimestrale" },
  { value: "mensile", label: "Mensile" },
] as const;

export const CANALI_MONTE = [
  { value: "mandato_diretto", label: "Diretta con la compagnia" },
  { value: "altra_agenzia", label: "Con altro intermediario" },
  { value: "altro_broker", label: "Altro Broker" },
  { value: "altro", label: "Altro" },
] as const;

export const COLLABORAZIONI = [
  { value: "mandato_diretto", label: "Diretta con la compagnia" },
  { value: "altra_agenzia", label: "Con altro intermediario" },
] as const;

export const MODALITA_PAGAMENTO = [
  { value: "pagamento_diretto", label: "Pagamento diretto" },
  { value: "contanti", label: "Contanti" },
  { value: "bonifico", label: "Bonifico" },
  { value: "carta_credito", label: "Carta di Credito" },
  { value: "carta_prepagata", label: "Carta Prepagata" },
  { value: "assegno", label: "Assegno" },
  { value: "altro", label: "Altro" },
] as const;

export const MODALITA_PRIMA_RATA = MODALITA_PAGAMENTO;

export function isAutoBranch(ramo: string) {
  const label = normalizeLabel(ramo);
  return label === "auto" || label === "rca" || label.startsWith("auto ") || label.startsWith("rca ") || /\brca\b/.test(label);
}

export function romeToday() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Rome",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export type PolicyDraft = {
  compagnia: string;
  ramo: string;
  prodotto: string;
  /** Per RCA: Autovettura, Motociclo, Ciclomotore… letto da polizza/quietanza. */
  tipoVeicolo: string;
  targa: string;
  numeroPolizza: string;
  contraente: string;
  codiceFiscale: string;
  frazionamento: string;
  decorrenza: string;
  prossimaScadenza: string;
  scadenza: string;
  premioNetto: number;
  premioNettoRca: number;
  premioNettoAccessorie: number;
  imposte: number;
  contributoSsn: number;
  premioLordo: number;
  codiceRamo: string;
  modalitaPagamento: string;
  dataIncasso: string;
  codiceAgenzia: string;
  codiceSubagenzia: string;
  codiceModelloCga: string;
  decorrenzaOriginaria: string;
  agenziaEmittente: string;
  indirizzoAgenzia: string;
  importoRata: number;
  note: string;
  pagine: number;
  source: PolicySource;
  lettura: string;
};

type PolicyFields = Omit<PolicyDraft, "pagine" | "source" | "lettura">;

const SAMPLES = [
  {
    compagnia: "UnipolSai",
    ramo: "Auto",
    prodotto: "RCA Auto",
    contraente: "Mario Rossi",
    codiceFiscale: "RSSMRA80A01H501U",
  },
  {
    compagnia: "Generali Italia",
    ramo: "Incendio",
    prodotto: "Globale Fabbricati",
    contraente: "Laura Bianchi",
    codiceFiscale: "BNCLRA85C41F205X",
  },
  {
    compagnia: "Allianz",
    ramo: "Infortuni",
    prodotto: "Infortuni",
    contraente: "Giuseppe Verdi",
    codiceFiscale: "VRDGPP72D15L219K",
  },
  {
    compagnia: "AXA Assicurazioni",
    ramo: "RC Generale",
    prodotto: "RC Professionale",
    contraente: "Studio Nord Srl",
    codiceFiscale: "04567891234",
  },
  {
    compagnia: "Zurich",
    ramo: "Vita",
    prodotto: "Tutela Vita",
    contraente: "Anna Ferrari",
    codiceFiscale: "FRRNNA90E52A944B",
  },
] as const;

export async function parsePolicyDocument(input: {
  bytes: Uint8Array;
  fileName: string;
  mimeType?: string;
  base64Data?: string;
  skipGemini?: boolean;
  text?: string;
}): Promise<PolicyDraft> {
  const extracted = await readPdf(input.bytes);
  const text = extracted.text.trim() || input.text?.trim() || "";
  const fromDocument = readLabeledFields(text);
  // Il testo del PDF basta solo se ci sono anche i campi essenziali (compagnia inclusa).
  // Altrimenti Gemini legge il PDF intero: marche e layout nuovi non sono in whitelist.
  if (scoreFields(fromDocument) >= 5 && !mancanoEssenziali(fromDocument)) {
    return present(combineExtracted(null, fromDocument), extracted.pages, "documento", text);
  }
  const gemini = input.skipGemini
    ? { fields: null, error: "Gemini è sovraccarico. Riprova tra poco. I campi letti dal testo del PDF restano compilati." }
    : await askGemini(
    input.base64Data || Buffer.from(input.bytes).toString("base64"),
    extracted.text,
    input.mimeType || "application/pdf",
  );
  const fromPdf = combineExtracted(gemini.fields, fromDocument);

  if (gemini.fields && scoreFields(gemini.fields) >= 5) {
    const letti = onlyExtractedFields(gemini.fields);
    if (!letti.contraente && fromDocument.contraente && sembraNome(fromDocument.contraente)) {
      letti.contraente = pulisciContraente(fromDocument.contraente);
    }
    if (!letti.compagnia && fromDocument.compagnia) letti.compagnia = fromDocument.compagnia;
    if (!letti.prodotto && fromDocument.prodotto) letti.prodotto = fromDocument.prodotto;
    applyQuietanzaPeriodoDates(letti, text);
    const draft = present(letti, extracted.pages, "gemini", text);
    draft.lettura = extracted.text.trim().length < 40
      ? `Scansione letta con ${gemini.model}. Controlla anche le scritte a mano.`
      : `Campi letti con ${gemini.model}. Verifica prima di confermare.`;
    return draft;
  }

  if (scoreFields(fromPdf) >= 5 && !gemini.error) {
    return present(fromPdf, extracted.pages, gemini.fields ? "gemini" : "documento", text);
  }

  const openaiKey = process.env.OPENAI_API_KEY;
  if (!process.env.GEMINI_API_KEY && openaiKey && extracted.text.length > 40) {
    const fields = await askOpenAI(openaiKey, extracted.text);
    if (fields && scoreFields(fields) >= 5) {
      return present(onlyExtractedFields(fields), extracted.pages, "openai", text);
    }
  }

  if (process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY) {
    const draft = present(fromPdf, extracted.pages, "documento", text);
    draft.lettura = gemini.error
      ? `${gemini.error} I campi rimasti vuoti non sono stati riempiti con dati di esempio.`
      : "Gemini non ha trovato abbastanza dati nel PDF. I campi rimasti vuoti non sono stati inventati.";
    return draft;
  }

  return present(mergeFields(simulateFields(input.fileName), fromDocument), extracted.pages, "simulazione", text);
}

function present(fields: PolicyFields, pagine: number, source: PolicySource, text: string) {
  return finish(applyCommercialProduct(fields, text), pagine, source);
}

export function parseItalianNumber(value: string): number | null {
  const trimmed = value.trim().replace(/\s/g, "").replace(/€/g, "");
  if (!trimmed) return null;
  let normalized = trimmed;
  if (trimmed.includes(",") && trimmed.includes(".")) {
    normalized = trimmed.replace(/\./g, "").replace(",", ".");
  } else if (trimmed.includes(",")) {
    normalized = trimmed.replace(",", ".");
  }
  const number = Number(normalized);
  if (!Number.isFinite(number)) return null;
  return roundMoney(number);
}

export function formatItalianNumber(value: number) {
  return new Intl.NumberFormat("it-IT", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

export function formatPercent(value: number) {
  return new Intl.NumberFormat("it-IT", {
    maximumFractionDigits: 3,
  }).format(value);
}

export function normalizeLabel(value: string) {
  return value.trim().toLocaleLowerCase("it-IT").replace(/\s+/g, " ");
}

const FORMA_SOCIETA =
  /\b(s\.?\s*r\.?\s*l\.?\s*s?|s\.?\s*p\.?\s*a\.?|s\.?\s*n\.?\s*c\.?|s\.?\s*a\.?\s*s\.?|s\.?\s*s\.?|s\.?\s*c\.?\s*a\.?\s*r\.?\s*l\.?|coop(?:erativa)?|condominio|associazione|fondazione|onlus|consorzio|societ[aà])\b/i;

export function splitContraente(value: string) {
  const parts = value.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { nome: "", cognome: null as string | null };
  if (parts.length === 1) return { nome: parts[0], cognome: null };
  return { nome: parts[0], cognome: parts.slice(1).join(" ") };
}

export function eSocieta(testo: string, partitaIva?: string | null, codiceFiscale?: string | null) {
  const fiscale = (codiceFiscale ?? "").replace(/\s/g, "");
  return Boolean(partitaIva?.trim()) || /^\d{11}$/.test(fiscale) || FORMA_SOCIETA.test(testo);
}

export function clienteDaContraente(value: string, partitaIva: string | null) {
  const testo = pulisciContraente(value);
  if (!testo) return { nome: "", cognome: null as string | null };
  if (eSocieta(testo, partitaIva)) return { nome: testo, cognome: null };
  return splitContraente(testo);
}

/** True se il testo è solo un'etichetta di colonna (Proprietario/Locatario/…) e non un nominativo. */
export function eEtichettaRuoloContraente(value: string) {
  return !pulisciContraente(value);
}

export function classifyTaxId(value: string) {
  const compact = value.replace(/\s/g, "").toUpperCase();
  if (/^\d{11}$/.test(compact)) {
    return { codiceFiscale: null as string | null, partitaIva: compact };
  }
  return { codiceFiscale: compact || null, partitaIva: null as string | null };
}

export function policyStatus(decorrenza: string, scadenza: string) {
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Rome",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  return decorrenza <= today && today <= scadenza ? "attiva" : "emessa";
}

export function romeMonthRange(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Rome",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(now);
  const year = parts.find((part) => part.type === "year")?.value ?? "1970";
  const month = parts.find((part) => part.type === "month")?.value ?? "01";
  const start = `${year}-${month}-01`;
  const monthNumber = Number(month);
  const yearNumber = Number(year);
  const next =
    monthNumber === 12
      ? `${yearNumber + 1}-01-01`
      : `${yearNumber}-${String(monthNumber + 1).padStart(2, "0")}-01`;
  return { start, next };
}

function finish(fields: PolicyFields, pagine: number, source: PolicySource): PolicyDraft {
  return {
    ...applyInsuranceRules(fields),
    pagine,
    source,
    lettura: letturaLabel(source),
  };
}

export function isSedeDiretta(code: string) {
  const normalized = code.toUpperCase().replace(/[^0-9A-Z]/g, "");
  return normalized === "100" || /^0+$/.test(normalized);
}

export const RAMI_UFFICIALI = [
  ["1", "Infortuni"],
  ["2", "Malattia"],
  ["3", "Corpi di veicoli terrestri"],
  ["4", "Corpi di veicoli ferroviari"],
  ["5", "Corpi di veicoli aerei"],
  ["6", "Corpi di veicoli marittimi, lacustri e fluviali"],
  ["7", "Merci trasportate"],
  ["8", "Incendio ed elementi naturali"],
  ["9", "Altri danni ai beni"],
  ["10", "Responsabilità civile autoveicoli terrestri"],
  ["11", "Responsabilità civile aeromobili"],
  ["12", "Responsabilità civile veicoli marittimi, lacustri e fluviali"],
  ["13", "Responsabilità civile generale"],
  ["14", "Credito"],
  ["15", "Cauzione"],
  ["16", "Perdite pecuniarie"],
  ["17", "Tutela legale"],
  ["18", "Assistenza"],
  ["I", "Durata della vita umana"],
  ["II", "Nuzialità e natalità"],
  ["III", "Collegate a fondi o indici"],
  ["IV", "Malattia e non autosufficienza"],
  ["V", "Capitalizzazione"],
  ["VI", "Fondi collettivi"],
] as const;

export function officialBranchLabel(value: string) {
  const text = value.replace(/\./g, "").replace(/\s+/g, " ").trim();
  if (!text) return "";
  const code = text.split(/\s+/)[0]?.toUpperCase() ?? "";
  const byCode = RAMI_UFFICIALI.find((item) => item[0].toUpperCase() === code);
  if (byCode) return `${byCode[0]} ${byCode[1]}`;
  const folded = foldBranch(text);
  const byText = RAMI_UFFICIALI.filter((item) => {
    const name = foldBranch(item[1]);
    return name.includes(folded) || folded.includes(name);
  });
  return byText.length === 1 ? `${byText[0][0]} ${byText[0][1]}` : text;
}

function foldBranch(value: string) {
  return value.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
}

export function decodeUnipolNumber(compagnia: string, numero: string) {
  if (!/unipol/i.test(compagnia)) return null;
  const parts = numero.replace(/\s+/g, "").split("/").filter(Boolean);
  if (parts.length < 3 || parts.some((part) => !/^\d+$/.test(part))) return null;
  const codiceRamo = parts[parts.length - 2];
  const decoded = {
    numeroPolizza: parts[parts.length - 1],
    codiceRamo,
    note: `Numero completo: ${parts.join("/")}`,
    ramo: "",
    prodotto: "",
  };
  return decoded;
}

function applyInsuranceRules(fields: PolicyFields): PolicyFields {
  const next = { ...fields };
  const decoded = decodeUnipolNumber(next.compagnia, next.numeroPolizza);
  if (decoded) {
    next.numeroPolizza = decoded.numeroPolizza;
    next.note = decoded.note;
    if (decoded.ramo) next.ramo = decoded.ramo;
  }
  next.prodotto = prodottoDaCampagna(next.prodotto);
  return next;
}

function foldLabel(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function prodottoDaCampagna(value: string) {
  const folded = foldLabel(value);
  if (/\bjoin us condominio piu\b/.test(folded)) return "UnipolSai Condominio Più";
  return value;
}

function letturaLabel(source: PolicySource) {
  if (source === "documento") return "Campi letti dal testo del PDF. Verifica prima di confermare.";
  if (source === "gemini") return "Campi letti con Gemini. Verifica prima di confermare.";
  if (source === "openai") return "Campi letti con OpenAI. Verifica prima di confermare.";
  return "Lettura simulata: non c'è una chiave AI o il PDF non contiene testo utile. Verifica ogni campo.";
}

async function readPdf(bytes: Uint8Array) {
  try {
    const parsed = extractText(bytes, { mergePages: true }).then(
      (result) => result,
      () => null,
    );
    const result = await Promise.race([
      parsed,
      new Promise<null>((resolve) => {
        setTimeout(() => resolve(null), 8000);
      }),
    ]);
    if (!result) return { text: "", pages: 1 };
    const value = result.text;
    const joined = Array.isArray(value) ? value.join("\n") : String(value ?? "");
    return {
      text: joined.replace(/\s+\n/g, "\n").trim(),
      pages: result.totalPages || 1,
    };
  } catch {
    return { text: "", pages: 1 };
  }
}

export function addressFromPolicyText(text: string) {
  const flat = String(text || "").replace(/\u00a0/g, " ");
  const via = "(?:via|viale|vicolo|piazza|piazzale|corso|largo|strada|contrada|localit[aà])";
  const sottoContraente = flat.match(
    new RegExp(
      `\\bcontraente\\s+[^\\n]+\\s+(${via}\\s+[^\\n]{3,80})\\s+(\\d{5})\\s+([A-ZÀ-Ý][A-ZÀ-Ýa-zà-ÿ' ]{1,40}?)\\s*\\(([A-Z]{2})\\)`,
      "i",
    ),
  );
  if (sottoContraente && !/sede legale|codice intermediario/i.test(sottoContraente[0])) {
    return `${once(sottoContraente[1])}, ${sottoContraente[2]} ${once(sottoContraente[3])} (${sottoContraente[4].toLocaleUpperCase("it-IT")})`;
  }
  const labeled = flat.match(new RegExp(`\\bIndirizzo\\s+(${via}\\s+[^\\n]{3,90})`, "i"));
  const capComune = flat.match(/Cap\s*-\s*Comune\s+(\d{5})\s+([A-ZÀ-Ý][A-ZÀ-Ý' ]{2,40}?)(?:\s+[A-Z]{2})?(?=\s+\d{5}|\s{2,}|$|\n)/i);
  if (labeled && !/sede legale|codice intermediario/i.test(labeled[0])) {
    const street = once(labeled[1].split(/\s+(?=Cap\b|Codice\b|Sede\b)/i)[0]);
    if (capComune) return `${street}, ${capComune[1]} ${once(capComune[2])}`;
    return street;
  }
  const domicilio = flat.match(new RegExp(`\\bDomicilio\\s+(${via}\\s+[^\\n]{3,40}?\\d+[A-Za-z]?)\\s+(\\d{5})\\s+([A-ZÀ-Ý][A-ZÀ-Ý' ]{2,30})`, "i"));
  if (domicilio) return `${once(domicilio[1])}, ${domicilio[2]} ${once(domicilio[3])}`;
  const blob = flat.match(new RegExp(`(${via}\\s+[^\\d\\n]{2,50}?\\d{1,4})([A-ZÀ-Ý][A-Za-zÀ-ÿ']{2,24})(\\d{5})\\s*\\(([A-Z]{2})\\)`, "i"));
  if (blob && !/sede legale|sede operativa|valtorta|corso como|angelo rizzoli/i.test(blob[0])) {
    return `${blob[1].replace(/\s+/g, " ").trim()}, ${blob[3]} ${blob[2].trim()} (${blob[4]})`;
  }
  const senzaCivico = flat.match(new RegExp(`\\b(${via}\\s+[A-ZÀ-Ý][A-ZÀ-Ýa-zà-ÿ']{1,20}(?:\\s+[A-ZÀ-Ýa-zà-ÿ']{1,20}){0,4})\\s*[-.]?\\s*(\\d{5})\\s+([A-ZÀ-Ý][A-ZÀ-Ýa-zà-ÿ']{2,}(?:\\s+[A-ZÀ-Ý][A-ZÀ-Ýa-zà-ÿ']{2,}){0,3})(?:\\s*[-.]?\\s*([A-Za-z]{2}))?`, "i"));
  if (senzaCivico && !/sede legale|sede operativa|valtorta|corso como|angelo rizzoli/i.test(senzaCivico[0])) {
    const provincia = senzaCivico[4] ? ` (${senzaCivico[4].toLocaleUpperCase("it-IT")})` : "";
    return `${senzaCivico[1].replace(/\s+/g, " ").trim()}, ${senzaCivico[2]} ${senzaCivico[3].replace(/\s+/g, " ").trim()}${provincia}`;
  }
  return "";
}

function once(value: string) {
  const clean = value.replace(/\s+/g, " ").trim();
  const mid = Math.floor(clean.length / 2);
  const left = clean.slice(0, mid).trim();
  const right = clean.slice(mid).trim();
  return left.toLocaleUpperCase("it-IT") === right.toLocaleUpperCase("it-IT") ? left : clean;
}

export async function addressFromPdf(bytes: Uint8Array) {
  const read = await readPdf(bytes);
  return addressFromPolicyText(read.text);
}

function readLabeledFields(text: string): Partial<PolicyFields> {
  if (!text) return {};
  const flat = text.replace(/\u00a0/g, " ");
  const titolo = matchLine(flat, /(?:prodotto|garanzia principale)\s*[:\-]\s*(.+)/i);
  const ramo = matchLine(flat, /(?:ramo)\s*[:\-]\s*(.+)/i) ?? ramoFromHeading(flat);
  const prodottoLetto = productName(
    titolo ?? productFromPolizzaLabel(flat) ?? productFromMark(flat) ?? (ramo ? prodottoFromHeading(flat, ramo) : undefined) ?? ramo,
  );
  const imponibile = flat.match(
    /imponibile\s+€\s*([\d.]+,\d{2})\s+€\s*([\d.]+,\d{2})\s+€\s*([\d.]+,\d{2})\s+€\s*([\d.]+,\d{2})/i,
  );
  const imponibileSemplice = matchMoney(flat, /\bimponibile\s*[:\-]?\s*€?\s*([\d.]+,\d{2}|[\d,]+\.\d{2})/i);
  const frazionamento =
    matchFrazionamento(flat) ??
    asFrazionamento(flat.match(/frazionamento\s*[:\-]?\s*(annuale|semestrale|quadrimestrale|trimestrale|mensile)/i)?.[1] ?? "") ??
    asFrazionamento(flat.match(/pagamento\s+(annuale|semestrale|quadrimestrale|trimestrale|mensile)/i)?.[1] ?? "");
  const dovuto = flat.match(
    /importo\s+dovuto\s+([\d.]+,\d{2})\s+([\d.]+,\d{2})\s+([\d.]+,\d{2})\s+([\d.]+,\d{2})\s+([\d.]+,\d{2})/i,
  );
  const periodo = flat.match(
    /dalle\s+ore\s+24\s+del\s+(\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4})\s+alle\s+ore\s+24\s+del\s+(\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4})/i,
  );
  const quietanzaPeriodo = quietanzaPeriodoDates(flat);
  const ricorrenza =
    quietanzaPeriodo?.scadenza ??
    matchDate(flat, /ricorrenza\s+annuale[\s\S]{0,160}?\bnumero\s*[:\-]?\s*\d{5,}\s+(\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4})/i) ??
    matchDate(flat, /\bnumero\s*[:\-]?\s*\d{5,}\s+(\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4})/i);
  const scadenza =
    quietanzaPeriodo?.scadenza ??
    matchDate(flat, /scadenza(?:\s+copertura)[^\n]{0,90}?(\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4})/i) ??
    matchDate(flat, /scadenza(?:\s+annuale)?\s*[:\-]?\s*(\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4})/i) ??
    matchDate(flat, /fine\s+contratto:?[^\n]{0,80}?(\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4})/i) ??
    ricorrenza ??
    italianDateToIso(periodo?.[2]);
  const decorrenza =
    quietanzaPeriodo?.decorrenza ??
    matchDate(flat, /decorrenza\s*[:\-]?\s*(\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4})/i) ??
    matchDate(flat, /inizio\s+contratto:?[^\n]{0,80}?(\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4})/i) ??
    matchDate(flat, /decorrenza(?:\s+copertura)[^\n]{0,90}?(\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4})/i) ??
    italianDateToIso(periodo?.[1]);
  const prossimaScadenza =
    quietanzaPeriodo?.prossimaScadenza ??
    matchDate(
      flat,
      /(?:prossima\s+scadenza(?:\s+rata)?|prossima\s+rata|scadenza\s+prima\s+rata|scadenza\s+rata)\s*[:\-]?\s*(\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4})/i,
    ) ??
    italianDateToIso(periodo?.[2]) ??
    (frazionamento === "annuale" ? scadenza : undefined);
  return {
    compagnia: companyFromText(flat),
    ramo: ramo ?? ramoFromProduct(prodottoLetto),
    prodotto: prodottoLetto,
    tipoVeicolo: tipoVeicoloDalTesto(flat),
    targa: matchLine(flat, /targa(?:\s+veicolo)?\s*[:\-]?\s*([A-Z0-9]{5,10})/i)?.toUpperCase(),
    numeroPolizza:
      matchLine(flat, /(?:numero\s+polizza|n\.?\s*polizza|polizza\s+n\.?)\s*[:\-]?\s*([A-Z0-9][A-Z0-9\/\-.]{3,})/i) ??
      matchLine(flat, /\bnumero\s*[:\-]\s*([A-Z0-9][A-Z0-9\/\-.]{4,})(?=\s+\d{1,2}[\/.\-]|\s+imponibile|\s|$)/i) ??
      matchLine(flat, /\bpolizza\s+[a-zàèéìòù]+\s+([A-Z]{1,6}\d{4,})/i) ??
      matchLine(flat, /\bpolizza\s+n[°º.]?\s*(\d{5,})\b/i) ??
      matchLine(flat, /\bpolizza\s+(\d{6,})\b/i),
    contraente: contraenteDalTesto(flat),
    codiceFiscale:
      matchLine(
        flat,
        /cod(?:ice|\.)\s*fisc(?:ale|\.)?(?:\s*\/\s*p\.?\s*iva)?\s*[:\-]?\s*([A-Z]{6}\d{2}[A-Z]\d{2}[A-Z]\d{3}[A-Z])/i,
      )?.toUpperCase() ??
      matchLine(flat, /\bcf\s*\/\s*p\.?\s*iva\s*[:\-]?\s*([A-Z]{6}\d{2}[A-Z]\d{2}[A-Z]\d{3}[A-Z])/i)?.toUpperCase(),
    frazionamento,
    decorrenza,
    prossimaScadenza,
    scadenza,
    premioNettoRca: imponibile
      ? (parseItalianNumber(imponibile[1]) ?? undefined)
      : dovuto
        ? (parseItalianNumber(dovuto[1]) ?? undefined)
        : matchMoney(flat, /(?:premio\s+netto\s+rca|imponibile\s+rca|rca)\s*[:\-]?\s*€?\s*([\d.]+,\d{2}|[\d,]+\.\d{2})/i),
    premioNettoAccessorie: imponibile
      ? (parseItalianNumber(imponibile[2]) ?? undefined)
      : dovuto
        ? (parseItalianNumber(dovuto[2]) ?? undefined)
        : matchMoney(flat, /(?:altre\s+garanzie|garanzie\s+aggiuntive|accessori[ea])\s*[:\-]?\s*€?\s*([\d.]+,\d{2}|[\d,]+\.\d{2})/i),
    premioNetto: !imponibile && !dovuto ? imponibileSemplice : undefined,
    imposte: imponibile
      ? (parseItalianNumber(imponibile[4]) ?? undefined)
      : dovuto
        ? (parseItalianNumber(dovuto[4]) ?? undefined)
        : matchMoney(flat, /impost[ae]\s*[:\-]?\s*€?\s*([\d.]+,\d{2}|[\d,]+\.\d{2}|[\d.]+)/i),
    contributoSsn: imponibile
      ? (parseItalianNumber(imponibile[3]) ?? undefined)
      : dovuto
        ? (parseItalianNumber(dovuto[3]) ?? undefined)
        : matchMoney(flat, /(?:contributo\s+ssn|ssn)\s*[:\-]?\s*€?\s*([\d.]+,\d{2}|[\d,]+\.\d{2})/i),
    premioLordo: dovuto
      ? (parseItalianNumber(dovuto[5]) ?? undefined)
      : (matchMoney(flat, /totale\s+premio\s+lordo[\s\S]{0,40}?([\d.]+,\d{2})/i) ??
        matchMoney(flat, /premio\s+da\s+pagare\s+[eè]\s+([\d.]+,\d{2})/i) ??
        matchMoney(flat, /premio\s+lordo\s*[:\-]?\s*€?\s*([\d.]+,\d{2}|[\d,]+\.\d{2}|[\d.]+)/i) ??
        matchMoney(flat, /\btotale\s*[:\-]?\s*€?\s*([\d.]+,\d{2}|[\d,]+\.\d{2})/i) ??
        matchMoney(flat, /pagamento\s+(?:annuale|semestrale|quadrimestrale|trimestrale|mensile)[\s\S]{0,60}?€\s*([\d.]+,\d{2})/i)),
    dataIncasso: matchDate(flat, /data\s+di\s+incasso\s*[:\-]?\s*(\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4})/i),
    modalitaPagamento: asModalitaPagamento(flat.match(/modalit[aà]\s+di\s+pagamento\s*[:\-]?\s*([A-Za-zÀ-ÿ]+)/i)?.[1]),
    codiceAgenzia: matchLine(flat, /codice\s+agenzia\s*[:\-]?\s*(\d{2,6})\b/i),
    codiceSubagenzia: matchLine(flat, /codice\s+subagenzia\s*[:\-]?\s*(\d{1,6})\b/i),
    agenziaEmittente: matchLine(flat, /\bagenzia\s+([A-ZÀ-Ý][A-ZÀ-Ý0-9 ]{2,40})\b/i),
    indirizzoAgenzia: agencyAddressFromText(flat),
  };
}

function mancanoEssenziali(fields: Partial<PolicyFields>) {
  return !String(fields.compagnia || "").trim() || !String(fields.numeroPolizza || "").trim() || !String(fields.contraente || "").trim();
}

function pulisciRagioneCompagnia(value: string) {
  return value
    .replace(/\s+/g, " ")
    .replace(/\bS\.?\s*p\.?\s*A\.?\b/gi, "")
    .replace(/\bSociet[aà]\s+di\s+test\b/gi, "")
    .replace(/[–—|-]\s*.*$/, "")
    .replace(/[.,;:]+$/g, "")
    .trim();
}

function ragioneCompagniaPlausibile(value: string) {
  const clean = pulisciRagioneCompagnia(value);
  if (clean.length < 2 || clean.length > 80) return false;
  if (/^(impresa|agenzia|contraente|polizza|documento|ricevuta|servizio|informazioni|reclami|ivass|mediazione)\b/i.test(clean)) {
    return false;
  }
  if (/@|www\.|http|\d{5}/i.test(clean)) return false;
  return /[A-Za-zÀ-ÿ]{2,}/.test(clean);
}

const PREFISSO_NON_COMPAGNIA =
  /^(bonifico|contanti|assegno|carta|prepagata|pagamento|diretto|modalit[aà]|totale|imponibile|imposte|premio|ricevuta|documento|agenzia|contraente|spett\.?le|servizio|reclami)$/i;

function brandDaTestoAssicurazioni(raw: string) {
  const parts = raw
    .replace(/\s+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  while (parts.length && PREFISSO_NON_COMPAGNIA.test(parts[0] ?? "")) parts.shift();
  return pulisciRagioneCompagnia(parts.join(" "));
}

/** Compagnia da etichette, ragione sociale stampata o marchio in prodotto — senza elenco fisso di marche. */
function companyFromText(text: string) {
  const labeled =
    matchLine(text, /(?:compagnia|impresa\s+assicuratrice|impresa\s+di\s+assicurazione)\s*[:\-]\s*(.+)/i) ??
    matchLine(text, /all['’]impresa\s+assicuratrice\s*[:\-]\s*(.+)/i);
  if (labeled && ragioneCompagniaPlausibile(labeled)) return pulisciRagioneCompagnia(labeled);

  const prima = /prima\s+assicurazioni/i.test(text);
  const lakes = /great\s+lakes/i.test(text);
  if (prima && lakes) return "Prima Assicurazioni / Great Lakes";

  const unipol = /\bunipol\b/i.test(text);
  const unipolsai = /\bunipolsai\b/i.test(text);
  if (unipol && unipolsai) return "Unipol / UnipolSai";

  const spaHits = [
    ...text.matchAll(
      /\b([A-ZÀ-Ý][A-Za-zÀ-ÿ0-9'’]*(?:\s+[A-ZÀ-Ý][A-Za-zÀ-ÿ0-9'’]*){0,3})\s+Assicurazioni\s+S\.?\s*p\.?\s*A\.?/gi,
    ),
  ];
  const daSpa: string[] = [];
  for (const hit of spaHits) {
    const brand = brandDaTestoAssicurazioni(hit[1] ?? "");
    if (!ragioneCompagniaPlausibile(brand)) continue;
    if (!daSpa.some((item) => item.toLowerCase() === brand.toLowerCase())) daSpa.push(brand);
  }
  if (daSpa.length) {
    const logo = daSpa.find((brand) => {
      const escaped = brand.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return new RegExp(`(?:^|\\n)\\s*${escaped}\\s*(?:\\n|$)`, "i").test(text);
    });
    return logo || daSpa.sort((a, b) => a.split(/\s+/).length - b.split(/\s+/).length)[0];
  }

  const insuranceSe = text.match(
    /\b([A-ZÀ-Ý][A-Za-zÀ-ÿ0-9'’]*(?:\s+[A-ZÀ-Ý][A-Za-zÀ-ÿ0-9'’]*){0,3})\s+(?:Insurance|Assicurazioni)\s+(?:SE|S\.?\s*p\.?\s*A\.?|Ltd\.?)/i,
  );
  if (insuranceSe?.[1]) {
    const brand = brandDaTestoAssicurazioni(insuranceSe[1]);
    if (ragioneCompagniaPlausibile(brand)) return brand;
  }

  const fromProduct = text.match(/\bpolizza\s*[:\-]\s*([A-ZÀ-Ý][A-ZÀ-Ý0-9]{1,20})\b/);
  const brand = fromProduct?.[1];
  if (brand && new RegExp(`(?:^|\\n)\\s*${brand.replace(/[.*+?^${}()|[\\]\\]/g, "\\$&")}\\s*(?:\\n|$)`, "i").test(text)) {
    return brand.charAt(0) + brand.slice(1).toLowerCase();
  }

  return undefined;
}

function tipoVeicoloDalTesto(text: string): string | undefined {
  const labeled = matchLine(
    text,
    /tipo\s+(?:di\s+)?veicolo\s*[:\-]?\s*(autovettur[ae]|motocicl[oi]|ciclomotor[ei]|motoveicol[oi]|autobus|autocarri?|macchin[ae]\s+agricol\w*|carrell[oi]|natant[ei]|cicl[oi]|ciclomotori)/i,
  );
  if (labeled) return normalizzaTipoVeicolo(labeled);
  const free = text.match(
    /\b(autovettur[ae]|motocicl[oi]|ciclomotor[ei]|motoveicol[oi]|autobus|autocarri?|macchin[ae]\s+agricol\w*|carrell[oi]|natant[ei])\b/i,
  );
  return free?.[1] ? normalizzaTipoVeicolo(free[1]) : undefined;
}

/** Normalizza etichette veicolo per matchare le righe tabella (Autovettura, Motociclo…). */
export function normalizzaTipoVeicolo(value: string | undefined | null): string | undefined {
  if (!value) return undefined;
  const raw = value.replace(/\s+/g, " ").trim();
  if (!raw) return undefined;
  const folded = raw
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase("it-IT");
  if (/autovettur|automobile|autoveicol/.test(folded)) return "Autovettura";
  if (/ciclomotor/.test(folded)) return "Ciclomotore";
  if (/motocicl|scooter|moto\b/.test(folded) && !/motoveicol/.test(folded)) return "Motociclo";
  if (/motoveicol|moto-carrozzett|motocarrozzett/.test(folded)) return "Motoveicolo";
  if (/autobus/.test(folded)) return "Autobus";
  if (/autocar/.test(folded)) return "Autocarro";
  if (/agricol/.test(folded)) return "Macchina agricola";
  if (/carrell/.test(folded)) return "Carrello";
  if (/natant|imbarcaz|motoscaf|diporto/.test(folded)) return "Natante";
  if (/cicl[oi]\b/.test(folded)) return "Ciclo";
  return raw.replace(/\b\w/g, (c) => c.toLocaleUpperCase("it-IT"));
}

function ramoFromHeading(text: string) {
  if (/\bpolizz[ae]\s+auto\b/i.test(text)) return "Auto";
  if (/assicurazione per le autovetture|tipo di veicolo\s+autovettura/i.test(text)) return "Auto";
  return undefined;
}

function ramoFromProduct(prodotto: string | undefined) {
  if (!prodotto) return undefined;
  if (/\bcasa\b/i.test(prodotto)) return "Casa";
  if (/\bauto|rca\b/i.test(prodotto)) return "Auto";
  return undefined;
}

function productFromMark(text: string) {
  if (/\bautofit\b/i.test(text) || /\bafit_/i.test(text)) return "Autofit";
  if (/\bquixa\b/i.test(text) && /\bsmart\s+casa\b/i.test(text)) return "Quixa Smart Casa";
  if (/\ballianz\s+ultra\b/i.test(text) && /\bcasa\b/i.test(text) && /\bpatrimonio\b/i.test(text)) {
    return "Allianz Ultra Casa e Patrimonio";
  }
  return undefined;
}

function productFromPolizzaLabel(text: string) {
  const found = text.match(/\bpolizza\s*[:\-]\s*([^\n]+)/i);
  if (!found) return undefined;
  let nome = found[1].replace(/\s+/g, " ").trim();
  if (!nome) return undefined;
  // Solo numero polizza, non nome prodotto.
  if (/^[A-Z0-9][A-Z0-9/.\-]{3,}$/i.test(nome) && /\d/.test(nome) && !/[A-Za-zÀ-ÿ]{3,}/.test(nome.replace(/[0-9/.\-]/g, ""))) {
    return undefined;
  }
  const dopo = text.slice((found.index ?? 0) + found[0].length).match(/^\s*\n([A-Za-zÀ-ÿ][^\n]{0,60})/);
  const continua = dopo?.[1]?.replace(/\s+/g, " ").trim() ?? "";
  if (
    continua &&
    !/^(ricorrenza|numero|periodo|frazionamento|data|imponibile|premio|agenzia|codice|contraente|totale|imposte)/i.test(continua) &&
    !/^\d/.test(continua) &&
    (/\b(e|ed|di|del|della|dello|dei|delle)\s*$/i.test(nome) || nome.split(/\s+/).length <= 5)
  ) {
    nome = `${nome} ${continua}`;
  }
  return productName(nome);
}

function italianDateToIso(value: string | undefined) {
  if (!value) return undefined;
  return matchDate(value, /^(\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4})$/);
}

/** Quietanza con periodo di riferimento + ricorrenza annuale (qualsiasi compagnia). */
function quietanzaPeriodoDates(text: string) {
  if (!/periodo\s+di\s+riferimento/i.test(text) && !/ricorrenza\s+annuale/i.test(text)) return null;
  const periodo = text.match(
    /periodo\s+di\s+riferimento[\s\S]{0,120}?dalle\s+ore\s+24\s+del\s+(\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4})\s+alle\s+ore\s+24\s+del\s+(\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4})/i,
  ) ?? text.match(
    /dalle\s+ore\s+24\s+del\s+(\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4})\s+alle\s+ore\s+24\s+del\s+(\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4})/i,
  );
  const annua =
    matchDate(text, /ricorrenza\s+annuale\s*[:\-]?\s*(\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4})/i) ??
    matchDate(text, /ricorrenza\s+annuale[\s\S]{0,160}?\bnumero\s*[:\-]?\s*\d{5,}\s+(\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4})/i) ??
    matchDate(text, /ricorrenza\s+annuale[\s\S]{0,80}?(\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4})/i);
  if (!periodo && !annua) return null;
  return {
    decorrenza: italianDateToIso(periodo?.[1]),
    prossimaScadenza: italianDateToIso(periodo?.[2]),
    scadenza: annua,
  };
}

function applyQuietanzaPeriodoDates(fields: Partial<PolicyFields>, text: string) {
  const dates = quietanzaPeriodoDates(text);
  if (!dates) return fields;
  if (dates.decorrenza) fields.decorrenza = dates.decorrenza;
  if (dates.prossimaScadenza) fields.prossimaScadenza = dates.prossimaScadenza;
  if (dates.scadenza) fields.scadenza = dates.scadenza;
  return fields;
}

function agencyAddressFromText(text: string) {
  const blocco = text.match(
    /\bagenzia\s+[^\n]+\n\s*((?:via|viale|corso|piazza|piazzale|largo)\s+[^\n]{3,80})\n\s*(\d{5})\s+([A-ZÀ-Ý][A-ZÀ-Ýa-zà-ÿ' ]{1,40}?)\s*\(([A-Z]{2})\)/i,
  );
  if (!blocco) return undefined;
  return `${blocco[1].replace(/\s+/g, " ").trim()}, ${blocco[2]} ${blocco[3].replace(/\s+/g, " ").trim()} (${blocco[4].toLocaleUpperCase("it-IT")})`;
}

function applyCommercialProduct(fields: PolicyFields, text: string): PolicyFields {
  const mark = productFromMark(text);
  if (!mark) return fields;
  const current = fields.prodotto.trim();
  const prodotto = !current || nameIsPieceOf(current, mark) ? mark : current;
  const ramo = labeledRamo(text) ? fields.ramo.trim() : ramoFromCover(fields.ramo, mark);
  if (prodotto === current && ramo === fields.ramo.trim()) return fields;
  return { ...fields, prodotto, ramo };
}

function labeledRamo(text: string) {
  return /(?:^|\n)\s*ramo\s*[:\-]/i.test(text);
}

function ramoFromCover(current: string, mark: string) {
  const value = current.trim();
  if (value && !/^incendio\b/i.test(value)) return value;
  if (/\bcasa\b/i.test(mark)) return "Casa";
  return value;
}

function nameIsPieceOf(current: string, mark: string) {
  const fold = (value: string) =>
    value.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").split(/\s+/).filter(Boolean);
  const left = fold(current);
  const right = fold(mark);
  return left.length > 0 && left.length < right.length && left.every((token) => right.includes(token));
}

const GENERE_DOCUMENTO = new Set(["simplo", "certificato", "quietanza", "ricevuta", "scheda"]);

function productName(value: string | undefined) {
  if (!value) return undefined;
  const parts = value.trim().split(/\s+/).filter(Boolean);
  while (parts.length > 1 && GENERE_DOCUMENTO.has(parts[0].toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""))) {
    parts.shift();
  }
  return prodottoDaCampagna(parts.join(" ")) || undefined;
}

function prodottoFromHeading(text: string, ramo: string) {
  if (ramo === "Auto" && (/responsabilit[àa]\s+civile/i.test(text) || /\brca\b/i.test(text))) return "RCA Auto";
  if (ramo === "Auto") return "Auto";
  return undefined;
}

const PAROLA_RUOLO =
  /^(?:proprietari[oa]|locatari[oa]|conducente|abituale|assicurat[oa]|intestatari[oa]|contraente|oppure|o|e|ed)$/i;

function parolaRuolo(word: string) {
  return PAROLA_RUOLO.test(word.replace(/[.,:;]+$/g, ""));
}

function eSoloRuolo(value: string) {
  const words = value.trim().split(/[\s/]+/).filter(Boolean);
  return words.length > 0 && words.every((word) => parolaRuolo(word));
}

/** Toglie intestazioni di colonna tipo «Proprietario o Locatario» lasciando solo il nominativo. */
export function pulisciContraente(value: string) {
  const words = value
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[;,.]+$/g, "")
    .split(/[\s/]+/)
    .filter(Boolean);
  while (words.length && parolaRuolo(words[0])) words.shift();
  while (words.length && parolaRuolo(words[words.length - 1] ?? "")) words.pop();
  if (!words.length || words.every((word) => parolaRuolo(word))) return "";
  return words.join(" ");
}

function nomeNonRuolo(value: string | undefined) {
  if (!value) return undefined;
  const clean = pulisciContraente(value);
  if (!clean || !sembraNome(clean)) return undefined;
  return clean;
}

function sembraNome(value: string) {
  const clean = pulisciContraente(value);
  if (!clean || eSoloRuolo(clean) || /[;:]/.test(clean)) return false;
  const words = clean.split(/\s+/);
  if (words.length > 8) return false;
  if (words.some((word) => /^(?:risiede|maggiorenne|dichiara|stipulato|nato|residente|abitualmente)$/i.test(word))) return false;
  return /^[A-ZÀ-Ý0-9]/.test(words[0] ?? "");
}

function colonneSoggetti(flat: string) {
  const header = flat.match(/\bcontraente\s+([^\n]+)/i)?.[1] ?? "";
  const roles =
    header.match(/proprietario\s+o\s+locatario|locatario\s+o\s+proprietario|conducente(?:\s+abituale)?|proprietario|locatario/gi) ??
    [];
  return 1 + roles.length;
}

function primaColonna(line: string, columns: number) {
  const tokens = line.trim().split(/\s+/).filter(Boolean);
  if (columns < 2 || tokens.length < columns) return tokens.join(" ");
  const size = Math.floor(tokens.length / columns);
  return size > 0 ? tokens.slice(0, size).join(" ") : tokens.join(" ");
}

function nomeNellaColonnaContraente(flat: string) {
  const columns = colonneSoggetti(flat);
  if (columns < 2) return undefined;
  const line = flat.match(/nome\s*\/\s*denominazione\s+([^\n]+)/i)?.[1] ?? flat.match(/\bNome\s+([^\n]+)/i)?.[1];
  if (!line) return undefined;
  const name = primaColonna(line, columns);
  return name && sembraNome(name) ? name : undefined;
}

function contraenteDalTesto(flat: string) {
  const inColonna = nomeNellaColonnaContraente(flat);
  if (inColonna) return inColonna;
  const labeled = matchLine(flat, /contraente\s*[:\-]\s*(.+)/i);
  if (labeled && sembraNome(labeled)) return labeled;
  const beside = matchLine(
    flat,
    /contraente(?:\s*\/\s*assicurato)?\s+([A-ZÀ-Ý']+(?:\s+[A-ZÀ-Ý']+){0,5})(?=\s+cod\b|\s+domicilio|\s+polizza|\s+partita|\n|$)/i,
  );
  if (beside && sembraNome(beside)) return beside;
  const named = matchLine(flat, /nome\s*\/\s*denominazione\s+([A-ZÀ-Ý']+(?:\s+[A-ZÀ-Ý']+){0,5})/i);
  if (named && sembraNome(named)) return named;
  const after = personAfterNome(flat);
  return after && sembraNome(after) ? after : undefined;
}

function personAfterNome(text: string) {
  const found = text.match(/\bNome\s+([A-ZÀ-Ý][a-zà-ÿ']+(?:\s+[A-ZÀ-Ý][a-zà-ÿ']+){0,5})/);
  if (!found) return undefined;
  const words = found[1].trim().split(/\s+/);
  for (let size = 1; size <= 3; size += 1) {
    if (words.length < size * 2) break;
    const head = words.slice(0, size).join(" ");
    if (head === words.slice(size, size * 2).join(" ")) return head;
  }
  return words.slice(0, 3).join(" ");
}

function matchFrazionamento(text: string) {
  const found = text.match(/frazionamento\s*[:\-]?\s*([a-zàèéìòù]+)/i)?.[1];
  return found ? asFrazionamento(found) : undefined;
}

function matchLine(text: string, pattern: RegExp) {
  const found = text.match(pattern)?.[1]?.trim();
  if (!found) return undefined;
  return found.split(/\s{2,}|\n/)[0]?.trim();
}

function matchDate(text: string, pattern: RegExp) {
  const found = text.match(pattern)?.[1];
  if (!found) return undefined;
  const parts = found.split(/[\/.\-]/).map((part) => Number(part));
  if (parts.length !== 3 || parts.some((part) => !Number.isFinite(part))) return undefined;
  let [day, month, year] = parts;
  if (year < 100) year += 2000;
  if (month < 1 || month > 12 || day < 1 || day > 31) return undefined;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function matchMoney(text: string, pattern: RegExp) {
  const found = text.match(pattern)?.[1];
  if (!found) return undefined;
  return parseItalianNumber(found) ?? undefined;
}

export function hasReadablePolicy(text: string) {
  return scoreFields(readLabeledFields(text)) >= 5;
}

export function policyDraftScore(draft: Pick<
  PolicyDraft,
  "compagnia" | "prodotto" | "ramo" | "numeroPolizza" | "contraente" | "decorrenza" | "scadenza" | "premioLordo" | "premioNettoRca"
>) {
  return scoreFields(draft);
}

function scoreFields(fields: Partial<PolicyFields>) {
  return [
    fields.compagnia,
    fields.prodotto || fields.ramo,
    fields.numeroPolizza,
    fields.contraente,
    fields.decorrenza,
    fields.scadenza,
    fields.premioLordo || fields.premioNettoRca,
  ].filter((value) => value !== undefined && value !== "" && value !== 0).length;
}

function simulateFields(fileName: string): PolicyFields {
  const hash = hashString(fileName || "polizza");
  const sample = SAMPLES[hash % SAMPLES.length];
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Rome",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const [year, month] = today.split("-");
  const decorrenza = `${year}-${month}-01`;
  const premioNettoRca = roundMoney(120 + (hash % 400) + ((hash >>> 8) % 100) / 100);
  const premioNettoAccessorie = roundMoney(premioNettoRca * 0.4);
  const imposte = roundMoney((premioNettoRca + premioNettoAccessorie) * 0.135);
  const contributoSsn = roundMoney(premioNettoRca * 0.105);
  return {
    compagnia: sample.compagnia,
    ramo: sample.ramo,
    prodotto: sample.prodotto,
    tipoVeicolo: sample.ramo === "Auto" ? "Autovettura" : "",
    targa: sample.ramo === "Auto" ? "AB123CD" : "",
    numeroPolizza: `${year.slice(2)}${String((hash % 900000) + 100000)}`,
    contraente: sample.contraente,
    codiceFiscale: sample.codiceFiscale,
    frazionamento: "annuale",
    decorrenza,
    prossimaScadenza: addOneYear(decorrenza),
    scadenza: addOneYear(decorrenza),
    premioNetto: roundMoney(premioNettoRca + premioNettoAccessorie),
    premioNettoRca,
    premioNettoAccessorie,
    imposte,
    contributoSsn,
    premioLordo: roundMoney(premioNettoRca + premioNettoAccessorie + imposte + contributoSsn),
    codiceRamo: "",
    modalitaPagamento: "",
    dataIncasso: "",
    codiceAgenzia: "",
    codiceSubagenzia: "",
    codiceModelloCga: "",
    decorrenzaOriginaria: "",
    agenziaEmittente: "",
    indirizzoAgenzia: "",
    importoRata: 0,
    note: "",
  };
}

function mergeFields(base: PolicyFields, extra: Partial<PolicyFields>): PolicyFields {
  const next = { ...base };
  (Object.keys(extra) as (keyof PolicyFields)[]).forEach((key) => {
    const value = extra[key];
    if (typeof value === "number" && Number.isFinite(value) && value !== 0) {
      next[key] = value as never;
    } else if (typeof value === "string" && value.trim()) {
      next[key] = value.trim() as never;
    }
  });
  return next;
}

function combineExtracted(primary: Partial<PolicyFields> | null, secondary: Partial<PolicyFields>): PolicyFields {
  const blank: PolicyFields = emptyFields();
  return mergeFields(mergeFields(blank, secondary), primary ?? {});
}

function emptyFields(): PolicyFields {
  return {
    compagnia: "",
    ramo: "",
    prodotto: "",
    tipoVeicolo: "",
    targa: "",
    numeroPolizza: "",
    contraente: "",
    codiceFiscale: "",
    frazionamento: "",
    decorrenza: "",
    prossimaScadenza: "",
    scadenza: "",
    premioNetto: 0,
    premioNettoRca: 0,
    premioNettoAccessorie: 0,
    imposte: 0,
    contributoSsn: 0,
    premioLordo: 0,
    codiceRamo: "",
    modalitaPagamento: "",
    dataIncasso: "",
    codiceAgenzia: "",
    codiceSubagenzia: "",
    codiceModelloCga: "",
    decorrenzaOriginaria: "",
    agenziaEmittente: "",
    indirizzoAgenzia: "",
    importoRata: 0,
    note: "",
  };
}

function onlyExtractedFields(fields: Partial<PolicyFields>): PolicyFields {
  const next = {
    ...emptyFields(),
    ...Object.fromEntries(
      Object.entries(fields).filter(([, value]) => value !== undefined && value !== ""),
    ),
  } as PolicyFields;
  if (!next.premioNetto) {
    next.premioNetto = roundMoney(next.premioNettoRca + next.premioNettoAccessorie);
  }
  return next;
}

const POLICY_SCHEMA = {
  type: "object",
  properties: {
    compagnia: { type: "string" },
    ramo: { type: "string" },
    prodotto: { type: "string" },
    tipoVeicolo: { type: "string" },
    targa: { type: "string" },
    numeroPolizza: { type: "string" },
    contraente: { type: "string" },
    codiceFiscale: { type: "string" },
    frazionamento: { type: "string" },
    decorrenza: { type: "string" },
    prossimaScadenza: { type: "string" },
    scadenza: { type: "string" },
    premioNetto: { type: "number" },
    premioNettoRca: { type: "number" },
    premioNettoAccessorie: { type: "number" },
    imposte: { type: "number" },
    contributoSsn: { type: "number" },
    premioLordo: { type: "number" },
    codiceRamo: { type: "string" },
    modalitaPagamento: { type: "string" },
    dataIncasso: { type: "string" },
    codiceAgenzia: { type: "string" },
    codiceSubagenzia: { type: "string" },
    codiceModelloCga: { type: "string" },
    decorrenzaOriginaria: { type: "string" },
    agenziaEmittente: { type: "string" },
    indirizzoAgenzia: { type: "string" },
    importoRata: { type: "number" },
  },
  required: [
    "compagnia",
    "ramo",
    "prodotto",
    "tipoVeicolo",
    "targa",
    "numeroPolizza",
    "contraente",
    "codiceFiscale",
    "frazionamento",
    "decorrenza",
    "prossimaScadenza",
    "scadenza",
    "premioNetto",
    "premioNettoRca",
    "premioNettoAccessorie",
    "imposte",
    "contributoSsn",
    "premioLordo",
    "codiceRamo",
    "modalitaPagamento",
    "dataIncasso",
    "codiceAgenzia",
    "codiceSubagenzia",
    "codiceModelloCga",
    "decorrenzaOriginaria",
    "agenziaEmittente",
    "indirizzoAgenzia",
    "importoRata",
  ],
};

async function askGemini(
  pdfBase64: string,
  text: string,
  mimeType: string,
): Promise<{ fields: Partial<PolicyFields> | null; model?: string; error?: string }> {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  if (!apiKey) return { fields: null };

  const preferred = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  const prompt = extractionPrompt(text);
  const visionModels = geminiModels(preferred);
  const models = geminiModels(preferred);
  const input: Array<Record<string, unknown>> = [{ type: "text", text: prompt }];
  if (pdfBase64) {
    input.push({
      type: "document",
      mime_type: "application/pdf",
      data: pdfBase64,
    });
  }

  let lastStatus = 0;
  try {
    if (pdfBase64) {
      let visual: { fields: Partial<PolicyFields>; model?: string } | null = null;
      for (let i = 0; i < visionModels.length; i += 1) {
        const model = visionModels[i];
        const seen = await requestGeminiPdf(apiKey, model, prompt, pdfBase64, mimeType);
        if (seen.stop) {
          return {
            fields: null,
            error:
              seen.status === 429
                ? "Gemini ha esaurito la quota di oggi. La lettura del PDF riprende quando il limite si rinnova."
                : seen.status === 503
                  ? "Gemini è sovraccarico. Riprova tra poco. I campi letti dal testo del PDF restano compilati."
                  : seen.status === 403
                    ? "Questa chiave blocca l'API Gemini. In Credenziali Google aggiungi Generative Language API tra le API consentite, oppure togli la restrizione della chiave, poi riprova tra un minuto."
                    : "Gemini non ha accettato la chiave API.",
          };
        }
        if (seen.fields && scoreFields(seen.fields) >= 5) return { fields: seen.fields, model: seen.model };
        if (seen.fields && scoreFields(seen.fields) > 0) {
          visual = { fields: seen.fields, model: seen.model };
        }
        lastStatus = rememberStatus(lastStatus, seen.status);
        // Un risultato parziale o un errore non di disponibilità: non concatenare un secondo modello.
        const riprova = seen.status === 404 || seen.status === 503;
        if (visual || !riprova || i === visionModels.length - 1) break;
      }
      if (visual) return { fields: visual.fields, model: visual.model };
    }

    for (let i = 0; i < models.length; i += 1) {
      const model = models[i];
      const result = await requestGemini(apiKey, model, input);
      if (result.fields) return { fields: result.fields, model: result.model };
      if (result.stop) {
        return {
          fields: null,
          error:
            result.status === 429
              ? "Gemini ha esaurito la quota di oggi. La lettura del PDF riprende quando il limite si rinnova."
              : result.status === 403
                ? "Questa chiave blocca l'API Gemini. In Credenziali Google aggiungi Generative Language API tra le API consentite, oppure togli la restrizione della chiave, poi riprova tra un minuto."
                : result.status === 401
                  ? "Gemini non ha accettato la chiave API."
                  : `Gemini non ha letto il PDF (${result.status ?? "errore"}).`,
        };
      }
      lastStatus = rememberStatus(lastStatus, result.status);
      const riprova = result.status === 404 || result.status === 503;
      if (!riprova || i === models.length - 1) break;
    }

    if (lastStatus === 401 || lastStatus === 403) {
      return { fields: null, error: "Gemini non ha accettato la chiave API." };
    }
    if (lastStatus === 429) {
      return { fields: null, error: "Gemini ha esaurito la quota di oggi. La lettura del PDF riprende quando il limite si rinnova." };
    }
    if (lastStatus === 503) {
      return { fields: null, error: "Gemini è sovraccarico. Riprova tra poco." };
    }
    return { fields: null, error: `Gemini non ha letto il PDF (${lastStatus || "errore di rete"}).` };
  } catch {
    return { fields: null, error: "Gemini non è raggiungibile." };
  }
}

function rememberStatus(current: number, next?: number) {
  if (!next) return current;
  if (next === 503 || next === 429) return next;
  if (current === 503 || current === 429) return current;
  return next;
}

async function requestGeminiPdf(
  apiKey: string,
  model: string,
  prompt: string,
  pdfBase64: string,
  mimeType: string,
): Promise<{ fields: Partial<PolicyFields> | null; model?: string; status: number; stop: boolean }> {
  for (const withSchema of [true, false]) {
    const generationConfig: Record<string, unknown> = {
      temperature: 0,
      responseMimeType: "application/json",
    };
    if (withSchema) generationConfig.responseSchema = POLICY_SCHEMA;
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
          signal: AbortSignal.timeout(35_000),
          body: JSON.stringify({
            contents: [
              {
                role: "user",
                parts: [
                  { text: prompt },
                  {
                    inlineData: {
                      data: pdfBase64,
                      mimeType,
                    },
                  },
                ],
              },
            ],
            generationConfig,
          }),
        },
      );
    } catch {
      return { fields: null, status: 503, stop: false as const };
    }
    if (response.ok) {
      const payload = (await response.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const raw =
        payload.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("\n") ?? "";
      const fields = raw ? parseModelJson(raw) : null;
      if (fields) return { fields, model, status: 200, stop: false as const };
      if (withSchema) continue;
      return { fields: null, model, status: 200, stop: false as const };
    }

    const detail = await response.text();
    console.error(`Gemini PDF ${model} ${response.status}: ${detail.slice(0, 300)}`);
    if (response.status === 400 && withSchema) continue;
    const missing = response.status === 404 || /not found|not supported|no longer available/i.test(detail);
    const disabled = response.status === 403 && /SERVICE_DISABLED|has not been used|are blocked|PERMISSION_DENIED/i.test(detail);
    if (disabled || response.status === 429) return { fields: null, status: response.status, stop: true as const };
    if (response.status === 503) return { fields: null, status: response.status, stop: false as const };
    if (missing) return { fields: null, status: response.status, stop: false as const };
    return {
      fields: null,
      model,
      status: response.status,
      stop: response.status === 401 || response.status === 403,
    };
  }
  return { fields: null, status: 400, stop: false as const };
}

async function requestGemini(apiKey: string, model: string, input: Array<Record<string, unknown>>) {
  const parts = input.map((item) => {
    if (item.type === "text") return { text: item.text };
    const mimeType = typeof item.mime_type === "string" ? item.mime_type : "application/pdf";
    const data = typeof item.data === "string" ? item.data : "";
    return { inlineData: { mimeType, data } };
  });
  for (const withSchema of [true, false]) {
    const generationConfig: Record<string, unknown> = {
      temperature: 0,
      responseMimeType: "application/json",
    };
    if (withSchema) generationConfig.responseSchema = POLICY_SCHEMA;
    let response: Response;
    try {
      response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
          signal: AbortSignal.timeout(35_000),
          body: JSON.stringify({
            contents: [{ role: "user", parts }],
            generationConfig,
          }),
        },
      );
    } catch {
      return { fields: null, status: 503, stop: false as const };
    }
    if (response.ok) {
      const payload = (await response.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const raw = payload.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("\n") ?? "";
      return { fields: raw ? parseModelJson(raw) : null, model, status: 200, stop: false as const };
    }
    const detail = await response.text();
    console.error(`Gemini ${model} ${response.status}: ${detail.slice(0, 300)}`);
    if (response.status === 400 && withSchema) continue;
    const missing = response.status === 404 || /not found|no longer available|not supported/i.test(detail);
    const busy = response.status === 503 || response.status === 429;
    if (missing || busy) return { fields: null, status: response.status, stop: false as const };
    return {
      fields: null,
      model,
      status: response.status,
      stop: response.status === 401 || response.status === 403,
    };
  }
  return { fields: null, status: 400, stop: false as const };
}

async function askOpenAI(apiKey: string, text: string) {
  try {
    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        temperature: 0,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content: "Estrai i dati di una polizza assicurativa già emessa. Rispondi solo con JSON.",
          },
          { role: "user", content: extractionPrompt(text) },
        ],
      }),
    });
    if (!response.ok) return null;
    const payload = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const raw = payload.choices?.[0]?.message?.content;
    return raw ? parseModelJson(raw) : null;
  } catch {
    return null;
  }
}

function extractionPrompt(text: string) {
  return [
    "Leggi il PDF della polizza assicurativa italiana già emessa e copia solo i valori stampati. Non inventare, non arrotondare e non spostare una cifra da una voce a un'altra.",
    "compagnia: qualsiasi marca o ragione sociale dell'impresa stampata sul PDF (logo, intestazione, piè di pagina, «… Assicurazioni S.p.A.»). Non limitarti a marche note. Se marchio commerciale e impresa di rischio sono diversi, uniscili con ' / ' (esempio: Prima Assicurazioni / Great Lakes). Non copiare il nome dell'agenzia al posto della compagnia.",
    "ramo: solo se il documento stampa una riga Ramo. Se la quietanza scrive anche il sottoramo, tienilo, per esempio Incendio / Fabbricati. Non dedurre Incendio da una garanzia che cita l'incendio, per esempio il ripristino dell'abitabilità dopo incendio. Se la riga Ramo manca e in copertina c'è Casa, il ramo è Casa.",
    "prodotto: nome commerciale del prodotto stampato, distinto dal tipo di documento. Simplo, certificato, quietanza e scheda non fanno parte del nome. La riga «Polizza: …» è il prodotto (anche se spezzata su due righe). Su un'auto senza nome commerciale è RCA Auto, non la targa.",
    "tipoVeicolo: SOLO per RCA/Auto. Copia la categoria stampata (Tipo di veicolo / Settore / Uso), es. Autovettura, Motociclo, Ciclomotore, Autocarro, Autobus, Macchina agricola, Natante. Non inventare. Se non è un veicolo o non è stampato, stringa vuota.",
    "targa: solo la targa, senza la parola Targa. Se non è un veicolo, stringa vuota.",
    "numeroPolizza: su Unipol lascia il numero intero con le barre, per esempio 1/42118/48/197594499. Non tenere solo l'ultimo blocco.",
    "contraente: nome e cognome oppure ragione sociale della sola colonna Contraente. Se accanto ci sono Proprietario o Locatario, Proprietario o Conducente, quelle sono altre persone: non copiare quelle parole e non unire il loro nome a quello del contraente. codiceFiscale: il codice fiscale o la partita IVA della colonna Contraente, senza spazi.",
    "frazionamento: uno tra annuale, semestrale, quadrimestrale, trimestrale, mensile.",
    "decorrenza: effetto della copertura o, in quietanza, decorrenza della rata. prossimaScadenza: scadenza della rata in quietanza. scadenza: su un contratto è la scadenza annuale; su una quietanza è la scadenza annuale o la ricorrenza annuale, anche se cade dopo più anni. Date in YYYY-MM-DD.",
    "Se compare «Periodo di riferimento dalle ore 24 del … alle ore 24 del …», quello dà decorrenza e prossimaScadenza. La data di «Ricorrenza annuale» è scadenza (scadenza annua). Vale per qualunque compagnia. Non invertirle.",
    "premioNetto: imponibile complessivo, senza imposte. Se il ramo è Auto o RCA, premioNettoRca è la sola RCA e premioNettoAccessorie sono le altre garanzie. Se il ramo non è Auto, lascia a zero i due imponibili separati e compila premioNetto. imposte: imposte, senza il contributo SSN. contributoSsn: solo se il ramo è Auto. premioLordo: totale stampato, non una somma ricalcolata.",
    "Nel contratto Prima Assicurazioni queste voci sono distinte: targa, imponibile RCA, imponibile delle altre garanzie, frazionamento, prossima rata, scadenza annuale e premio lordo. Copiale solo se sono scritte nel PDF.",
    "Su una quietanza, anche semestrale Allianz, leggi anche i codici stampati in intestazione.",
    "codiceRamo: stringa vuota. Non copiare il codice interno della compagnia, per esempio il blocco del numero Unipol. codiceAgenzia: codice agenzia, per esempio 672. codiceSubagenzia: codice subagenzia o collaboratore, per esempio 34.",
    "codiceModelloCga: il codice stampato all'inizio delle condizioni di assicurazione, vicino all'edizione, per esempio Modello SI/07265/000/00000/C oppure AFIT_CDA_2601. Copialo com'è. Se non è stampato, stringa vuota. Non costruirlo dal nome del prodotto.",
    "decorrenzaOriginaria: la data di edizione o di inizio validità delle condizioni di assicurazione, per esempio Ed. 15/01/2024. Non è la decorrenza della copertura e non è la decorrenza di una quietanza. In YYYY-MM-DD. Se non è stampata, stringa vuota.",
    "agenziaEmittente: denominazione dell'agenzia o dell'intermediario che ha emesso il documento, per esempio Agenzia Allianz Cosenza. Non è la compagnia da sola e non è il contraente. indirizzoAgenzia: via della sede di quell'agenzia stampata sul documento, per esempio Via Angelo De Fiore. Non copiare l'indirizzo del contraente. Se non sono visibili, stringhe vuote.",
    "modalitaPagamento: solo se su questa quietanza, o sulla sua contabile, è scritta la modalità. Bonifico, contanti, assegno, carta, carta prepagata, oppure le parole «pagamento diretto». BONIFICO è bonifico. La frase «il pagamento del premio è stato effettuato» dice solo che è pagata: non è pagamento diretto e non è un'altra modalità. Non dedurre la modalità dal timbro, dalla compagnia o da un'altra quietanza. Se non è scritta, stringa vuota.",
    "importoRata: totale lordo della rata da incassare adesso. Se la quietanza stampa sia la rata sia il premio annuo, premioNetto e imposte sono quelli della rata, importoRata è il lordo della rata e premioLordo è il premio annuo. Se è stampato solo l'importo della rata, metti quello sia in premioLordo sia in importoRata.",
    "Se il PDF è una scansione o una fotocopia, non c'è testo selezionabile: leggi le pagine come immagini. Trascrivi anche scritte a mano, timbri e contabili allegate.",
    "Su una quietanza Unipol o UnipolSai: compagnia è Unipol / UnipolSai se compaiono entrambi i marchi. codiceAgenzia e codiceSubagenzia sono i codici in intestazione, per esempio 7265 e 100. Se la subagenzia è 100, 00 o 0, trascrivila così com'è. numeroPolizza resta il codice intero con le barre, per esempio 1/42118/48/197594499.",
    "contraente è la ragione sociale, per esempio COMPLESSO RESIDENZIALE SANTA MARIA. codiceFiscale accetta anche la partita IVA di 11 cifre, per esempio 98092480783.",
    "ramo è la dicitura stampata sulla riga Ramo, per esempio Incendio / Fabbricati. Se quella riga non c'è, non usare Incendio preso da una garanzia. Su una quietanza Unipol la frase «campagna JOIN US CONDOMINIO PIÙ» indica il prodotto: scrivi UnipolSai Condominio Più. Non scrivere Unipol, UnipolSai o JOIN US nel prodotto. Garanzia Plus è una garanzia, non il prodotto. frazionamento è quadrimestrale se la quietanza è quadrimestrale.",
    "decorrenza è la decorrenza della rata. prossimaScadenza è la scadenza di quella rata. scadenza è la scadenza della polizza, anche se cade dopo più anni. Esempio: 18/03/2026, 18/07/2026 e 18/07/2029.",
    "premioNetto è il premio netto della rata. imposte sono le imposte della rata. importoRata è il totale lordo della rata. premioLordo è il premio annuo, se è stampato. Esempio: netto rata 1343.19, imposte 298.66, totale rata 1641.85, premio annuo 4925.69. Se l'anno non è stampato, premioLordo coincide con importoRata.",
    "dataIncasso è la data in cui il premio risulta pagato. Sulla quietanza la frase «Il pagamento del premio è stato effettuato il», seguita da una data anche scritta a mano o accanto al timbro, è questa data. Lo è anche una nota a mano come Bonifico 10/04/26 e la data della contabile allegata. Diventa YYYY-MM-DD, per esempio 2026-07-18. Non usare la data di oggi e non inventarla. Se quella frase e la data non ci sono, lascia dataIncasso vuota.",
    "Se un dato non è visibile, usa stringa vuota o null.",
    text ? `Testo già estratto, da usare solo per controllare il PDF:\n${text.slice(0, 14000)}` : "Nel PDF non c'è testo selezionabile: leggi il documento pagina per pagina.",
  ].join("\n");
}

function parseModelJson(raw: string): Partial<PolicyFields> | null {
  const cleaned = raw.trim().replace(/^```json\s*/i, "").replace(/```$/i, "");
  try {
    const value = JSON.parse(cleaned) as Record<string, unknown>;
    return {
      compagnia: asText(value.compagnia),
      ramo: asText(value.ramo),
      prodotto: productName(asText(value.prodotto)),
      tipoVeicolo: normalizzaTipoVeicolo(asText(value.tipoVeicolo)) || "",
      targa: asText(value.targa)?.replace(/\s+/g, "").toUpperCase(),
      numeroPolizza: asText(value.numeroPolizza)?.replace(/\s+/g, ""),
      contraente: nomeNonRuolo(asText(value.contraente)),
      codiceFiscale: asText(value.codiceFiscale)?.replace(/\s+/g, "").toUpperCase(),
      frazionamento: asFrazionamento(value.frazionamento),
      decorrenza: asIsoDate(value.decorrenza),
      prossimaScadenza: asIsoDate(value.prossimaScadenza),
      scadenza: asIsoDate(value.scadenza),
      premioNetto: asMoney(value.premioNetto),
      premioNettoRca: asMoney(value.premioNettoRca),
      premioNettoAccessorie: asMoney(value.premioNettoAccessorie),
      imposte: asMoney(value.imposte),
      contributoSsn: asMoney(value.contributoSsn),
      premioLordo: asMoney(value.premioLordo),
      codiceRamo: undefined,
      modalitaPagamento: asModalitaPagamento(value.modalitaPagamento),
      dataIncasso: asIsoDate(value.dataIncasso),
      codiceAgenzia: asCode(value.codiceAgenzia),
      codiceSubagenzia: asCode(value.codiceSubagenzia),
      codiceModelloCga: asModelCode(value.codiceModelloCga),
      decorrenzaOriginaria: asIsoDate(value.decorrenzaOriginaria),
      agenziaEmittente: asText(value.agenziaEmittente),
      indirizzoAgenzia: asText(value.indirizzoAgenzia),
      importoRata: asMoney(value.importoRata),
    };
  } catch {
    return null;
  }
}

function asFrazionamento(value: unknown) {
  if (typeof value !== "string") return undefined;
  const label = value
    .trim()
    .toLocaleLowerCase("it-IT")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");
  if (label.startsWith("mens")) return "mensile";
  if (label.startsWith("trim")) return "trimestrale";
  if (label.startsWith("quadr")) return "quadrimestrale";
  if (label.startsWith("sem")) return "semestrale";
  if (label.startsWith("ann")) return "annuale";
  return undefined;
}

export function asModalitaPagamento(value: unknown) {
  if (typeof value !== "string") return undefined;
  const label = value
    .trim()
    .toLocaleLowerCase("it-IT")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");
  if (!label) return undefined;
  if (label.includes("rate") || label.includes("finanz")) return undefined;
  if (label.includes("pagamento diretto") || label.includes("pag. diretto")) return "pagamento_diretto";
  if (label.includes("prepag")) return "carta_prepagata";
  if (label.includes("bonif")) return "bonifico";
  if (label.includes("carta") || label.includes("pos")) return "carta_credito";
  if (label.includes("asseg")) return "assegno";
  if (label.includes("contant")) return "contanti";
  if (MODALITA_PAGAMENTO.some((item) => item.value === label)) return label;
  return undefined;
}

export function paymentLabel(value: string, primaRata = "") {
  if (value === "rateale") {
    const first = MODALITA_PRIMA_RATA.find((item) => item.value === primaRata)?.label;
    return first ? `Rateale, prima rata ${first}` : "Rateale";
  }
  return MODALITA_PAGAMENTO.find((item) => item.value === value)?.label ?? value;
}

function asCode(value: unknown) {
  if (typeof value !== "string" && typeof value !== "number") return undefined;
  const code = String(value).toUpperCase().replace(/[^0-9A-Z]/g, "");
  return code || undefined;
}

function asModelCode(value: unknown) {
  if (typeof value !== "string" && typeof value !== "number") return undefined;
  const code = String(value).toUpperCase().replace(/[^0-9A-Z_/]/g, "");
  return code || undefined;
}

function asText(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function asIsoDate(value: unknown) {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const italian = trimmed.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2}|\d{4})$/);
  if (!italian) return undefined;
  const day = italian[1].padStart(2, "0");
  const month = italian[2].padStart(2, "0");
  const rawYear = italian[3];
  const year = rawYear.length === 2 ? String(Number(rawYear) >= 70 ? 1900 + Number(rawYear) : 2000 + Number(rawYear)) : rawYear;
  if (Number(month) < 1 || Number(month) > 12 || Number(day) < 1 || Number(day) > 31) return undefined;
  return `${year}-${month}-${day}`;
}

function asMoney(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) return roundMoney(value);
  if (typeof value === "string") return parseItalianNumber(value) ?? undefined;
  return undefined;
}

function addOneYear(isoDate: string) {
  const [year, month, day] = isoDate.split("-").map(Number);
  const date = new Date(Date.UTC(year + 1, month - 1, day));
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

function roundMoney(value: number) {
  return Math.round(value * 100) / 100;
}

function hashString(value: string) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}
