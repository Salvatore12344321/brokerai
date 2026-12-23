import { extractText } from "unpdf";
import { geminiModels } from "@/lib/gemini-channel";
import { parsePolicyDocument, type PolicyDraft } from "@/lib/policy";

export type BundleFile = {
  name: string;
  mimeType: string;
  bytes: Uint8Array;
  base64Data: string;
};

export type PolicyBundle =
  | {
      ok: true;
      policyIndex: number;
      conditionsIndex: number;
      quietanzaIndex: number;
      renewal: boolean;
      separateIndexes: number[];
      draft: PolicyDraft;
    }
  | { ok: false; error: string; dividi?: boolean };

const SCHEMA = {
  type: "object",
  properties: {
    schema: { type: "integer" },
    condizioni: { type: "integer" },
    quietanza: { type: "integer" },
    rinnovo: { type: "boolean" },
    separati: { type: "array", items: { type: "integer" } },
    codiceModelloCga: { type: "string" },
    dataValiditaCondizioni: { type: "string" },
  },
  required: ["schema", "condizioni", "quietanza", "rinnovo", "separati", "codiceModelloCga", "dataValiditaCondizioni"],
};

export async function readPolicyBundle(files: BundleFile[]): Promise<PolicyBundle> {
  if (files.length < 2) return { ok: false, error: "Servono almeno due documenti.", dividi: true };
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  if (!apiKey) return { ok: false, error: "Manca la chiave Gemini per confrontare i documenti." };

  const excerpts = await Promise.all(files.map((file) => excerptOf(file)));
  const plan = await askPlan(apiKey, files, excerpts);
  if (!plan) return { ok: false, error: "Non riesco a scegliere da quale documento prendere i dati.", dividi: true };
  const renewal = plan.rinnovo || (plan.schema < 0 && plan.quietanza >= 0);
  const policyIndex = plan.schema >= 0 ? plan.schema : plan.quietanza;
  if (policyIndex < 0 || policyIndex >= files.length) return { ok: false, error: "", dividi: true };

  const source = files[policyIndex];
  const draft = await parsePolicyDocument({
    bytes: source.bytes,
    fileName: source.name,
    mimeType: source.mimeType,
    base64Data: source.base64Data,
  });
  const conditionsIndex = plan.condizioni >= 0 && plan.condizioni < files.length ? plan.condizioni : -1;
  if (renewal) {
    draft.decorrenzaOriginaria = "";
    draft.codiceModelloCga = "";
    draft.lettura = "Quietanza di rinnovo. Le condizioni di assicurazione restano quelle della sottoscrizione, finché il numero di polizza non viene sostituito.";
  } else {
    if (plan.codiceModelloCga) draft.codiceModelloCga = plan.codiceModelloCga;
    if (plan.dataValiditaCondizioni) draft.decorrenzaOriginaria = plan.dataValiditaCondizioni;
    const policyName = fileLabel(source.name);
    const conditionsName = conditionsIndex >= 0 ? fileLabel(files[conditionsIndex].name) : "";
    draft.lettura = conditionsName
      ? `Dati di polizza letti dallo schema «${policyName}». Le coperture restano quelle delle condizioni «${conditionsName}», con la loro data di inizio validità.`
      : `Dati di polizza letti da «${policyName}».`;
  }
  const used = new Set([policyIndex, conditionsIndex, plan.quietanza]);
  const separateIndexes = plan.separati.filter((index) => !used.has(index));
  return {
    ok: true,
    policyIndex,
    conditionsIndex: renewal ? -1 : conditionsIndex,
    quietanzaIndex: plan.quietanza,
    renewal,
    separateIndexes,
    draft,
  };
}

async function excerptOf(file: BundleFile) {
  if (file.mimeType !== "application/pdf") return "";
  const text = await pdfText(file.bytes);
  return relevantExcerpt(text);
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
    return result?.text
      ? (Array.isArray(result.text) ? result.text.join("\n") : String(result.text)).replace(/\s+\n/g, "\n").trim()
      : "";
  } catch {
    return "";
  }
}

function relevantExcerpt(text: string) {
  if (!text) return "";
  const head = text.slice(0, 4500);
  const marks = [/condizioni di assicurazione/i, /\bEd\.\s*\d/, /inizio validit/i, /schema di polizza/i, /quietanza/i, /dip aggiuntivo/i];
  const extra: string[] = [];
  for (const mark of marks) {
    const at = text.search(mark);
    if (at > 4000) extra.push(text.slice(Math.max(0, at - 180), at + 700));
  }
  return [head, ...extra].join("\n...\n").slice(0, 8000);
}

type Plan = {
  schema: number;
  condizioni: number;
  quietanza: number;
  rinnovo: boolean;
  separati: number[];
  codiceModelloCga: string;
  dataValiditaCondizioni: string;
};

async function askPlan(apiKey: string, files: BundleFile[], excerpts: string[]): Promise<Plan | null> {
  const preferred = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  const prompt = planPrompt(files, excerpts);
  for (const model of geminiModels(preferred)) {
    const seen = await requestPlan(apiKey, model, prompt, files, excerpts);
    if (seen) return seen;
  }
  return null;
}

async function requestPlan(
  apiKey: string,
  model: string,
  prompt: string,
  files: BundleFile[],
  excerpts: string[],
): Promise<Plan | null> {
  const parts: Array<Record<string, unknown>> = [{ text: prompt }];
  files.forEach((file, index) => {
    if ((excerpts[index] || "").length > 200 || file.bytes.length > 4_000_000) return;
    parts.push({ text: `Documento ${index}, senza testo selezionabile:` });
    parts.push({ inlineData: { mimeType: file.mimeType, data: file.base64Data } });
  });
  for (const withSchema of [true, false]) {
    const generationConfig: Record<string, unknown> = {
      temperature: 0,
      responseMimeType: "application/json",
    };
    if (withSchema) generationConfig.responseSchema = SCHEMA;
    let response: Response;
    try {
      response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
          signal: AbortSignal.timeout(90_000),
          body: JSON.stringify({
            contents: [{ role: "user", parts }],
            generationConfig,
          }),
        },
      );
    } catch {
      return null;
    }
    if (response.ok) {
      const payload = (await response.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const raw = payload.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("\n") ?? "";
      const plan = parsePlan(raw, files.length);
      if (plan) return plan;
      if (withSchema) continue;
      return null;
    }
    if (response.status === 400 && withSchema) continue;
    console.error(`Gemini fascicolo ${model} ${response.status}`);
    if (response.status === 429 || response.status === 503 || response.status === 404) return null;
    return null;
  }
  return null;
}

function planPrompt(files: BundleFile[], excerpts: string[]) {
  const blocks = files.map((file, index) => {
    const text = excerpts[index];
    return [
      `Documento ${index}: ${fileLabel(file.name)}`,
      text ? text : "Testo non selezionabile.",
    ].join("\n");
  });
  return [
    "Questi documenti arrivano insieme. I nomi cambiano da una compagnia all'altra: decidi dal contenuto, non dal nome del file.",
    "Il fascicolo generale, DIP e condizioni senza una polizza precisa, non contiene i dati da registrare. Non sceglierlo come schema. Se DIP e condizioni generali sono nello stesso PDF restano un unico set informativo.",
    "schema è il contratto di polizza rilasciato alla stipula, anche se il titolo dice condizioni. Ha contraente, numero e le garanzie acquistate con massimale o franchigia, e spesso anche articoli e condizioni di quella polizza. Non è il certificato e non è la ricevuta. Va letto come polizza e il PDF resta il contratto.",
    "La quietanza, il certificato di assicurazione, l'atto di quietanza e la ricevuta di pagamento sono l'allegato di scadenza. Il contratto di polizza è il documento della stipula, con garanzie, massimali e condizioni di quella polizza.",
    "schema è l'indice dello schema di polizza. Se manca, -1.",
    "condizioni è l'indice del documento che contiene le condizioni di assicurazione e la data di edizione. Se DIP, DIP aggiuntivo e condizioni sono nello stesso PDF, usa quel PDF. Se sono file separati, scegli quello delle condizioni, non il solo DIP. Se è un rinnovo con la sola quietanza, -1.",
    "quietanza è l'indice della quietanza, oppure -1.",
    "rinnovo è true solo quando il documento contrattuale è la sola quietanza.",
    "separati contiene solo documenti estranei alla polizza, per esempio libretto o carta di identità. Non inserire DIP, condizioni, schema o quietanza.",
    "codiceModelloCga e dataValiditaCondizioni si copiano dal documento condizioni, dalla riga di edizione o di inizio validità. Data in YYYY-MM-DD. Se non è stampata, stringa vuota. Non usare la decorrenza della copertura al posto della validità delle condizioni.",
    "Se non c'è né uno schema né una quietanza, schema è -1 e rinnovo è false.",
    blocks.join("\n\n"),
  ].join("\n");
}

function parsePlan(raw: string, count: number): Plan | null {
  const cleaned = raw.trim().replace(/^```json\s*/i, "").replace(/```$/i, "");
  try {
    const value = JSON.parse(cleaned) as Record<string, unknown>;
    const schema = asIndex(value.schema ?? value.polizza, count, true);
    const condizioni = asIndex(value.condizioni, count, true);
    const quietanza = asIndex(value.quietanza, count, true);
    const separati = Array.isArray(value.separati)
      ? value.separati.map((item) => asIndex(item, count, false)).filter((item) => item >= 0)
      : [];
    return {
      schema,
      condizioni,
      quietanza,
      rinnovo: value.rinnovo === true || (schema < 0 && quietanza >= 0),
      separati: Array.from(new Set(separati)),
      codiceModelloCga: asModel(value.codiceModelloCga),
      dataValiditaCondizioni: asIso(value.dataValiditaCondizioni),
    };
  } catch {
    return null;
  }
}

function asIndex(value: unknown, count: number, allowNone: boolean) {
  const number = typeof value === "number" ? value : Number(String(value ?? "").trim());
  if (!Number.isInteger(number)) return -1;
  if (number === -1 && allowNone) return -1;
  if (number < 0 || number >= count) return -1;
  return number;
}

function asModel(value: unknown) {
  return String(value ?? "")
    .trim()
    .replace(/\s+/g, "")
    .replace(/[^0-9A-Za-z_/-]/g, "")
    .slice(0, 40);
}

function asIso(value: unknown) {
  const text = String(value ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const match = text.match(/(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/);
  if (!match) return "";
  const year = match[3].length === 2 ? `20${match[3]}` : match[3];
  const month = match[2].padStart(2, "0");
  const day = match[1].padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function fileLabel(name: string) {
  return name.split(/[/\\]/).pop() || name;
}
