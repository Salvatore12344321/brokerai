import { findAcquisitionMemories, listProduttori, lookupAgencyCodes } from "@/app/actions/portfolio";
import { collaborazioneGiaRegistrata } from "@/lib/anagrafiche";
import { looksLikeSchemaProvvigioni, parseIncomingDocument, type DocumentKind } from "@/lib/document-intake";
import { applySharedContract, attachToExistingPolicy, contractSharedFields, directProductFields, prodottoUtile } from "@/lib/policy-attach";
import { incompleteContractMessage, isProductDocument, splitPdf, type PdfPart } from "@/lib/pdf-parts";
import { saveLibraryDocuments } from "@/lib/product-library";
import { matchPrintedIntermediary } from "@/lib/rui";
import { editionValidOn, listCatalogProducts } from "@/lib/set-informativi";

const MAX_BYTES = 20 * 1024 * 1024;
const KINDS = new Set<DocumentKind>(["polizza", "libretto", "identita", "mandato", "altro"]);

export async function POST(request: Request) {
  try {
    return await readIncomingPolicy(request);
  } catch (error) {
    console.error("parse-policy", error instanceof Error ? error.name : "errore");
    return Response.json({ error: "Non riesco a leggere questo PDF. Riprova tra poco." }, { status: 422 });
  }
}

async function readIncomingPolicy(request: Request) {
  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File)) {
    return Response.json({ error: "Seleziona un documento." }, { status: 400 });
  }

  const mimeType = mimeOf(file);
  if (!mimeType) {
    return Response.json({ error: "Sono accettati PDF, JPG e PNG." }, { status: 400 });
  }
  if (file.size === 0 || file.size > MAX_BYTES) {
    return Response.json({ error: "Il file è vuoto oppure supera 20 MB." }, { status: 413 });
  }

  const forzaRaw = String(form.get("forza") ?? "");
  let forza = KINDS.has(forzaRaw as DocumentKind) ? (forzaRaw as DocumentKind) : null;
  let bytes = new Uint8Array(await file.arrayBuffer());
  let fileName = file.name;
  // Tabella/schema provvigioni: non passare da split polizza / libreria prodotti.
  if (!forza && looksLikeSchemaProvvigioni("", fileName)) {
    forza = "mandato";
  }
  let paper: PdfPart | null = null;
  if (mimeType === "application/pdf" && !forza) {
    const parts = await splitPdf(bytes, file.name);
    paper = parts.find((part) => part.role === "schema" || part.role === "quietanza") ?? null;
    if (isProductDocument(parts) && parts.some((part) => part.incompleto)) {
      if (form.get("saltaIncompleto") === "1") {
        return Response.json({ tipo: "libreria", titolo: "Contratto non inserito", message: "Il contratto incompleto non è stato inserito." });
      }
      if (form.get("accettaIncompleto") !== "1") {
        return Response.json({ tipo: "incompleto", message: incompleteContractMessage(parts.flatMap((part) => part.mancanti ?? [])) });
      }
    }
    const library = await saveLibraryDocuments(parts, { accettaIncompleto: form.get("accettaIncompleto") === "1" });
    if (library) {
      return Response.json({ tipo: "libreria", titolo: "Libreria prodotti", message: library.message });
    }
    const schema = parts.find((part) => part.role === "schema");
    if (schema && !schema.whole) {
      bytes = Uint8Array.from(schema.bytes);
      fileName = schema.name;
    }
  }
  const parsed = await parseIncomingDocument({
    bytes,
    fileName,
    mimeType,
    base64Data: Buffer.from(bytes).toString("base64"),
    forza,
  });
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 422 });
  if (parsed.result.tipo !== "polizza") return Response.json(parsed.result);
  const draft = parsed.result.draft;
  if (paper && (paper.role === "schema" || paper.role === "quietanza")) {
    const attached = await attachToExistingPolicy({
      bytes: paper.bytes,
      role: paper.role,
      compagnia: draft.compagnia,
      numeroPolizza: draft.numeroPolizza,
      decorrenza: draft.decorrenza,
      scadenza: draft.scadenza,
    });
    if (attached) return Response.json({ tipo: "libreria", titolo: "Polizza già presente", message: attached.message });
  }
  const stampato = draft.prodotto;
  const precedente = await contractSharedFields(draft.compagnia, draft.numeroPolizza).catch(() => null);
  const candidato = prodottoUtile(stampato, draft.compagnia) || precedente?.prodotto.trim() || "";
  if (precedente) applySharedContract(draft, precedente);
  const emptyMemoria = { ramo: null, codiceRamo: null, aliquotaRca: null, aliquotaAccessorie: null };
  const agenziaStampata = String(draft.agenziaEmittente || "").trim();
  const indirizzoStampato = String(draft.indirizzoAgenzia || "").trim();
  const [memorie, produttori, codici, catalogo, intermediarioTrovato] = await Promise.all([
    findAcquisitionMemories(draft.compagnia, [draft.prodotto, candidato]).catch(() => new Map()),
    listProduttori().catch(() => []),
    lookupAgencyCodes(draft.compagnia, draft.codiceAgenzia, draft.codiceSubagenzia).catch(() => null),
    listCatalogProducts().catch(() => []),
    agenziaStampata && indirizzoStampato
      ? matchPrintedIntermediary(agenziaStampata, indirizzoStampato)
          .catch(() => null)
          .then(async (match) => {
            if (match?.rui) return match;
            const retry = await matchPrintedIntermediary(agenziaStampata, indirizzoStampato, { bypassCache: true }).catch(() => null);
            if (retry?.rui) return retry;
            const salvata = await collaborazioneGiaRegistrata(agenziaStampata).catch(() => null);
            return salvata?.rui ? salvata : null;
          })
      : Promise.resolve(null),
  ]);
  const memoria = memorie.get(String(draft.prodotto || "").trim()) ?? emptyMemoria;
  const memoriaDiretta = memorie.get(String(candidato || "").trim()) ?? emptyMemoria;
  const edizione = editionValidOn(catalogo, draft.compagnia, draft.prodotto, draft.decorrenza);
  if (edizione) draft.decorrenzaOriginaria = edizione.validoDa;
  const edizioneDiretta = editionValidOn(catalogo, draft.compagnia, candidato, draft.decorrenza);
  const campi = directProductFields({
    compagnia: draft.compagnia,
    stampato,
    precedente,
    memoria: memoriaDiretta,
    validita: edizioneDiretta?.validoDa ?? "",
  });
  const diretto = {
    ...campi,
    aliquotaRca: memoriaDiretta?.aliquotaRca ?? null,
    aliquotaAccessorie: memoriaDiretta?.aliquotaAccessorie ?? null,
  };
  return Response.json({ ...parsed.result, memoria, produttori, codici, catalogo, diretto, intermediarioTrovato });
}

function mimeOf(file: File) {
  const name = file.name.toLowerCase();
  if (file.type === "application/pdf" || name.endsWith(".pdf")) return "application/pdf";
  if (file.type === "image/png" || name.endsWith(".png")) return "image/png";
  if (file.type === "image/jpeg" || file.type === "image/jpg" || name.endsWith(".jpg") || name.endsWith(".jpeg")) {
    return "image/jpeg";
  }
  return "";
}
