import { geminiModels } from "@/lib/gemini-channel";

export type PolicyAnswer = {
  garanzia: string;
  variante: string;
  importo: string;
  risposta: string;
};

export const ASSISTENTE_ASSENTE =
  "Per chiedere servono entrambi: lo schema di polizza e il Set Informativo collegato dalla Libreria fascicoli.";

export function fontiAnalizzate(input: { numero: string; compagnia: string; modello: string }) {
  return `FONTI ANALIZZATE: Polizza n. ${input.numero} - Compagnia: ${input.compagnia} | Prodotto: ${input.modello}. Verifica sempre la rispondenza alle condizioni contrattuali applicabili.`;
}

const SCHEMA = {
  type: "object",
  properties: {
    garanzia: { type: "string" },
    variante: { type: "string" },
    importo: { type: "string" },
    risposta: { type: "string" },
  },
  required: ["garanzia", "variante", "importo", "risposta"],
};

export async function askPolicyContract(input: {
  contrattoPdf?: string;
  contrattoTesto?: string;
  setPdf?: string;
  setTesto?: string;
  setTotale?: number;
  condizioniPdf?: string;
  condizioniTesto?: string;
  question: string;
  numero: string;
  compagnia: string;
  targa: string;
}): Promise<{ ok: true; answer: PolicyAnswer } | { ok: false; error: string }> {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  if (!apiKey) return { ok: false, error: "Manca la chiave Gemini per leggere il contratto." };

  const models = geminiModels(process.env.GEMINI_MODEL || "gemini-3.5-flash-lite");
  const prompt = questionPrompt(input);
  let lastStatus = 0;

  for (let giro = 0; giro < 2; giro += 1) {
    try {
      for (const model of models) {
        const seen = await requestAnswer(apiKey, model, prompt, documentiPdf(input));
        if (seen.answer) return { ok: true, answer: seen.answer };
        if (seen.stop) {
          if (seen.status === 429) return { ok: false, error: "Quota giornaliera/al minuto API Gemini raggiunta." };
          if (seen.status === 403) {
            return {
              ok: false,
              error:
                "Questa chiave blocca l'API Gemini. In Credenziali Google aggiungi Generative Language API tra le API consentite, oppure togli la restrizione della chiave, poi riprova tra un minuto.",
            };
          }
          return { ok: false, error: "Gemini non ha accettato la chiave API." };
        }
        lastStatus = seen.status;
        if (seen.status === 429) continue;
        if (!erroreTemporaneo(seen.status)) break;
      }
    } catch (error) {
      logGeminiErrore("risposta finale", "rete", error instanceof Error ? error.message : String(error));
      lastStatus = 0;
    }

    const riprova = giro === 0 && (lastStatus === 0 || erroreTemporaneo(lastStatus));
    if (!riprova) break;
    console.log(`[chiedi] risposta finale retry tra 1.5s status=${lastStatus || "rete"}`);
    await attendi(1500);
  }

  if (lastStatus === 429) return { ok: false, error: "Quota giornaliera/al minuto API Gemini raggiunta." };
  if (erroreTemporaneo(lastStatus)) return { ok: false, error: "Gemini è sovraccarico. Riprova tra poco." };
  if (lastStatus === 0) return { ok: false, error: "Gemini non è raggiungibile." };
  return { ok: false, error: "Gemini non è riuscito a leggere il set informativo e il contratto." };
}

function documentiPdf(input: {
  contrattoPdf?: string;
  setPdf?: string;
  condizioniPdf?: string;
}) {
  return [input.contrattoPdf, input.setPdf, input.condizioniPdf].filter((item): item is string => Boolean(item));
}

function questionPrompt(input: {
  question: string;
  numero: string;
  compagnia: string;
  targa: string;
  contrattoPdf?: string;
  contrattoTesto?: string;
  setPdf?: string;
  setTesto?: string;
  setTotale?: number;
  condizioniPdf?: string;
  condizioniTesto?: string;
}) {
  const pdf = documentiPdf(input);
  let ordine = 0;
  const prossimoPdf = (presente?: string) => (presente ? `PDF ${++ordine}` : "");
  const contratto = input.contrattoTesto
    ? "CONTRATTO, nel testo qui sotto: garanzie acquistate, formula scelta, franchigia e massimale se sono stampati in polizza."
    : input.contrattoPdf
      ? `CONTRATTO, ${prossimoPdf(input.contrattoPdf)}: garanzie acquistate, formula scelta, franchigia e massimale se sono stampati in polizza.`
      : "Il contratto non è allegato: se serve sapere quali garanzie sono state acquistate, dillo e non inventarle.";
  const setInfo = input.setTesto
    ? "SET INFORMATIVO, nel testo qui sotto: DIP, DIP aggiuntivo e condizioni di assicurazione della validità collegata."
    : input.setPdf
      ? `SET INFORMATIVO, ${prossimoPdf(input.setPdf)}: DIP, DIP aggiuntivo e condizioni di assicurazione della validità collegata.`
      : "Il set informativo non è allegato: se la regola sta nelle condizioni, dillo e non ricostruirlo.";
  const condizioni = input.condizioniTesto
    ? "CONDIZIONI DI ASSICURAZIONE, in un testo separato qui sotto, dello stesso set."
    : input.condizioniPdf
      ? `CONDIZIONI DI ASSICURAZIONE, ${prossimoPdf(input.condizioniPdf)}, in un PDF separato dallo stesso set.`
      : "";
  return [
    "Leggi i documenti allegati e rispondi in italiano alla domanda dell'agenzia.",
    `Polizza ${input.numero}, compagnia ${input.compagnia || "non indicata"}, targa ${input.targa || "assente"}.`,
    pdf.length ? `I PDF allegati sono ${pdf.length}, nell'ordine indicato.` : "I documenti sono nel testo, non in PDF.",
    contratto,
    setInfo,
    condizioni,
    "Il set informativo regola le condizioni del prodotto. Il DIP e il DIP aggiuntivo sono la sintesi di quelle condizioni: se differiscono dalle condizioni di assicurazione, valgono le condizioni del set collegato. Non usare un'edizione più nuova.",
    "Il contratto stabilisce quali garanzie previste dal set sono state acquistate e con quale formula. Una garanzia descritta solo nel set, ma assente dal contratto, non è operante su questa polizza.",
    "Se chiedono un massimale, una franchigia o uno scoperto, usa la formula acquistata nel contratto. Leggi la cifra dal contratto quando è stampata lì, altrimenti dalle condizioni del set per quella formula. Se restano due formule possibili, chiedi il dato e non inventare la cifra.",
    "Se chiedono se un evento dà diritto al risarcimento, serve che il set informativo lo preveda e che il contratto abbia acquistato la garanzia che lo copre. Se manca l'acquisto, scrivi che il prodotto lo prevede ma questa polizza non ha quella garanzia.",
    "Non completare con prodotti di altre compagnie. Non scrivere l'intestazione delle fonti: l'applicazione la aggiunge prima della risposta.",
    "Distingui sempre il Fabbricato e gli impianti fissi dal Contenuto e dai beni mobili. Controlla glossario ed esclusioni, per esempio l'Art. 2.3.2 lett. h.",
    "Controlla sul contratto se sono attive le estensioni che servono, per esempio Pack Protezione Patrimonio o Contenuto delle unità immobiliari. Se non risultano acquistate, la garanzia del set non opera.",
    "Il Simplo è la scheda di polizza: dice quali garanzie sono acquistate. Cita le sue pagine solo come Pag. X del Simplo.",
    "Verifica sul Simplo chi è il Contraente reale di questa polizza e citalo con Pag. X del Simplo. È il soggetto a cui si applicano i diritti del contratto. Se il nome non è leggibile, dillo e non inventarlo.",
    "Se un articolo usa una formula ampia, per esempio «Assicurato o Contraente» per la PEC, segnalala in modo esplicito. Spiega come va letta insieme a «ciascuna delle Parti» e alla norma sulla titolarità dei diritti, se quella norma è tra le pagine fornite. Nelle condizioni di questo tipo la PEC è spesso negli Art. 1.3 e 1.4 e la titolarità dei diritti spesso nell'Art. 9.11: cita questi articoli solo se compaiono nelle pagine. La conclusione deve dire chi, su questa polizza, può disdettare, recedere o esercitare il diritto, così l'intermediario può rispondere a una contestazione del cliente.",
    "Cita sempre i termini temporali e le modalità operative che le pagine collegano alla domanda: giorni di preavviso, scadenze, forma della comunicazione e canali ammessi. Se non sono nel Simplo o nel set, dillo e non inventarli.",
    input.setTotale
      ? `Il Set Informativo è un PDF di ${input.setTotale} pagine. La pagina 1 è la prima del file. Cita gli articoli del set solo come Pag. X del Set Informativo, contando le pagine del file e non il piede interno di una sezione.`
      : input.setPdf
        ? "Il Set Informativo è il PDF indicato sopra, distinto dal Simplo. Cita gli articoli del set solo come Pag. X del Set Informativo, contando le pagine del file."
        : "Il Set Informativo è il fascicolo delle condizioni. Ogni estratto è etichettato [SET INFORMATIVO - PAGINA X di N]. Cita solo Pag. X del Set Informativo.",
    "Non scrivere Pag. X da solo. Non attribuire al set una pagina del Simplo, e non attribuire al Simplo una pagina del set.",
    "Oltre al sì o al no e all'articolo principale, indica sempre gli altri casi coperti nello stesso articolo, le esclusioni, le carenze e i massimali o sottolimiti che riguardano la domanda, e gli obblighi in caso di sinistro, come l'autorizzazione della Centrale Operativa e i termini di denuncia.",
    "Verifica sulla scheda di polizza se quella garanzia risulta acquistata e operante. Se il contratto non la mostra, dillo e non darla per attiva.",
    "Non scrivere che un evento è coperto se, nelle pagine fornite, non hai verificato la sezione Esclusioni.",
    "Se non chiedono una cifra, lascia importo vuoto. Se la clausola non c'è, dillo e non inventare la risposta.",
    "garanzia: il nome della garanzia usata, oppure vuoto. variante: la formula, la franchigia o l'esclusione applicata. importo: la cifra finale in euro solo se la domanda la chiede, altrimenti vuoto. risposta: la spiegazione.",
    input.contrattoTesto ? `CONTRATTO\n${input.contrattoTesto}` : "",
    input.setTesto ? `SET INFORMATIVO\n${input.setTesto}` : "",
    input.condizioniTesto ? `CONDIZIONI DI ASSICURAZIONE\n${input.condizioniTesto}` : "",
    `Domanda: ${input.question}`,
  ]
    .filter(Boolean)
    .join("\n");
}

async function requestAnswer(apiKey: string, model: string, prompt: string, pdfs: string[]) {
  let schema = true;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const generationConfig: Record<string, unknown> = {
      temperature: 0,
      responseMimeType: "application/json",
    };
    if (schema) generationConfig.responseSchema = SCHEMA;
    const body = JSON.stringify({
      contents: [
        {
          role: "user",
          parts: [
            { text: prompt },
            ...pdfs.map((data) => ({ inlineData: { mimeType: "application/pdf", data } })),
          ],
        },
      ],
      generationConfig,
    });
    const payloadMb = Buffer.byteLength(body) / 1024 / 1024;
    console.log(`[chiedi] gemini model=${model} api=generateContent schema=${schema} temperature=0 streaming=no pdf=${pdfs.length} payload=${payloadMb.toFixed(2)}MB`);
    const started = Date.now();
    console.time("chiedi:gemini");
    let response: Response;
    try {
      response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
          signal: AbortSignal.timeout(30_000),
          body,
        },
      );
    } catch (error) {
      console.timeEnd("chiedi:gemini");
      const nome = error instanceof Error ? error.name : "";
      const timeout = nome === "TimeoutError" || nome === "AbortError";
      logGeminiErrore("risposta finale", timeout ? "timeout" : "rete", error instanceof Error ? error.message : String(error));
      return { answer: null, status: 0, stop: false as const };
    }
    console.timeEnd("chiedi:gemini");
    console.log(`[chiedi] gemini risposta ${Date.now() - started}ms status=${response.status}`);
    if (response.ok) {
      const payload = (await response.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const raw = payload.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("\n") ?? "";
      const answer = parseAnswer(raw);
      if (answer) return { answer, status: 200, stop: false as const };
      if (schema) {
        schema = false;
        continue;
      }
      return { answer: null, status: 200, stop: false as const };
    }
    const detail = await response.text();
    logGeminiErrore("risposta finale", response.status, detail);
    if (response.status === 400 && schema) {
      schema = false;
      continue;
    }
    if (response.status === 429) return { answer: null, status: response.status, stop: false as const };
    const disabled = response.status === 403 && /SERVICE_DISABLED|has not been used|are blocked|PERMISSION_DENIED/i.test(detail);
    if (disabled) return { answer: null, status: response.status, stop: true as const };
    const missing = response.status === 404 || /not found|not supported|no longer available/i.test(detail);
    if (missing || erroreTemporaneo(response.status)) {
      return { answer: null, status: response.status, stop: false as const };
    }
    return { answer: null, status: response.status, stop: response.status === 401 || response.status === 403 };
  }
  return { answer: null, status: 400, stop: false as const };
}

function erroreTemporaneo(status: number) {
  return status === 500 || status === 502 || status === 503 || status === 504;
}

function logGeminiErrore(chiamata: "risposta finale", status: number | string, body: string) {
  const testo = body.trim().slice(0, 4000);
  console.error(`[chiedi] gemini errore chiamata=${chiamata} status=${status} body=${testo || "(vuoto)"}`);
}

function attendi(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseAnswer(raw: string): PolicyAnswer | null {
  const cleaned = raw.trim().replace(/^```json\s*/i, "").replace(/```$/i, "");
  try {
    const value = JSON.parse(cleaned) as Record<string, unknown>;
    const risposta = text(value.risposta);
    if (!risposta) return null;
    return {
      garanzia: text(value.garanzia),
      variante: text(value.variante),
      importo: text(value.importo),
      risposta,
    };
  } catch {
    return cleaned ? { garanzia: "", variante: "", importo: "", risposta: cleaned } : null;
  }
}

function text(value: unknown) {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}
