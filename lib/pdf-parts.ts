import { PDFDocument } from "pdf-lib";
import { extractText } from "unpdf";
import { geminiModels } from "@/lib/gemini-channel";

export type PartRole = "set" | "contratto" | "quietanza" | "documento" | "schema" | "libretto" | "altro";

export type ProductKind = "insieme" | "dip" | "condizioni";

export type PdfPart = {
  role: PartRole;
  name: string;
  bytes: Uint8Array;
  whole: boolean;
  kind?: ProductKind;
  codice?: string;
  validoDa?: string;
  incompleto?: boolean;
  mancanti?: string[];
};

const NAMES: Record<Exclude<PartRole, "altro">, string> = {
  set: "Set Informativo.pdf",
  contratto: "Condizioni di assicurazione.pdf",
  quietanza: "Quietanza.pdf",
  documento: "Documento.pdf",
  schema: "Contratto di polizza.pdf",
  libretto: "Libretto.pdf",
};

type Mark = PartRole | "privacy" | "edizione";

export function isProductDocument(parts: PdfPart[]) {
  return parts.length > 0 && parts.every((part) => part.kind === "insieme" || part.kind === "dip" || part.kind === "condizioni");
}

export async function splitPdf(bytes: Uint8Array, fileName: string): Promise<PdfPart[]> {
  const original = Uint8Array.from(bytes);
  const source = await loadPdf(Uint8Array.from(original));
  if (!source) return [wholePart(original, "altro", safeName(fileName))];
  const texts = await pageTexts(Uint8Array.from(original));
  const pageCount = source.getPageCount();
  if (!texts.some((page) => page.trim())) {
    if (pageCount > 1) {
      const scanned = await splitScan(original, source, fileName, pageCount);
      if (scanned.length) return pageCount <= 20 && scanned.every((part) => part.kind) ? [wholePart(original, "schema", NAMES.schema)] : scanned;
    }
    return [wholePart(original, "altro", safeName(fileName))];
  }
  const reading = inspectContract(texts);
  if (reading.contract) {
    const dip = hasDipMarker(texts);
    return [{
      role: dip ? "set" : "contratto",
      name: dip ? "Set Informativo.pdf" : "Condizioni di assicurazione.pdf",
      bytes: original,
      whole: true,
      kind: dip ? "insieme" : "condizioni",
      incompleto: !reading.complete,
      mancanti: reading.missing,
      ...validityIn(texts.join("\n")),
    }];
  }
  const held = heldPolicyRole(texts);
  if (held) return [wholePart(original, held, NAMES[held])];
  return partsFromText(source, texts, original, fileName);
}

function textLines(text: string) {
  return text.split(/\n/).map((line) => line.trim()).filter(Boolean);
}

function definitionCount(text: string) {
  let count = 0;
  for (const line of textLines(text)) {
    if (/^(compagnia|prodotto|contraente)\s*:/i.test(line)) continue;
    if (/^[A-ZÀ-Ù][^:\n]{2,42}:\s+\S/.test(line)) count += 1;
    else if (/^[A-ZÀ-Ù][A-Za-zÀ-ù'’]+(?:\s+[a-zà-ù'’]+){0,5}\s+[A-ZÀ-Ù][a-zà-ù]/.test(line) && line.length < 180 && !/^glossario\b/i.test(line)) count += 1;
  }
  return count;
}

function hasGlossary(texts: string[]) {
  return texts.some((page, index) => {
    const heading = textLines(page).some((line) => /^glossario\b/i.test(line) && line.length < 40);
    if (!heading) return false;
    return definitionCount(texts.slice(index, index + 8).join("\n")) >= 4;
  });
}

function articleNumbers(text: string) {
  const found: string[] = [];
  for (const line of textLines(text)) {
    const labeled = line.match(/^art(?:icolo|\.)\s*(\d{1,2}(?:\.\d{1,2}){0,3})\b/i);
    const plain = line.match(/^(\d{1,2}(?:\.\d{1,2}){0,3})\s+[A-ZÀ-Ù]/);
    const number = labeled?.[1] ?? plain?.[1];
    if (!number) continue;
    const parts = number.split(".").map(Number);
    if (parts[0] > 30 || parts.some((part) => part > 40)) continue;
    found.push(number);
  }
  return found;
}

function hasConsecutiveSeries(numbers: string[]) {
  const groups = new Map<string, Set<number>>();
  for (const number of numbers) {
    const parts = number.split(".").map(Number);
    const key = parts.slice(0, -1).join(".");
    const leaf = parts[parts.length - 1];
    if (!groups.has(key)) groups.set(key, new Set());
    groups.get(key)!.add(leaf);
  }
  for (const set of groups.values()) {
    const values = [...set].sort((left, right) => left - right);
    let run = 1;
    for (let index = 1; index < values.length; index += 1) {
      if (values[index] === values[index - 1] + 1) {
        run += 1;
        if (run >= 4) return true;
      } else if (values[index] !== values[index - 1]) run = 1;
    }
  }
  return false;
}

function indexEntryLines(page: string) {
  return textLines(page).filter((line) => /^art(?:icolo|\.)\s*\d/i.test(line) || (/^\d{1,2}(?:\.\d{1,2}){0,3}\s+[A-ZÀ-Ù]/.test(line) && /\.{3,}/.test(line)));
}

function indexPages(texts: string[]) {
  const pages: number[] = [];
  texts.forEach((page, index) => {
    if (indexEntryLines(page).length < 4) return;
    const titled = textLines(page).some((line) => /^(indice|sommario)\b/i.test(line) && line.length < 40);
    const leaders = (page.match(/\.{4,}/g) || []).length;
    if (titled || leaders >= 6) pages.push(index);
  });
  return pages;
}

export function inspectContract(texts: string[]) {
  const contract = hasGlossary(texts) && hasConsecutiveSeries(articleNumbers(texts.join("\n")));
  const listed = indexPages(texts);
  if (!contract || !listed.length) return { contract, complete: true, missing: [] as string[] };
  const last = listed[listed.length - 1];
  const wanted = [...new Set(listed.flatMap((index) => articleNumbers(indexEntryLines(texts[index]).join("\n"))))];
  const after = new Set(articleNumbers(texts.slice(last + 1).join("\n")));
  const missing = wanted.filter((number) => !after.has(number));
  return { contract, complete: missing.length === 0, missing };
}

export function incompleteContractMessage(missing: string[]) {
  const last = missing[missing.length - 1] ?? "";
  const count = missing.length === 1 ? "1 articolo elencato non compare" : `${missing.length} articoli elencati non compaiono`;
  return `Il contratto è incompleto: dopo l'indice ${count}, fino all'articolo ${last}. Inserirlo ugualmente?`;
}

function hasDipMarker(texts: string[]) {
  return texts.some((page) => dipMarker(page));
}

function dipMarker(text: string) {
  const flat = text.replace(/\s+/g, " ").toLowerCase();
  if (/documento informativo precontrattuale|\bdip\s+aggiuntivo\b|\bdip\s+danni\b/.test(flat)) return true;
  return text.split(/\n/).some((line) => /^\s*dip\s*$/i.test(line));
}

export function looksLikePolicySchedule(text: string) {
  const flat = text.replace(/\s+/g, " ").trim().toLowerCase();
  if (!flat || flat.length > 40000) return false;
  if (/documento informativo precontrattuale|\bdip\s+aggiuntivo\b|\bdip\s+danni\b/.test(flat)) return false;
  if (/\b(indice|sommario)\b/.test(flat) && (flat.match(/\bart\.?\s*\d+/gi)?.length ?? 0) >= 8) return false;
  const contraente = /\bcontraente\b/.test(flat);
  const numero = /numero\s+polizza|n[\.°]\s*polizza|polizza\s+n[°.]?|\bpolizza\b/.test(flat);
  const premio = /\bpremio\b/.test(flat);
  const periodo = /inizio\s+copertura|fine\s+copertura|inizio\s+contratto|fine\s+contratto|\bdecorrenza\b|\bscadenza\b/.test(flat);
  return contraente && numero && (premio || periodo);
}

export function heldPolicyRole(texts: string[]): "schema" | "quietanza" | null {
  if (inspectContract(texts).contract) return null;
  const pages = texts.filter((page) => page.trim());
  if (!pages.length || pages.length > 12) return null;
  if (receiptTitle(pages[0])) return "quietanza";
  const all = pages.join("\n");
  if (guaranteeSchedule(all) && personalPolicy(all)) return "schema";
  if (looksLikePolicySchedule(all)) return "schema";
  return null;
}

function receiptTitle(page: string) {
  const flat = page.replace(/\s+/g, " ").toLowerCase();
  if (/certificato di assicurazione|certificato di polizza|certificato assicurativo|atto di quietanza|ricevuta di pagamento/.test(flat)) return true;
  return textLines(page).some((line) => line.length < 80 && /^(atto di )?quietanza\b|^ricevuta di pagamento\b|^certificato di (assicurazione|polizza)\b/i.test(line));
}

function personalPolicy(text: string) {
  const flat = text.replace(/\s+/g, " ").toLowerCase();
  return /\bcontraente\b/.test(flat) && /numero\s+polizza|polizza\s+n|n[\.°]\s*polizza|\bpolizza\b/.test(flat);
}

function guaranteeSchedule(text: string) {
  const flat = text.replace(/\s+/g, " ").toLowerCase();
  const listed = /dettaglio garanzie|garanzie incluse|garanzie previste|sezione garanzie/.test(flat);
  const heading = textLines(text).some((line) => line.length < 40 && /^garanzie\b/i.test(line));
  const limits = /massimal|somma assicurata|franchigia|scoperto/.test(flat);
  return (listed || heading) && limits;
}

function isPolicySchedule(texts: string[]) {
  return heldPolicyRole(texts) === "schema";
}

async function partsFromText(source: PDFDocument, texts: string[], bytes: Uint8Array, fileName: string): Promise<PdfPart[]> {
  const content = texts.map((page, index) => (page.trim() ? index : -1)).filter((index) => index >= 0);
  const groups = new Map<PartRole, number[]>();
  const order: PartRole[] = [];
  let current: PartRole | null = null;
  const cover: number[] = [];

  for (let index = 0; index < texts.length; index += 1) {
    if (!texts[index].trim()) continue;
    if (isPageNumber(texts[index])) {
      const next = nextMark(texts, index + 1);
      const nextRole = next === "privacy" ? "set" : next === "edizione" ? "contratto" : next;
      if (nextRole) add(groups, order, nextRole, index);
      else if (current) add(groups, order, current, index);
      continue;
    }
    if (dipMarker(texts[index])) {
      add(groups, order, "set", index);
      current = "set";
      continue;
    }
    const mark = heading(texts[index]);
    if (mark === "privacy") {
      add(groups, order, "set", index);
      current = "set";
      continue;
    }
    if (mark === "edizione") {
      const role: PartRole = groups.has("contratto") || current === "contratto" ? "contratto" : current ?? "contratto";
      add(groups, order, role, index);
      current = role;
      continue;
    }
    if (mark) {
      add(groups, order, mark, index);
      current = mark;
      continue;
    }
    if (current) add(groups, order, current, index);
    else cover.push(index);
  }

  if (cover.length && groups.has("set")) groups.get("set")!.unshift(...cover);
  else if (cover.length && current) groups.get(current)!.unshift(...cover);

  if (!order.length) return [wholePart(bytes, "altro", safeName(fileName))];
  const edition = validityIn(texts.join("\n"));
  const hasDip = groups.has("set");
  const hasCondizioni = groups.has("contratto");
  const others = order.filter((role) => role !== "set" && role !== "contratto");
  if (hasDip && hasCondizioni && !others.length) {
    return [{ role: "set", name: "Set Informativo.pdf", bytes, whole: true, kind: "insieme", ...edition }];
  }
  if (hasDip && !hasCondizioni && !others.length) {
    return [{ role: "set", name: "Dip.pdf", bytes, whole: true, kind: "dip", ...edition }];
  }
  if (!hasDip && hasCondizioni && !others.length) {
    const reading = inspectContract(texts);
    if (!reading.contract) {
      const held = heldPolicyRole(texts);
      return [wholePart(bytes, held ?? "altro", held ? NAMES[held] : safeName(fileName))];
    }
    return [{ role: "contratto", name: "Condizioni di assicurazione.pdf", bytes, whole: true, kind: "condizioni", incompleto: !reading.complete, mancanti: reading.missing, ...edition }];
  }
  if (hasDip && hasCondizioni) {
    groups.set("set", unique([...(groups.get("set") ?? []), ...(groups.get("contratto") ?? [])]));
    groups.delete("contratto");
    const at = order.indexOf("contratto");
    if (at >= 0) order.splice(at, 1);
  }
  const pieces = order.map((role) => ({ role, pages: unique(groups.get(role) ?? []) })).filter((part) => part.pages.length);
  const only = pieces.length === 1 && pieces[0].pages.length === content.length;
  if (only && pieces[0].role === "altro") return [wholePart(bytes, "altro", safeName(fileName))];
  const together = hasDip && hasCondizioni;
  return Promise.all(
    pieces.map(async (part) => ({
      role: part.role,
      name: part.role === "altro" ? safeName(fileName) : productName(part.role, together),
      bytes: await slice(source, part.pages),
      whole: only,
      kind: productKind(part.role, together),
      ...edition,
    })),
  );
}

function productName(role: PartRole, together: boolean) {
  if (role === "set") return together ? "Set Informativo.pdf" : "Dip.pdf";
  if (role === "contratto") return "Condizioni di assicurazione.pdf";
  if (role === "altro") return "documento.pdf";
  return NAMES[role];
}

function productKind(role: PartRole, together: boolean): ProductKind | undefined {
  if (role === "set") return together ? "insieme" : "dip";
  if (role === "contratto") return "condizioni";
  return undefined;
}

function add(groups: Map<PartRole, number[]>, order: PartRole[], role: PartRole, page: number) {
  if (!groups.has(role)) {
    groups.set(role, []);
    order.push(role);
  }
  groups.get(role)!.push(page);
}

function unique(pages: number[]) {
  return [...new Set(pages)].sort((left, right) => left - right);
}

function isPageNumber(text: string) {
  return /^\d+\s+di\s+\d+$/i.test(text.replace(/\s+/g, " ").trim());
}

function nextMark(texts: string[], start: number): Mark | null {
  for (let index = start; index < texts.length; index += 1) {
    if (!texts[index].trim() || isPageNumber(texts[index])) continue;
    return heading(texts[index]);
  }
  return null;
}

function heading(text: string): Mark | null {
  const head = text.replace(/\s+/g, " ").trim().slice(0, 320).toLowerCase();
  if (!head) return null;
  if (/documento informativo precontrattuale aggiuntivo|dip aggiuntivo/.test(head)) return "set";
  if (/documento informativo precontrattuale|\bdip danni\b/.test(head)) return "set";
  if (/condizioni di assicurazione/.test(head)) return "contratto";
  if (/informativa al cliente|informativa privacy|trattamento dei dati personali/.test(head)) return "privacy";
  if (/certificato di assicurazione|certificato di polizza|certificato assicurativo|atto di quietanza|ricevuta di pagamento|quietanza di (incasso|rinnovo|premio|pagamento)|^\s*quietanza\b/.test(head)) return "quietanza";
  if (/carta d'identit|carta di identit|patente di guida|passaporto|stato di famiglia/.test(head)) return "documento";
  if (/schema di polizza|simplo di polizza|^simplo\b|contratto di polizza/.test(head)) return "schema";
  if (/carta di circolazione|libretto di circolazione/.test(head)) return "libretto";
  if (/modello\s+[a-z0-9]/.test(head) && /ed\.?\s*\d/.test(head) && head.length < 160) return "edizione";
  return null;
}

export async function mergePdf(chunks: Uint8Array[]) {
  const present = chunks.filter((chunk) => chunk.byteLength > 0);
  if (!present.length) return new Uint8Array();
  if (present.length === 1) return present[0];
  const out = await PDFDocument.create();
  for (const chunk of present) {
    const source = await PDFDocument.load(chunk, { ignoreEncryption: true });
    const pages = await out.copyPages(source, source.getPageIndices());
    pages.forEach((page) => out.addPage(page));
  }
  return new Uint8Array(await out.save());
}

async function slice(source: PDFDocument, pages: number[]) {
  const out = await PDFDocument.create();
  const copied = await out.copyPages(source, pages);
  copied.forEach((page) => out.addPage(page));
  return new Uint8Array(await out.save());
}

function wholePart(bytes: Uint8Array, role: PartRole, name: string): PdfPart {
  return { role, name, bytes, whole: true };
}

async function loadPdf(bytes: Uint8Array) {
  try {
    return await PDFDocument.load(bytes, { ignoreEncryption: true });
  } catch {
    return null;
  }
}

async function pageTexts(bytes: Uint8Array) {
  try {
    const result = await extractText(bytes, { mergePages: false });
    return Array.isArray(result.text) ? result.text : [result.text];
  } catch {
    return [];
  }
}

async function splitScan(bytes: Uint8Array, source: PDFDocument, fileName: string, pages: number): Promise<PdfPart[]> {
  const plan = await askRanges(bytes, fileName, pages);
  if (!plan.ranges.length) return [];
  const groups = new Map<PartRole, number[]>();
  const order: PartRole[] = [];
  for (const range of plan.ranges) {
    for (let page = range.da; page <= range.a; page += 1) {
      const index = page - 1;
      if (index >= 0 && index < pages) add(groups, order, range.ruolo, index);
    }
  }
  if (!order.length) return [];
  const edition = { codice: plan.codice, validoDa: plan.validoDa };
  const together = plan.ranges.some((range) => range.kind === "insieme") || (plan.ranges.some((range) => range.kind === "dip") && plan.ranges.some((range) => range.kind === "condizioni"));
  if (together && groups.has("contratto")) {
    groups.set("set", unique([...(groups.get("set") ?? []), ...(groups.get("contratto") ?? [])]));
    groups.delete("contratto");
    const at = order.indexOf("contratto");
    if (at >= 0) order.splice(at, 1);
    if (!order.includes("set")) order.unshift("set");
  }
  const otherRoles = order.filter((role) => role !== "set" && role !== "contratto");
  if (together && !otherRoles.length) {
    return [{ ...wholePart(bytes, "set", "Set Informativo.pdf"), kind: "insieme", ...edition }];
  }
  if (order.length === 1 && (groups.get(order[0])?.length ?? 0) >= pages) {
    const role = order[0];
    const kind = plan.ranges.find((range) => range.ruolo === role)?.kind;
    const name = role === "altro" ? safeName(fileName) : kind === "condizioni" ? "Condizioni di assicurazione.pdf" : kind === "dip" ? "Dip.pdf" : kind === "insieme" ? "Set Informativo.pdf" : NAMES[role];
    return [{ ...wholePart(bytes, role, name), kind, ...edition }];
  }
  return Promise.all(
    order.map(async (role) => ({
      role,
      name: role === "altro" ? safeName(fileName) : productName(role, together),
      bytes: await slice(source, unique(groups.get(role) ?? [])),
      whole: false,
      kind: together && role === "set" ? "insieme" : plan.ranges.find((range) => range.ruolo === role)?.kind,
      ...edition,
    })),
  );
}

async function askRanges(bytes: Uint8Array, fileName: string, pages: number) {
  const empty = { ranges: [] as Array<{ ruolo: PartRole; da: number; a: number; kind?: ProductKind }>, codice: "", validoDa: "" };
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  if (!apiKey || bytes.byteLength > 4_000_000) return empty;
  const prompt = [
    `Il PDF «${fileName}» ha ${pages} pagine. Può essere un solo documento oppure più documenti uniti.`,
    "Le pagine si indicano da 1, estremi compresi.",
    "Il set informativo si riconosce dal DIP, dal DIP aggiuntivo o dal documento informativo precontrattuale. Se nel PDF c'è un DIP, è un set: insieme alle condizioni se ci sono anche quelle.",
    "Se DIP, DIP aggiuntivo e condizioni di assicurazione sono nello stesso PDF, un solo intervallo ruolo insieme su tutte le pagine. Non dividerli.",
    "ruolo schema: il contratto di polizza personale rilasciato alla stipula. Può chiamarsi polizza, simplo, contratto di polizza o condizioni. Contiene contraente, numero di polizza e le garanzie acquistate con massimale, somma assicurata o franchigia. Spesso stampa anche articoli e condizioni di quella polizza: resta schema, non è il fascicolo generale. Si legge come una quietanza e il PDF si archivia come contratto.",
    "ruolo quietanza: certificato di assicurazione, certificato di polizza, atto di quietanza, ricevuta di pagamento o quietanza. È l'allegato di ogni scadenza: contraente, numero di polizza, premio, scadenze, frazionamento e, per l'auto, la targa. Resta quietanza anche se riassume le garanzie.",
    "Solo il fascicolo generale, di molte decine di pagine e senza i dati di una polizza precisa, ha un glossario e un indice di articoli. Se quell'indice elenca articoli che poi mancano, il fascicolo è incompleto.",
    "ruolo dip: il file contiene solo il DIP o il DIP aggiuntivo, senza le condizioni di assicurazione e senza i dati della polizza.",
    "ruolo condizioni: il fascicolo generale delle condizioni, senza contraente, senza numero di polizza e senza il premio di quella polizza. Se ci sono contraente, numero e massimali della polizza, non è condizioni: è schema.",
    "ruolo documento: carta d'identità, patente, passaporto o stato di famiglia. ruolo libretto: carta di circolazione.",
    "codiceModelloCga è il codice modello stampato, per esempio SI/07265/000/00000/C. dataValiditaCondizioni è la data di edizione, per esempio Ed. 15/01/2024, in YYYY-MM-DD. Se non è stampata, stringa vuota.",
    'Rispondi con JSON: {"parti":[{"ruolo":"insieme","da":1,"a":2}],"codiceModelloCga":"","dataValiditaCondizioni":""}',
  ].join("\n");
  const schema = {
    type: "object",
    properties: {
      parti: {
        type: "array",
        items: {
          type: "object",
          properties: { ruolo: { type: "string" }, da: { type: "integer" }, a: { type: "integer" } },
          required: ["ruolo", "da", "a"],
        },
      },
      codiceModelloCga: { type: "string" },
      dataValiditaCondizioni: { type: "string" },
    },
    required: ["parti", "codiceModelloCga", "dataValiditaCondizioni"],
  };
  for (const model of geminiModels(process.env.GEMINI_MODEL || "gemini-3.5-flash-lite")) {
    let response: Response;
    try {
      response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
          signal: AbortSignal.timeout(90_000),
          body: JSON.stringify({
            contents: [
              {
                role: "user",
                parts: [
                  { text: prompt },
                  { inlineData: { mimeType: "application/pdf", data: Buffer.from(bytes).toString("base64") } },
                ],
              },
            ],
            generationConfig: { temperature: 0, responseMimeType: "application/json", responseSchema: schema },
          }),
        },
      );
    } catch {
      continue;
    }
    if (!response.ok) continue;
    const payload = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const raw = payload.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("\n") ?? "";
    const parsed = parseRanges(raw, pages);
    if (parsed.ranges.length) return parsed;
  }
  return empty;
}

function parseRanges(raw: string, pages: number) {
  try {
    const value = JSON.parse(raw.trim().replace(/^```json\s*/i, "").replace(/```$/i, "")) as {
      parti?: Array<{ ruolo?: string; da?: number; a?: number }>;
      codiceModelloCga?: string;
      dataValiditaCondizioni?: string;
    };
    const edition = editionIn(`${value.codiceModelloCga ?? ""}\n${value.dataValiditaCondizioni ?? ""}`);
    return {
      ranges: (value.parti ?? [])
        .map((part) => {
          const seen = classifyRole(part.ruolo);
          return {
            ruolo: seen.role,
            kind: seen.kind,
            da: Math.max(1, Math.trunc(Number(part.da) || 1)),
            a: Math.min(pages, Math.trunc(Number(part.a) || pages)),
          };
        })
        .filter((part) => part.a >= part.da),
      codice: edition.codice || String(value.codiceModelloCga ?? "").replace(/\s+/g, "").toUpperCase(),
      validoDa: edition.validoDa || asIso(value.dataValiditaCondizioni),
    };
  } catch {
    return { ranges: [], codice: "", validoDa: "" };
  }
}

function editionLabel(iso: string) {
  const [year, month] = iso.slice(0, 10).split("-");
  const name = MONTHS[Number(month) - 1];
  if (!year || !name) return "";
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${year}`;
}

function modelBeside(text: string, at: number) {
  const lineStart = text.lastIndexOf("\n", Math.max(0, at - 1));
  const lineEnd = text.indexOf("\n", at);
  const window = text.slice(lineStart + 1, lineEnd === -1 ? text.length : lineEnd);
  const match = window.match(/Mod(?:ello)?\.?\s+([A-Z][A-Z0-9]*(?:\s*[/]\s*[A-Z0-9]+)+|[A-Z][A-Z0-9]*(?:_[A-Za-z0-9]+)+)/);
  return match?.[1]?.replace(/\s+/g, "") ?? "";
}

function isoDate(day: string, month: string, year: string) {
  const dd = day.padStart(2, "0");
  const mm = month.padStart(2, "0");
  if (Number(mm) < 1 || Number(mm) > 12 || Number(dd) < 1 || Number(dd) > 31) return "";
  return `${year}-${mm}-${dd}`;
}

export function editionIn(text: string) {
  const found: { codice: string; validoDa: string }[] = [];
  const full = /\b(?:edizione|ed\.?)\s+(\d{1,2})\s*[/\-.]\s*(\d{1,2})\s*[/\-.]\s*(\d{4})/gi;
  for (const match of text.matchAll(full)) {
    if (!match[1] || !match[2] || !match[3] || match.index == null) continue;
    const validoDa = isoDate(match[1], match[2], match[3]);
    if (validoDa) found.push({ codice: modelBeside(text, match.index), validoDa });
  }
  const monthYear = /\bedizione\s+(\d{1,2})\s*[/\-.]\s*(\d{4})\b/gi;
  for (const match of text.matchAll(monthYear)) {
    if (!match[1] || !match[2] || match.index == null || Number(match[1]) < 1 || Number(match[1]) > 12) continue;
    found.push({ codice: modelBeside(text, match.index), validoDa: `${match[2]}-${match[1].padStart(2, "0")}-01` });
  }
  const chosen = found.find((item) => item.codice.includes("/") || item.codice.includes("_")) ?? found[0];
  if (!chosen) return { codice: "", validoDa: "", edizione: "" };
  return { codice: chosen.codice, validoDa: chosen.validoDa, edizione: editionLabel(chosen.validoDa) };
}

const MONTHS = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"] as const;

export function validityIn(text: string) {
  const edition = editionIn(text);
  if (edition.validoDa) return edition;
  const found = text.match(
    /(?:edizione|validit[àa])[^\n]{0,40}\b(gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|novembre|dicembre)\s+(\d{4})/i,
  );
  if (!found?.[1] || !found[2]) return edition;
  const month = String(MONTHS.indexOf(found[1].toLowerCase() as (typeof MONTHS)[number]) + 1).padStart(2, "0");
  const validoDa = `${found[2]}-${month}-01`;
  return { ...edition, validoDa, edizione: editionLabel(validoDa) };
}

export function italianDate(iso: string) {
  const [year, month, day] = iso.slice(0, 10).split("-");
  const name = MONTHS[Number(month) - 1];
  if (!year || !name || !day) return "";
  return `${Number(day)} ${name} ${year}`;
}

export type SetIdentity = {
  compagnia: string;
  prodotto: string;
  prodottoDip: string;
  prodottoCondizioni: string;
  validoDa: string;
  edizione: string;
  codice: string;
  accordo: boolean;
};

export function readSetIdentity(text: string): SetIdentity {
  const flat = text.replace(/\r/g, "");
  const dip = dipAggiuntivo(flat);
  const compagnia =
    dip.compagnia ||
    shortCompany(
      flat.match(/compagnia:\s*(.+?)\s+prodotto\s*:/i)?.[1] ??
        flat.match(/\b([A-ZÀ-Ü][\wÀ-Ü'.-]+(?:\s+[A-ZÀ-Ü][\wÀ-Ü'.-]+){0,2})\s+Assicurazioni\b/)?.[0] ??
        "",
    );
  return {
    compagnia,
    prodotto: dip.prodotto,
    prodottoDip: dip.prodotto,
    prodottoCondizioni: "",
    validoDa: dip.validoDa,
    edizione: "",
    codice: "",
    accordo: true,
  };
}

function dipAggiuntivo(text: string) {
  const empty = { prodotto: "", validoDa: "", compagnia: "" };
  for (const head of text.matchAll(/documento informativo precontrattuale aggiuntivo|dip aggiuntivo/gi)) {
    if (head.index == null) continue;
    const from = Math.max(0, head.index - 500);
    const chunk = text.slice(from, head.index + 1800);
    const productAt = chunk.search(/prodotto\s*[:“"]/i);
    if (productAt < 0) continue;
    const prodotto = dipProduct(chunk.slice(productAt, productAt + 220));
    const validoDa = dipDate(chunk.slice(productAt, productAt + 420));
    if (!prodotto || !validoDa) continue;
    const compagnia = dipCompany(chunk.slice(Math.max(0, productAt - 350), productAt));
    return { prodotto, validoDa, compagnia };
  }
  return empty;
}

function dipCompany(before: string) {
  const labeled = before.match(/compagnia:\s*(.+)$/i)?.[1] ?? "";
  if (labeled) return shortCompany(labeled);
  const found = [...before.matchAll(/([A-ZÀ-Ü][\wÀ-Ü'.]+(?:\s+[A-ZÀ-Ü][\wÀ-Ü'.]+){0,1})\s+(?:Assicurazioni|Insurance)/gi)];
  return shortCompany(found.at(-1)?.[0] ?? "");
}

function dipProduct(chunk: string) {
  const quoted = chunk.match(/prodotto\s*:?\s*[“"«']\s*([^”"»']{2,90})/i);
  if (quoted?.[1]) return tidy(quoted[1]);
  const plain = chunk.match(/prodotto\s*:\s*([^<\n]{2,90}?)(?=\s+data\b|\s+il\s+presente|\s+ultima\b|\s*<|$)/i);
  return tidy(plain?.[1] ?? "");
}

function dipDate(chunk: string) {
  const lead = "data(?:\\s+di\\s+aggiornamento)?|realizzato\\s+il|ultima\\s+edizione\\s+disponibile|edizione";
  const numeric = chunk.match(new RegExp(`(?:${lead})[^0-9]{0,80}(\\d{1,2})\\s*[\\/\\-.]\\s*(\\d{1,2})\\s*[\\/\\-.]\\s*(\\d{4})`, "i"));
  if (numeric?.[1] && numeric[2] && numeric[3]) return isoDate(numeric[1], numeric[2], numeric[3]);
  const written = chunk.match(
    new RegExp(
      `(?:${lead})[^0-9]{0,80}(\\d{1,2})\\s+(gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|novembre|dicembre)\\s+(\\d{4})`,
      "i",
    ),
  );
  if (!written?.[1] || !written[2] || !written[3]) return "";
  const month = String(MONTHS.indexOf(written[2].toLowerCase() as (typeof MONTHS)[number]) + 1);
  return isoDate(written[1], month, written[3]);
}

export function setDocumentName(prefix: string, identity: Pick<SetIdentity, "compagnia" | "prodotto" | "validoDa">) {
  const body = [prefix, identity.compagnia, identity.prodotto, italianDate(identity.validoDa)]
    .filter(Boolean)
    .join(" ")
    .replace(/[\\/:*?"<>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 140);
  return `${body || prefix}.pdf`;
}

function tidy(value: string) {
  return value.replace(/\s+/g, " ").replace(/[“”"«»]+/g, "").trim();
}

function shortCompany(value: string) {
  return value
    .replace(/\b(s\.?\s*p\.?\s*a\.?|s\.?\s*r\.?\s*l\.?|assicurazioni|assicurazione)\b\.?/gi, " ")
    .replace(/[.\s]+/g, " ")
    .trim();
}

function asIso(value: string | undefined) {
  const text = String(value ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  return editionIn(text).validoDa;
}

function classifyRole(value: string | undefined): { role: PartRole; kind?: ProductKind } {
  if (value === "insieme") return { role: "set", kind: "insieme" };
  if (value === "dip" || value === "set" || value === "privacy") return { role: "set", kind: "dip" };
  if (value === "condizioni" || value === "contratto") return { role: "contratto", kind: "condizioni" };
  if (value === "quietanza" || value === "documento" || value === "schema" || value === "libretto") return { role: value };
  return { role: "altro" };
}

function safeName(fileName: string) {
  const base = (fileName.split(/[/\\]/).pop() ?? "documento.pdf").replace(/[^\w.\- ()]+/g, "_");
  return base.toLowerCase().endsWith(".pdf") ? base : `${base}.pdf`;
}
