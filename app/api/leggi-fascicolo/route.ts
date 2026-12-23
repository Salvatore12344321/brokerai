import { findAcquisitionMemories, listProduttori, lookupAgencyCodes } from "@/app/actions/portfolio";
import { collaborazioneGiaRegistrata } from "@/lib/anagrafiche";
import { incompleteContractMessage, isProductDocument, splitPdf, type PdfPart } from "@/lib/pdf-parts";
import { parsePolicyDocument, type PolicyDraft } from "@/lib/policy";
import { readPolicyBundle, type BundleFile } from "@/lib/policy-bundle";
import { applySharedContract, attachToExistingPolicy, contractSharedFields, directProductFields, prodottoUtile } from "@/lib/policy-attach";
import { saveLibraryDocuments } from "@/lib/product-library";
import { matchPrintedIntermediary } from "@/lib/rui";
import { editionValidOn, listCatalogProducts } from "@/lib/set-informativi";

const MAX_BYTES = 20 * 1024 * 1024;
const MAX_FILES = 12;

export async function POST(request: Request) {
  const form = await request.formData();
  const incoming = form.getAll("file").filter((item): item is File => item instanceof File);
  if (incoming.length < 2) {
    return Response.json({ ok: false, dividi: true }, { status: 200 });
  }
  if (incoming.length > MAX_FILES) {
    return Response.json({ ok: false, error: "La cartella ha troppi documenti da confrontare insieme." }, { status: 413 });
  }

  const files: BundleFile[] = [];
  for (const file of incoming) {
    const mimeType = mimeOf(file);
    if (!mimeType) return Response.json({ ok: false, error: "Sono accettati PDF, JPG e PNG." }, { status: 400 });
    if (file.size === 0 || file.size > MAX_BYTES) {
      return Response.json({ ok: false, error: "Un file è vuoto oppure supera 20 MB." }, { status: 413 });
    }
    const buffer = Buffer.from(await file.arrayBuffer());
    files.push({
      name: file.name,
      mimeType,
      bytes: new Uint8Array(buffer),
      base64Data: buffer.toString("base64"),
    });
  }

  const splits = await Promise.all(
    files.map((file) => (file.mimeType === "application/pdf" ? splitPdf(file.bytes, file.name) : Promise.resolve([] as PdfPart[]))),
  );
  const accept = form.get("accettaIncompleto") === "1";
  const skip = form.get("saltaIncompleto") === "1";
  const incomplete = splits.flat().filter((part) => part.incompleto);
  if (incomplete.length && !accept && !skip) {
    return Response.json({ ok: true, incompleto: true, message: incompleteContractMessage(incomplete.flatMap((part) => part.mancanti ?? [])) });
  }
  const keep = files.map((_, index) => index).filter((index) => !isProductDocument(splits[index] ?? []));
  const notes: string[] = [];
  let denominazione = "";
  for (const parts of splits) {
    if (!isProductDocument(parts)) continue;
    if (skip && parts.some((part) => part.incompleto)) continue;
    const saved = await saveLibraryDocuments(parts, { accettaIncompleto: accept });
    if (saved?.incompleto) return Response.json({ ok: true, incompleto: true, message: saved.message });
    if (saved?.prodotto) denominazione = saved.prodotto;
    if (saved?.message) notes.push(saved.message);
  }
  if (!keep.length) {
    if (skip) return Response.json({ ok: true, libreria: true, titolo: "Contratto non inserito", message: "Il contratto incompleto non è stato inserito." });
    if (notes.length) return Response.json({ ok: true, libreria: true, titolo: "Libreria prodotti", message: notes.join(" ") });
    const library = await saveLibraryDocuments(splits.flat(), { accettaIncompleto: accept });
    if (library?.incompleto) return Response.json({ ok: true, incompleto: true, message: library.message });
    if (library) return Response.json({ ok: true, libreria: true, titolo: "Libreria prodotti", message: library.message });
    return Response.json({ ok: false, dividi: true });
  }

  const policyFiles = keep.map((index) => files[index]);
  let draft: PolicyDraft;
  let policyIndex = keep[0];
  let quietanzaIndex = -1;
  let renewal = false;
  let separateIndexes: number[] = [];
  if (policyFiles.length === 1) {
    const only = splits[keep[0]] ?? [];
    renewal = only.length > 0 && only.every((part) => part.role === "quietanza");
    draft = await parsePolicyDocument({
      bytes: policyFiles[0].bytes,
      fileName: policyFiles[0].name,
      mimeType: policyFiles[0].mimeType,
      base64Data: policyFiles[0].base64Data,
    });
    if (renewal) {
      draft.decorrenzaOriginaria = "";
      draft.codiceModelloCga = "";
      draft.lettura = "Quietanza di rinnovo. Le condizioni di assicurazione restano quelle della sottoscrizione, finché il numero di polizza non viene sostituito.";
    }
  } else {
    const local = localPolicyChoice(splits, keep);
    if (local) {
      const source = files[local.policyIndex];
      draft = await parsePolicyDocument({
        bytes: source.bytes,
        fileName: source.name,
        mimeType: source.mimeType,
        base64Data: source.base64Data,
      });
      policyIndex = local.policyIndex;
      quietanzaIndex = local.quietanzaIndex;
      renewal = local.renewal;
      separateIndexes = local.separateIndexes;
      if (renewal) {
        draft.decorrenzaOriginaria = "";
        draft.codiceModelloCga = "";
        draft.lettura = "Quietanza di rinnovo. Le condizioni di assicurazione restano quelle della sottoscrizione, finché il numero di polizza non viene sostituito.";
      }
    } else {
      const bundle = await readPolicyBundle(policyFiles);
      if (!bundle.ok) {
        const library = await saveLibraryDocuments(splits.flat());
        if (library) return Response.json({ ok: true, libreria: true, titolo: "Libreria prodotti", message: library.message });
        return Response.json({ ok: false, dividi: bundle.dividi === true, error: bundle.error || "" });
      }
      draft = bundle.draft;
      policyIndex = keep[bundle.policyIndex] ?? keep[0];
      quietanzaIndex = bundle.quietanzaIndex >= 0 ? (keep[bundle.quietanzaIndex] ?? -1) : -1;
      renewal = bundle.renewal;
      separateIndexes = bundle.separateIndexes.flatMap((index) => {
        const origin = keep[index];
        return origin === undefined ? [] : [origin];
      });
    }
  }
  const prodottoQuietanza = draft.prodotto;
  if (!draft.prodotto.trim() && denominazione) draft.prodotto = denominazione;
  if (notes.length) draft.lettura = [draft.lettura, ...notes].filter(Boolean).join(" ");
  const papers = splits.flat().filter((part) => part.role === "schema" || part.role === "quietanza");
  if (papers.length) {
    const linked: string[] = [];
    for (const paper of papers) {
      if (paper.role !== "schema" && paper.role !== "quietanza") continue;
      const attached = await attachToExistingPolicy({
        bytes: paper.bytes,
        role: paper.role,
        compagnia: draft.compagnia,
        numeroPolizza: draft.numeroPolizza,
        decorrenza: draft.decorrenza,
        scadenza: draft.scadenza,
      });
      if (attached) linked.push(attached.message);
    }
    if (linked.length) {
      return Response.json({ ok: true, libreria: true, titolo: "Polizza già presente", message: linked.join(" ") });
    }
  }
  const stampato = prodottoQuietanza;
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
  return Response.json({
    ok: true,
    file: policyIndex,
    condizioni: -1,
    quietanza: quietanzaIndex,
    rinnovo: renewal,
    separati: separateIndexes,
    scheda: { tipo: "polizza", draft, memoria, produttori, codici, catalogo, rinnovo: renewal, diretto, intermediarioTrovato },
  });
}

function localPolicyChoice(splits: PdfPart[][], keep: number[]) {
  const roleOf = (index: number) => {
    const parts = splits[index] ?? [];
    if (parts.some((part) => part.role === "schema")) return "schema";
    if (parts.length > 0 && parts.every((part) => part.role === "quietanza")) return "quietanza";
    if (parts.some((part) => part.role === "libretto" || part.role === "documento")) return "separato";
    return "sconosciuto";
  };
  const schema = keep.find((index) => roleOf(index) === "schema");
  const quietanza = keep.find((index) => roleOf(index) === "quietanza");
  const policyIndex = schema ?? quietanza;
  if (policyIndex === undefined) return null;
  return {
    policyIndex,
    quietanzaIndex: quietanza !== undefined && quietanza !== policyIndex ? quietanza : -1,
    renewal: schema === undefined,
    separateIndexes: keep.filter((index) => roleOf(index) === "separato"),
  };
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
