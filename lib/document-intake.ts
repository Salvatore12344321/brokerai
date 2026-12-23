import { extractText } from "unpdf";
import { birthFromFiscalCode } from "@/lib/codice-fiscale";
import { geminiModels } from "@/lib/gemini-channel";
import { identityLabel } from "@/lib/identity-label";
import { looksLikePolicySchedule } from "@/lib/pdf-parts";
import { hasReadablePolicy, parsePolicyDocument, policyDraftScore, type PolicyDraft } from "@/lib/policy";

export type DocumentKind = "polizza" | "libretto" | "identita" | "mandato" | "altro";

/** Schema / tabella / mandato compagnia (non polizza cliente). */
export type MandatoDraft = {
  compagnia: string;
  agenzia: string;
  titolo: string;
  lettura: string;
  modalitaSuggerita: "singola_compagnia" | "multi_compagnia";
};

export type PersonDraft = {
  cognome: string;
  nome: string;
  codiceFiscale: string;
  indirizzo: string;
};

export type LibrettoDraft = {
  targa: string;
  marca: string;
  modello: string;
  cilindrata: string;
  potenzaKw: string;
  dataImmatricolazione: string;
  intestatario: PersonDraft;
  cointestatario: PersonDraft | null;
  lettura: string;
};

export type IdentitaDraft = {
  cognome: string;
  nome: string;
  dataNascita: string;
  comuneNascita: string;
  codiceFiscale: string;
  residenza: string;
  numeroDocumento: string;
  scadenzaDocumento: string;
  tipoDocumento: string;
  lettura: string;
};

/** Destinazione fascicolo cliente per documenti non-polizza. */
export type AltroArchivio = "stato_famiglia" | "contratto" | "quietanza" | "altro";

export type AltroDraft = {
  titolo: string;
  descrizione: string;
  cognome: string;
  nome: string;
  codiceFiscale: string;
  secondo: PersonDraft | null;
  archivio: AltroArchivio;
  lettura: string;
};

export type IntakeResult =
  | { tipo: "polizza"; draft: PolicyDraft }
  | { tipo: "libretto"; libretto: LibrettoDraft }
  | { tipo: "identita"; identita: IdentitaDraft }
  | { tipo: "mandato"; mandato: MandatoDraft }
  | { tipo: "altro"; altro: AltroDraft };

/** Riconosce tabelle/schemi/mandati provvigionali (anche da nome file se OCR vuoto). */
export function looksLikeSchemaProvvigioni(text: string, fileName = ""): boolean {
  const nome = fileName.toLocaleLowerCase("it-IT");
  if (
    /tabella[-_\s]?provvig|schema[-_\s]?provvig|provvigional|mandato|allegato[-_\s]?a\b|allegato[-_\s]?1\b|book[-_\s]?provvig/.test(
      nome,
    )
  ) {
    return true;
  }
  const blob = text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase("it-IT");
  if (!blob || blob.length < 20) return false;
  const hitTitolo = /tabella\s+(delle\s+)?provvig|schema\s+provvig|provvigione\s+ricorrente|premio\s+imponibile/.test(
    blob,
  );
  const hitRami =
    /(incendio|furto|infortun|malattia|r\.?\s*c\.?\s*d|r\.?\s*c\.?\s*o|multirisch|rca|cvt|kasko)/.test(blob) &&
    /(\d+[.,]\d+|\b\d{1,2}\s*%)/.test(blob);
  return hitTitolo || (hitRami && /provvig/.test(blob));
}

const emptyPerson = (): PersonDraft => ({ cognome: "", nome: "", codiceFiscale: "", indirizzo: "" });

export async function parseIncomingDocument(input: {
  bytes: Uint8Array;
  fileName: string;
  mimeType: string;
  base64Data: string;
  forza?: DocumentKind | null;
}): Promise<{ ok: true; result: IntakeResult } | { ok: false; error: string }> {
  if (input.forza === "polizza") {
    const draft = await parsePolicyDocument(input);
    return { ok: true, result: { tipo: "polizza", draft } };
  }
  if (input.forza === "mandato") {
    const text = input.mimeType === "application/pdf" ? await pdfText(input.bytes) : "";
    return { ok: true, result: { tipo: "mandato", mandato: mandatoDaIndizi(text, input.fileName) } };
  }

  const text = input.mimeType === "application/pdf" ? await pdfText(input.bytes) : "";
  const nome = input.fileName.toLocaleLowerCase("it-IT");
  const indizioMandato = looksLikeSchemaProvvigioni(text, input.fileName);
  // Tabella/schema provvigioni: non passare dal form anagrafica «Altro».
  if (!input.forza && indizioMandato) {
    return { ok: true, result: { tipo: "mandato", mandato: mandatoDaIndizi(text, input.fileName) } };
  }

  // Indizi filename: «contratto»/«scheda» da soli NON forzano polizza (possono essere fascicoli generici).
  const indizioPolizzaNome = /polizza|quietanza|appendic|premio|distinta|estratto|simplo|certificat/.test(nome);
  const indizioPolizzaTesto = looksLikePolicySchedule(text) || hasReadablePolicy(text);
  const indizioPolizza = indizioPolizzaNome || indizioPolizzaTesto;
  const indizioLibretto = /libretto|circolazione|documento.?unico|duv/.test(nome);
  const indizioIdentita =
    /identit|cie\b|patente|codice.?fiscale|tessera|passaporto|carta.?d.?ident/.test(nome);
  const indizioFascicolo =
    /fascicolo|contratto(?!.*polizz)|stato.?famiglia|visura|documentazion/.test(nome) &&
    !indizioPolizzaNome;

  // Evita classificazione + seconda lettura Gemini sulle quietanze/polizze evidenti.
  let polizzaGiaLetta: PolicyDraft | null = null;
  if (!input.forza && indizioPolizza && !indizioLibretto && !indizioIdentita && !indizioFascicolo) {
    polizzaGiaLetta = await parsePolicyDocument({ ...input, text });
    if (policyDraftScore(polizzaGiaLetta) >= 4) {
      return { ok: true, result: { tipo: "polizza", draft: polizzaGiaLetta } };
    }
  }

  const classified = await askClassifier(input.base64Data, input.mimeType, text, input.forza);
  if (!classified.ok) {
    if (input.forza) return { ok: true, result: emptyIntake(input.forza, classified.error) };
    // Solo se abbiamo già una lettura polizza valida: non forzare polizza su CIE/libretto/altro.
    if (polizzaGiaLetta && policyDraftScore(polizzaGiaLetta) >= 4) {
      return { ok: true, result: { tipo: "polizza", draft: polizzaGiaLetta } };
    }
    if (indizioMandato) {
      return { ok: true, result: { tipo: "mandato", mandato: mandatoDaIndizi(text, input.fileName) } };
    }
    if (indizioLibretto) return { ok: true, result: emptyIntake("libretto", classified.error) };
    if (indizioIdentita) return { ok: true, result: emptyIntake("identita", classified.error) };
    if (indizioFascicolo || indizioPolizza === false) {
      return { ok: true, result: emptyIntake("altro", classified.error) };
    }
    // Ultimo fallback: apri scheda «altro» compilabile a mano (NON polizza vuota).
    return { ok: true, result: emptyIntake("altro", classified.error) };
  }

  const kind = input.forza ?? classified.kind;
  if (kind === "mandato") {
    return {
      ok: true,
      result: {
        tipo: "mandato",
        mandato: {
          ...mandatoDaIndizi(text, input.fileName),
          compagnia: classified.mandato.compagnia || mandatoDaIndizi(text, input.fileName).compagnia,
          agenzia: classified.mandato.agenzia || "",
          titolo: classified.mandato.titolo || "Schema / tabella provvigioni",
          lettura: classified.mandato.lettura,
        },
      },
    };
  }
  if (kind === "polizza") {
    if (polizzaGiaLetta) return { ok: true, result: { tipo: "polizza", draft: polizzaGiaLetta } };
    const draft = await parsePolicyDocument({ ...input, text });
    return { ok: true, result: { tipo: "polizza", draft } };
  }
  if (kind === "libretto") return { ok: true, result: { tipo: "libretto", libretto: classified.libretto } };
  if (kind === "identita" || healthCard(classified.altro)) {
    const identita = await completeIdentity(classified.identita, input.base64Data, input.mimeType);
    return { ok: true, result: { tipo: "identita", identita: withFiscalBirth(identita) } };
  }
  return { ok: true, result: { tipo: "altro", altro: classified.altro } };
}

function mandatoDaIndizi(text: string, fileName: string): MandatoDraft {
  const compagnia =
    matchCompagniaTesto(text) ||
    (/rsa/i.test(fileName) ? "RSA" : "") ||
    (/helvetia/i.test(fileName) ? "Helvetia" : "") ||
    "";
  const multi =
    /collaboraz|piu\s+compagn|multi[-_\s]?compagn|varie\s+compagn/i.test(text) ||
    /collaboraz|multi/i.test(fileName);
  return {
    compagnia,
    agenzia: "",
    titolo: "Schema / tabella provvigioni",
    lettura:
      "Riconosciuto come schema o tabella provvigioni compagnia (non è una polizza cliente). Importalo sull'albero Provvigioni dalla scheda compagnia o qui sotto.",
    modalitaSuggerita: multi ? "multi_compagnia" : "singola_compagnia",
  };
}

function matchCompagniaTesto(text: string) {
  const m =
    text.match(/\b(RSA|Helvetia|Allianz|Generali|Unipol|Sara|Axa|Zurich|Reale Mutua|Vittoria|Groupama|ITAS|Assimoco)\b/i) ||
    text.match(/Compagnia\s*[:\-]?\s*([A-ZÀ-Ÿ][A-Za-zÀ-ÿ'&. ]{2,40})/);
  return m ? String(m[1] || m[0]).replace(/\s+/g, " ").trim() : "";
}

function emptyIntake(kind: Exclude<DocumentKind, "polizza">, error: string): IntakeResult {
  const lettura = `${error} Puoi compilare i campi a mano.`;
  if (kind === "mandato") {
    return {
      tipo: "mandato",
      mandato: {
        compagnia: "",
        agenzia: "",
        titolo: "Schema / tabella provvigioni",
        lettura,
        modalitaSuggerita: "singola_compagnia",
      },
    };
  }
  if (kind === "libretto") {
    return {
      tipo: "libretto",
      libretto: {
        targa: "",
        marca: "",
        modello: "",
        cilindrata: "",
        potenzaKw: "",
        dataImmatricolazione: "",
        intestatario: emptyPerson(),
        cointestatario: null,
        lettura,
      },
    };
  }
  if (kind === "identita") {
    return {
      tipo: "identita",
      identita: {
        cognome: "",
        nome: "",
        dataNascita: "",
        comuneNascita: "",
        codiceFiscale: "",
        residenza: "",
        numeroDocumento: "",
        scadenzaDocumento: "",
        tipoDocumento: "",
        lettura,
      },
    };
  }
  return {
    tipo: "altro",
    altro: {
      titolo: "",
      descrizione: "",
      cognome: "",
      nome: "",
      codiceFiscale: "",
      secondo: null,
      archivio: "altro",
      lettura,
    },
  };
}

function healthCard(altro: AltroDraft) {
  return /tessera|codice fiscale|sanitaria/i.test(`${altro.titolo} ${altro.descrizione}`);
}

function withFiscalBirth(card: IdentitaDraft): IdentitaDraft {
  const birth = birthFromFiscalCode(card.codiceFiscale);
  if (!birth) return card;
  return {
    ...card,
    dataNascita: card.dataNascita || birth.dataNascita,
    comuneNascita: card.comuneNascita || birth.comuneNascita,
  };
}

async function completeIdentity(card: IdentitaDraft, base64Data: string, mimeType: string) {
  const missingIdentity = !card.codiceFiscale || !(card.cognome || card.nome);
  const missingNumber = card.tipoDocumento !== "codice_fiscale" && !card.numeroDocumento;
  if (!missingIdentity && !missingNumber) return withFiscalBirth(card);
  const filled = await readIdentityCard(base64Data, mimeType);
  if (!filled) return withFiscalBirth(card);
  return withFiscalBirth({
    ...card,
    cognome: filled.cognome || card.cognome,
    nome: filled.nome || card.nome,
    dataNascita: filled.dataNascita || card.dataNascita,
    comuneNascita: filled.comuneNascita || card.comuneNascita,
    codiceFiscale: filled.codiceFiscale || card.codiceFiscale,
    residenza: filled.residenza || card.residenza,
    numeroDocumento: filled.numeroDocumento || card.numeroDocumento,
    scadenzaDocumento: filled.scadenzaDocumento || card.scadenzaDocumento,
    tipoDocumento: filled.tipoDocumento || card.tipoDocumento,
    lettura: filled.lettura,
  });
}

async function readIdentityCard(base64Data: string, mimeType: string): Promise<IdentitaDraft | null> {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  if (!apiKey) return null;
  const preferred = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  const models = geminiModels(preferred);
  const prompt = [
    "Copia solo i dati anagrafici stampati su questo documento. Vale per carta d'identità, patente, passaporto e tessera sanitaria, anche se fronte e retro sono sulla stessa pagina.",
    "codiceFiscale è il codice di 16 caratteri, sul fronte oppure nella MRZ del retro.",
    "numeroDocumento è il numero del documento, solo se è stampato ed è diverso dal codice fiscale. Sulla CIE è il codice della carta, lettere e cifre. Sulla patente è il numero della patente. Sulla tessera sanitaria non c'è: lascialo vuoto.",
    "residenza è l'indirizzo solo se è stampato. Sulla tessera sanitaria non c'è: lasciala vuota.",
    "tipoDocumento è uno tra cie, patente, codice_fiscale, passaporto, altro.",
    "Date in YYYY-MM-DD. Non inventare e non spostare un dato in un campo che sul documento non esiste.",
    "Rispondi solo con JSON: codiceFiscale, cognome, nome, comuneNascita, provincia, dataNascita, scadenza, residenza, numeroDocumento, tipoDocumento.",
  ].join("\n");
  for (const model of models) {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        signal: AbortSignal.timeout(90_000),
        body: JSON.stringify({
          contents: [
            { role: "user", parts: [{ text: prompt }, { inlineData: { mimeType, data: base64Data } }] },
          ],
          generationConfig: { temperature: 0, responseMimeType: "application/json" },
        }),
      },
    );
    if (!response.ok) continue;
    const payload = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const raw = payload.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("\n") ?? "";
    const parsed = parseIdentityCard(raw, model);
    if (parsed?.codiceFiscale || parsed?.cognome) return parsed;
  }
  return null;
}

function parseIdentityCard(raw: string, model: string): IdentitaDraft | null {
  const cleaned = raw.trim().replace(/^```json\s*/i, "").replace(/```$/i, "");
  try {
    const value = JSON.parse(cleaned) as Record<string, unknown>;
    const comune = asText(value.comuneNascita);
    const provincia = asText(value.provincia).toUpperCase();
    const luogo = provincia && comune && !comune.toUpperCase().includes(provincia) ? `${comune} (${provincia})` : comune;
    return {
      cognome: asText(value.cognome),
      nome: asText(value.nome),
      dataNascita: asDate(value.dataNascita),
      comuneNascita: luogo,
      codiceFiscale: fiscal(asText(value.codiceFiscale)),
      residenza: asText(value.residenza),
      numeroDocumento: asText(value.numeroDocumento),
      scadenzaDocumento: asDate(value.scadenza),
      tipoDocumento: identityKind(asText(value.tipoDocumento)),
      lettura: `Dati letti con ${model}. In scheda restano solo i campi stampati sul documento.`,
    };
  } catch {
    return null;
  }
}

async function pdfText(bytes: Uint8Array) {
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
    const value = result?.text;
    const joined = Array.isArray(value) ? value.join("\n") : String(value ?? "");
    return joined.replace(/\s+\n/g, "\n").trim();
  } catch {
    return "";
  }
}

async function askClassifier(
  base64Data: string,
  mimeType: string,
  text: string,
  forza?: DocumentKind | null,
): Promise<
  | {
      ok: true;
      kind: DocumentKind;
      libretto: LibrettoDraft;
      identita: IdentitaDraft;
      altro: AltroDraft;
      mandato: MandatoDraft;
    }
  | { ok: false; error: string }
> {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  if (!apiKey) return { ok: false, error: "Manca la chiave Gemini per leggere il documento." };

  const preferred = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  const models = geminiModels(preferred);
  let lastError = "Gemini non ha classificato il documento.";
  for (let i = 0; i < models.length; i += 1) {
    const seen = await requestClassifier(apiKey, models[i], base64Data, mimeType, text, forza);
    if (seen.ok) return seen;
    if (seen.quota) return { ok: false, error: seen.error };
    lastError = seen.error;
    const riprova = /sovraccarico|non disponibile|404|503/i.test(seen.error);
    if (!riprova || i === models.length - 1) break;
  }
  return { ok: false, error: lastError };
}

async function requestClassifier(
  apiKey: string,
  model: string,
  base64Data: string,
  mimeType: string,
  text: string,
  forza?: DocumentKind | null,
) {
  const prompt = classifierPrompt(text, forza);
  for (const withSchema of [true, false]) {
    const generationConfig: Record<string, unknown> = {
      temperature: 0,
      responseMimeType: "application/json",
    };
    if (withSchema) generationConfig.responseSchema = CLASSIFIER_SCHEMA;
    let response: Response;
    try {
      response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
          signal: AbortSignal.timeout(35_000),
          body: JSON.stringify({
            contents: [
              {
                role: "user",
                parts: [{ text: prompt }, { inlineData: { data: base64Data, mimeType } }],
              },
            ],
            generationConfig,
          }),
        },
      );
    } catch {
      return { ok: false as const, quota: false, error: "Gemini è sovraccarico. Riprova tra poco." };
    }
    if (response.ok) {
      const payload = (await response.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const raw = payload.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("\n") ?? "";
      const parsed = parseClassifier(raw, model);
      if (parsed) return { ok: true as const, ...parsed };
      if (withSchema) continue;
      return { ok: false as const, quota: false, error: "Gemini non ha restituito dati utilizzabili." };
    }
    const detail = await response.text();
    console.error(`Gemini classificazione ${model} ${response.status}: ${detail.slice(0, 300)}`);
    if (response.status === 400 && withSchema) continue;
    if (response.status === 403 && /SERVICE_DISABLED|has not been used|are blocked|PERMISSION_DENIED/i.test(detail)) {
      return {
        ok: false as const,
        quota: true,
        error: "Questa chiave blocca l'API Gemini. In Credenziali Google aggiungi Generative Language API tra le API consentite, oppure togli la restrizione della chiave, poi riprova tra un minuto.",
      };
    }
    if (response.status === 429) {
      return {
        ok: false as const,
        quota: false,
        error: "Gemini ha esaurito la quota di oggi. La lettura riprende quando il limite si rinnova.",
      };
    }
    if (response.status === 503 || response.status === 404) {
      return { ok: false as const, quota: false, error: "Gemini è sovraccarico. Riprova tra poco." };
    }
    return { ok: false as const, quota: false, error: "Gemini non è riuscito a leggere il documento." };
  }
  return { ok: false as const, quota: false, error: "Gemini non è riuscito a leggere il documento." };
}

function classifierPrompt(text: string, forza?: DocumentKind | null) {
  const forced = forza && forza !== "polizza" ? `Il tipo è già deciso: ${forza}. Non cambiarlo.` : "";
  return [
    "Classifica il documento italiano e copia solo i valori stampati. Non inventare.",
    "Rispondi con JSON strutturato. Campo obbligatorio: tipo.",
    "tipo è UNO tra: polizza | libretto | identita | mandato | altro.",
    "Mappa delle categorie (scegli con attenzione, non defaultare a polizza):",
    "1) polizza = polizza assicurativa, quietanza di pagamento premio, appendice, simplo/certificato di polizza con compagnia+numero polizza+premio.",
    "2) libretto = libretto di circolazione / carta di circolazione / documento unico veicolo (campi A, B, D.1, D.3, P.1, P.2, C.2).",
    "3) identita = documento personale: CIE, patente, codice fiscale, tessera sanitaria, passaporto (anche fronte+retro nella stessa pagina).",
    "4) mandato = tabella/schema provvigioni, book aliquote, Allegato A collaborazioni, mandato compagnia con % su rami. NON è una polizza cliente.",
    "5) altro = contratto/fascicolo generico del cliente, stato di famiglia, visura, o qualsiasi documento che non è 1–4.",
    "Se vedi «Tabella delle Provvigioni», «Provvigione Ricorrente», «Premio Imponibile» con elenco rami: tipo=mandato. Compila mandatoCompagnia e mandatoTitolo.",
    "Una quietanza di pagamento premio (importo, data incasso, numero polizza) è tipo=polizza, NON altro.",
    "Un «contratto» o «fascicolo» senza dati di polizza assicurativa (niente compagnia/premio/numero polizza tipici) è tipo=altro con archivio=contratto.",
    forced,
    "Per il libretto: targa è il campo A, senza spazi. marca è D.1. modello è D.3. cilindrata è P.1, solo cifre. potenzaKw è P.2. dataImmatricolazione è B, in YYYY-MM-DD.",
    "Intestatario principale C.2: proprietarioCognome, proprietarioNome, proprietarioCodiceFiscale, proprietarioIndirizzo con via, CAP e comune di residenza.",
    "Secondo intestatario C.3, solo se è stampato: secondoCognome, secondoNome, secondoCodiceFiscale. Se non c'è, stringhe vuote.",
    "Per l'identità: identitaCognome, identitaNome, dataNascita in YYYY-MM-DD, comuneNascita, identitaResidenza con via, numero, CAP e comune.",
    "identitaCodiceFiscale va letto dal retro o dalla MRZ quando sul fronte non c'è. Nella MRZ della CIE il codice fiscale è il blocco di 16 caratteri.",
    "Se è una tessera sanitaria o una tessera del codice fiscale, anche piccola su una pagina bianca: tipoDocumento è codice_fiscale. identitaCodiceFiscale è il codice di 16 caratteri accanto alla scritta Codice Fiscale. identitaCognome, identitaNome, comuneNascita, dataNascita e scadenzaDocumento si leggono sul fronte. Non lasciare vuoto il codice fiscale se è stampato.",
    "tipoDocumento è uno tra cie, patente, codice_fiscale, passaporto, altro. Per una CIE è cie.",
    "Per mandato: mandatoCompagnia, mandatoAgenzia, mandatoTitolo.",
    "Per gli altri documenti: altroTitolo, altroDescrizione, altroCognome, altroNome, altroCodiceFiscale.",
    "archivio (solo se tipo=altro) è uno tra: stato_famiglia | contratto | quietanza | altro.",
    "- stato_famiglia se è uno stato di famiglia;",
    "- contratto se è contratto/fascicolo/documentazione cliente non-polizza;",
    "- quietanza solo se è quietanza generica senza dati polizza sufficienti (altrimenti tipo=polizza);",
    "- altro per il resto.",
    "Nello stato di famiglia copia due persone del nucleo: altroCognome, altroNome, altroCodiceFiscale e famigliaCognome, famigliaNome, famigliaCodiceFiscale.",
    "Se un dato non è visibile, usa una stringa vuota.",
    text ? `Testo già estratto, da usare solo come controllo:\n${text.slice(0, 8000)}` : "Non c'è testo selezionabile: leggi l'immagine.",
  ]
    .filter(Boolean)
    .join("\n");
}

const CLASSIFIER_SCHEMA = {
  type: "object",
  properties: {
    tipo: { type: "string", enum: ["polizza", "libretto", "identita", "mandato", "altro"] },
    mandatoCompagnia: { type: "string" },
    mandatoAgenzia: { type: "string" },
    mandatoTitolo: { type: "string" },
    targa: { type: "string" },
    marca: { type: "string" },
    modello: { type: "string" },
    cilindrata: { type: "string" },
    potenzaKw: { type: "string" },
    dataImmatricolazione: { type: "string" },
    proprietarioCognome: { type: "string" },
    proprietarioNome: { type: "string" },
    proprietarioCodiceFiscale: { type: "string" },
    proprietarioIndirizzo: { type: "string" },
    secondoCognome: { type: "string" },
    secondoNome: { type: "string" },
    secondoCodiceFiscale: { type: "string" },
    identitaCognome: { type: "string" },
    identitaNome: { type: "string" },
    dataNascita: { type: "string" },
    comuneNascita: { type: "string" },
    identitaCodiceFiscale: { type: "string" },
    identitaResidenza: { type: "string" },
    numeroDocumento: { type: "string" },
    scadenzaDocumento: { type: "string" },
    tipoDocumento: { type: "string" },
    altroTitolo: { type: "string" },
    altroDescrizione: { type: "string" },
    altroCognome: { type: "string" },
    altroNome: { type: "string" },
    altroCodiceFiscale: { type: "string" },
    famigliaCognome: { type: "string" },
    famigliaNome: { type: "string" },
    famigliaCodiceFiscale: { type: "string" },
    archivio: {
      type: "string",
      enum: ["stato_famiglia", "contratto", "quietanza", "altro"],
    },
  },
  required: ["tipo"],
};

function parseClassifier(raw: string, model: string) {
  const cleaned = raw.trim().replace(/^```json\s*/i, "").replace(/```$/i, "");
  let value: Record<string, unknown>;
  try {
    value = JSON.parse(cleaned) as Record<string, unknown>;
  } catch {
    return null;
  }
  const kind = normalizeKind(asText(value.tipo));
  if (!kind) return null;
  const secondo = personOrNull(asText(value.secondoCognome), asText(value.secondoNome), asText(value.secondoCodiceFiscale));
  const libretto: LibrettoDraft = {
    targa: plate(asText(value.targa)),
    marca: asText(value.marca),
    modello: asText(value.modello),
    cilindrata: asText(value.cilindrata).replace(/[^\d]/g, ""),
    potenzaKw: asText(value.potenzaKw).replace(",", "."),
    dataImmatricolazione: asDate(value.dataImmatricolazione),
    intestatario: {
      cognome: asText(value.proprietarioCognome),
      nome: asText(value.proprietarioNome),
      codiceFiscale: fiscal(asText(value.proprietarioCodiceFiscale)),
      indirizzo: asText(value.proprietarioIndirizzo),
    },
    cointestatario: secondo,
    lettura: `Libretto letto con ${model}. Controlla targa, intestatari e dati tecnici prima di confermare.`,
  };
  const tipoDocumento = identityKind(asText(value.tipoDocumento));
  const identita: IdentitaDraft = {
    cognome: asText(value.identitaCognome),
    nome: asText(value.identitaNome),
    dataNascita: asDate(value.dataNascita),
    comuneNascita: asText(value.comuneNascita),
    codiceFiscale: fiscal(asText(value.identitaCodiceFiscale)),
    residenza: asText(value.identitaResidenza),
    numeroDocumento: asText(value.numeroDocumento),
    scadenzaDocumento: asDate(value.scadenzaDocumento),
    tipoDocumento,
    lettura: `Riconosciuto come ${identityLabel(tipoDocumento)} con ${model}. Fronte e retro sono stati letti insieme. La scadenza resta visibile nella scheda cliente.`,
  };
  const archivio = normalizeAltroArchivio(
    asText(value.archivio),
    asText(value.altroTitolo),
    asText(value.altroDescrizione),
  );
  const altro: AltroDraft = {
    titolo: asText(value.altroTitolo),
    descrizione: asText(value.altroDescrizione),
    cognome: asText(value.altroCognome),
    nome: asText(value.altroNome),
    codiceFiscale: fiscal(asText(value.altroCodiceFiscale)),
    secondo: personOrNull(asText(value.famigliaCognome), asText(value.famigliaNome), asText(value.famigliaCodiceFiscale)),
    archivio,
    lettura:
      archivio === "stato_famiglia"
        ? `Stato di famiglia letto con ${model}. Resta nell'anagrafica di entrambe le persone.`
        : archivio === "contratto"
          ? `Contratto/fascicolo letto con ${model}. Verrà archiviato nel fascicolo del cliente.`
          : `Documento archiviato come ${archivio}, letto con ${model}.`,
  };
  const mandato: MandatoDraft = {
    compagnia: asText(value.mandatoCompagnia),
    agenzia: asText(value.mandatoAgenzia),
    titolo: asText(value.mandatoTitolo) || "Schema / tabella provvigioni",
    lettura: `Schema/tabella provvigioni letto con ${model}. Non è una polizza cliente: va importato sull'albero Provvigioni.`,
    modalitaSuggerita: "singola_compagnia",
  };
  return { kind, libretto, identita, altro, mandato };
}

function personOrNull(cognome: string, nome: string, codiceFiscale: string): PersonDraft | null {
  if (!cognome && !nome && !codiceFiscale) return null;
  return { cognome, nome, codiceFiscale: fiscal(codiceFiscale), indirizzo: "" };
}

function normalizeKind(value: string): DocumentKind | null {
  if (value === "polizza" || value === "libretto" || value === "identita" || value === "mandato" || value === "altro") {
    return value;
  }
  const text = value.toLowerCase();
  if (/polizz|quietan|simplo|appendic/.test(text)) return "polizza";
  if (/librett|circolaz|documento unico|duv/.test(text)) return "libretto";
  if (/ident|cie|patent|fiscale|passaport|tessera/.test(text)) return "identita";
  if (/mandat|provvig|schema.?provvig|tabella.?provvig/.test(text)) return "mandato";
  if (/contratt|fascicol|visura|famiglia|generico|altro/.test(text)) return "altro";
  if (text) return "altro";
  return null;
}

function normalizeAltroArchivio(archivio: string, titolo: string, descrizione: string): AltroArchivio {
  const blob = `${archivio} ${titolo} ${descrizione}`.toLowerCase();
  if (/famiglia/.test(blob) || archivio === "stato_famiglia") return "stato_famiglia";
  if (/contratt|fascicol/.test(blob) || archivio === "contratto") return "contratto";
  if (/quietanz/.test(blob) || archivio === "quietanza") return "quietanza";
  return "altro";
}

function identityKind(value: string) {
  const text = value.toLowerCase();
  if (text === "cie" || /identit/.test(text)) return "cie";
  if (text === "patente" || /patent/.test(text)) return "patente";
  if (text === "codice_fiscale" || /fiscale/.test(text)) return "codice_fiscale";
  if (text === "passaporto" || /passaport/.test(text)) return "passaporto";
  if (text === "altro") return "altro";
  return "";
}

function asText(value: unknown) {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : value == null ? "" : String(value).trim();
}

function plate(value: string) {
  return value.replace(/[^a-z0-9]/gi, "").toUpperCase();
}

function fiscal(value: string) {
  return value.replace(/\s+/g, "").toUpperCase();
}

function asDate(value: unknown) {
  const text = asText(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const parts = text.split(/[\/.\-]/).map((part) => Number(part));
  if (parts.length !== 3 || parts.some((part) => !Number.isFinite(part))) return "";
  let [day, month, year] = parts;
  if (year < 100) year += 2000;
  if (month < 1 || month > 12 || day < 1 || day > 31) return "";
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}
