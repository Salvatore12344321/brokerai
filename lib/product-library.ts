import { incompleteContractMessage, inspectContract, mergePdf, readSetIdentity, setDocumentName, type PdfPart, type SetIdentity } from "@/lib/pdf-parts";
import { extractText } from "unpdf";
import { companiesMatch, namesMatch } from "@/lib/set-informativi";
import { indexSetPages } from "@/lib/set-pages";
import { createServerSupabase } from "@/lib/supabase-server";

type ServerClient = Awaited<ReturnType<typeof createServerSupabase>>;

type LibraryRow = {
  id: string;
  organizzazioneId: string;
  compagnia: string;
  prodotto: string;
  codice: string;
  validoDa: string;
  fileUrl: string;
  fileName: string;
  contrattoUrl: string;
};

export type LibraryResult = {
  id: string;
  message: string;
  prodotto?: string;
  validoDa?: string;
  incompleto?: boolean;
};

const SQL_HINT = "Esegui supabase_migration_v10_libreria.sql nel SQL Editor di Supabase.";

export async function ensureProductLibrary(
  supabase: ServerClient,
  input: {
    organizzazioneId: string;
    compagnia: string;
    prodotto: string;
    codice: string;
    validoDa: string;
    edizione?: string;
    setBytes: Uint8Array | null;
    setName: string;
    contrattoBytes: Uint8Array | null;
    contrattoName: string;
  },
): Promise<LibraryResult | null> {
  if (!input.setBytes?.byteLength && !input.contrattoBytes?.byteLength) return null;
  const rows = await loadRows(supabase);
  if (rows === "missing") return { id: "", message: SQL_HINT };
  const existing = rows.find((row) => sameEdition(row, input));
  if (existing) return completeExisting(supabase, existing, input);
  if (!input.compagnia || !input.prodotto || !input.validoDa) {
    return {
      id: "",
      message: "Non ho messo il set in libreria: servono compagnia, prodotto e data di validità delle condizioni.",
    };
  }
  return insertEdition(supabase, input);
}

export async function productFiles(parts: PdfPart[]) {
  const insieme = parts.find((part) => part.kind === "insieme");
  if (insieme) {
    return { setBytes: insieme.bytes, setName: "Set Informativo.pdf", contrattoBytes: null as Uint8Array | null, contrattoName: "" };
  }
  const dipBytes = await mergePdf(parts.filter((part) => part.kind === "dip").map((part) => part.bytes));
  const condizioniBytes = await mergePdf(parts.filter((part) => part.kind === "condizioni").map((part) => part.bytes));
  return {
    setBytes: dipBytes.byteLength ? dipBytes : null,
    setName: dipBytes.byteLength ? "Dip.pdf" : "",
    contrattoBytes: condizioniBytes.byteLength ? condizioniBytes : null,
    contrattoName: condizioniBytes.byteLength ? "Condizioni di assicurazione.pdf" : "",
  };
}

export async function saveLibraryDocuments(parts: PdfPart[], options?: { accettaIncompleto?: boolean }): Promise<LibraryResult | null> {
  const missing = parts.flatMap((part) => part.mancanti ?? []);
  if (parts.some((part) => part.incompleto) && !options?.accettaIncompleto) {
    return { id: "", incompleto: true, message: incompleteContractMessage(missing) };
  }
  const files = await productFiles(parts);
  if ((!files.setBytes && !files.contrattoBytes) || parts.some((part) => part.role === "schema" || part.role === "quietanza")) return null;
  const identity = await identityOf(files.setBytes ?? files.contrattoBytes ?? new Uint8Array());
  const prodotto = identity.prodottoDip || identity.prodotto;
  if (!identity.compagnia || !prodotto || !identity.validoDa) {
    return {
      id: "",
      prodotto,
      validoDa: identity.validoDa,
      message: "Non ho messo il set in libreria: nel DIP aggiuntivo servono compagnia, prodotto e data di validità.",
    };
  }
  const named = withIdentityName(files, identity);
  const supabase = await createServerSupabase();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (!userId) return { id: "", message: "Accedi all'agenzia per archiviare il set in libreria." };
  const profile = await supabase.from("profili_utenti").select("organizzazione_id").eq("id", userId).maybeSingle();
  if (!profile.data?.organizzazione_id) return { id: "", message: "Crea l'agenzia prima di archiviare il set." };
  const saved = await ensureProductLibrary(supabase, {
    organizzazioneId: profile.data.organizzazione_id,
    compagnia: identity.compagnia,
    prodotto,
    codice: "",
    validoDa: identity.validoDa,
    edizione: identity.edizione,
    setBytes: named.setBytes,
    setName: named.setName,
    contrattoBytes: named.contrattoBytes,
    contrattoName: named.contrattoName,
  });
  return saved ? { ...saved, prodotto, validoDa: identity.validoDa } : null;
}

export async function identityOf(bytes: Uint8Array): Promise<SetIdentity> {
  const empty: SetIdentity = { compagnia: "", prodotto: "", prodottoDip: "", prodottoCondizioni: "", validoDa: "", edizione: "", codice: "", accordo: true };
  if (!bytes.byteLength) return empty;
  try {
    const copy = Uint8Array.from(bytes);
    const read = await extractText(copy, { mergePages: true });
    const text = typeof read.text === "string" ? read.text : "";
    return readSetIdentity(text);
  } catch {
    return empty;
  }
}

export function withIdentityName(
  files: { setBytes: Uint8Array | null; setName: string; contrattoBytes: Uint8Array | null; contrattoName: string },
  identity: Pick<SetIdentity, "compagnia" | "prodotto" | "validoDa">,
) {
  const prefix = files.setName.startsWith("Dip") ? "Dip" : "Set Informativo";
  return {
    ...files,
    setName: files.setBytes?.byteLength ? setDocumentName(prefix, identity) : "",
    contrattoName: files.contrattoBytes?.byteLength ? setDocumentName("Condizioni di assicurazione", identity) : "",
  };
}

async function completeExisting(
  supabase: ServerClient,
  existing: LibraryRow,
  input: {
    organizzazioneId: string;
    compagnia: string;
    prodotto: string;
    codice: string;
    validoDa: string;
    edizione?: string;
    setBytes: Uint8Array | null;
    setName: string;
    contrattoBytes: Uint8Array | null;
    contrattoName: string;
  },
) {
  const incoming = input.setBytes?.byteLength ? input.setBytes : input.contrattoBytes;
  const incomingName = input.setBytes?.byteLength ? input.setName : input.contrattoName;
  if (!incoming?.byteLength || !incomingName) {
    return { id: existing.id, message: "Questo contratto è già presente." };
  }
  if (existing.organizzazioneId && existing.organizzazioneId !== input.organizzazioneId) {
    const label = incomingName.replace(/\.pdf$/i, "") || "Il fascicolo";
    return { id: existing.id, message: `${label} è già in libreria. Lo uso senza caricarlo di nuovo.` };
  }
  if (existing.fileUrl && !(await storedIsCut(supabase, existing.fileUrl))) {
    return { id: existing.id, message: `${incomingName.replace(/\.pdf$/i, "")} è già presente.` };
  }
  const path = await upload(supabase, input.organizzazioneId, existing.id, incomingName, incoming);
  if (!path) return { id: existing.id, message: "Non sono riuscito a sostituire il contratto tagliato." };
  const patch: Record<string, string> = {
    file_url: path,
    file_name: incomingName,
    contratto_url: "",
    contratto_name: "",
  };
  if (input.compagnia) patch.compagnia = input.compagnia;
  if (input.prodotto) {
    patch.prodotto = input.prodotto;
    patch.titolo_edizione = input.prodotto;
  }
  if (input.validoDa) patch.valido_da = input.validoDa;
  const updated = await writeRow(supabase, existing.id, patch);
  if (existing.fileUrl && existing.fileUrl !== path) await supabase.storage.from("documenti").remove([existing.fileUrl]);
  await indexSavedSet(supabase, input.organizzazioneId, existing.id, incoming);
  const label = incomingName.replace(/\.pdf$/i, "");
  if (!updated) return { id: existing.id, message: `Ho sostituito il contratto precedente, che era incompleto, con ${label}, ma la scheda in libreria non si è aggiornata.` };
  return { id: existing.id, message: `Ho sostituito il contratto precedente, che era incompleto, con ${label}.` };
}

async function storedIsCut(supabase: ServerClient, path: string) {
  const check = readStoredCut(supabase, path);
  const expired = new Promise<boolean>((resolve) => {
    setTimeout(() => resolve(false), 12000);
  });
  return Promise.race([check, expired]);
}

async function readStoredCut(supabase: ServerClient, path: string) {
  const saved = await supabase.storage.from("documenti").download(path);
  if (saved.error || !saved.data) return false;
  try {
    const bytes = new Uint8Array(await saved.data.arrayBuffer());
    const read = await extractText(bytes, { mergePages: false });
    const pages = (Array.isArray(read.text) ? read.text : [read.text ?? ""]).map((page) => page || "");
    const reading = inspectContract(pages);
    return reading.contract && !reading.complete;
  } catch {
    return false;
  }
}

async function insertEdition(
  supabase: ServerClient,
  input: {
    organizzazioneId: string;
    compagnia: string;
    prodotto: string;
    codice: string;
    validoDa: string;
    edizione?: string;
    setBytes: Uint8Array | null;
    setName: string;
    contrattoBytes: Uint8Array | null;
    contrattoName: string;
  },
): Promise<LibraryResult> {
  const id = crypto.randomUUID();
  const setPath = input.setBytes?.byteLength && input.setName
    ? await upload(supabase, input.organizzazioneId, id, input.setName, input.setBytes)
    : "";
  const contrattoPath = input.contrattoBytes?.byteLength && input.contrattoName
    ? await upload(supabase, input.organizzazioneId, id, input.contrattoName, input.contrattoBytes)
    : "";
  const fileUrl = setPath || contrattoPath;
  if (!fileUrl) return { id: "", message: "Non sono riuscito ad archiviare il PDF in libreria." };
  const payload: Record<string, unknown> = {
    id,
    organizzazione_id: input.organizzazioneId,
    compagnia: input.compagnia,
    prodotto: input.prodotto,
    titolo_edizione: input.prodotto,
    codice_modello_cga: null,
    valido_da: input.validoDa,
    file_url: fileUrl,
    file_name: setPath ? input.setName : input.contrattoName,
    contratto_url: contrattoPath || null,
    contratto_name: contrattoPath ? input.contrattoName : null,
  };
  let inserted = await supabase.from("set_informativi").insert(payload);
  if (inserted.error && /contratto_url|contratto_name/i.test(inserted.error.message)) {
    delete payload.contratto_url;
    delete payload.contratto_name;
    inserted = await supabase.from("set_informativi").insert(payload);
    if (!inserted.error) {
      await indexSavedSet(supabase, input.organizzazioneId, id, input.setBytes?.byteLength ? input.setBytes : input.contrattoBytes);
      return { id, message: `Set informativo archiviato in libreria. ${SQL_HINT}` };
    }
  }
  if (inserted.error && /codice_modello_cga/i.test(inserted.error.message)) {
    delete payload.codice_modello_cga;
    inserted = await supabase.from("set_informativi").insert(payload);
  }
  if (inserted.error) {
    console.error("libreria insert", inserted.error.message);
    await supabase.storage.from("documenti").remove([fileUrl, contrattoPath].filter(Boolean));
    return {
      id: "",
      message: /set_informativi|schema cache|relation|contratto_url/i.test(inserted.error.message)
        ? SQL_HINT
        : "Non sono riuscito a scrivere la libreria prodotti.",
    };
  }
  if (!inserted.error) {
    await indexSavedSet(supabase, input.organizzazioneId, id, input.setBytes?.byteLength ? input.setBytes : input.contrattoBytes);
  }
  return { id, message: libraryMessage(setPath ? input.setName : input.contrattoName) };
}

async function indexSavedSet(
  supabase: ServerClient,
  organizzazioneId: string,
  setId: string,
  bytes: Uint8Array | null,
) {
  if (!bytes?.byteLength) return;
  try {
    await indexSetPages(supabase, organizzazioneId, setId, bytes);
  } catch (error) {
    console.error("pagine set", error instanceof Error ? error.message : "indicizzazione non riuscita");
  }
}

function libraryMessage(fileName: string) {
  const label = fileName.replace(/\.pdf$/i, "") || "Documento di prodotto";
  return `${label} è in libreria, anche per gli altri intermediari. Vale per i contratti di questo prodotto emessi a partire da questa data e fino al set successivo.`;
}

async function writeRow(supabase: ServerClient, id: string, patch: Record<string, string>) {
  const updated = await supabase.from("set_informativi").update(patch).eq("id", id);
  if (!updated.error) return true;
  if (/contratto_url|contratto_name/i.test(updated.error.message)) {
    const plain = { ...patch };
    delete plain.contratto_url;
    delete plain.contratto_name;
    if (!Object.keys(plain).length) return false;
    const retry = await supabase.from("set_informativi").update(plain).eq("id", id);
    return !retry.error;
  }
  return false;
}

async function upload(supabase: ServerClient, organizzazioneId: string, id: string, name: string, bytes: Uint8Array) {
  const path = `${organizzazioneId}/set-informativi/${id}/${objectName(name)}`;
  const written = await writePdf(supabase, path, bytes);
  return written ? path : "";
}

export async function writePdf(supabase: ServerClient, path: string, bytes: Uint8Array) {
  if (bytes.byteLength < 5) return false;
  const body = Uint8Array.from(bytes);
  const payload = body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength);
  const uploaded = await supabase.storage.from("documenti").upload(path, payload, {
    contentType: "application/pdf",
    upsert: true,
  });
  if (uploaded.error) {
    console.error("storage pdf", uploaded.error.message);
    return false;
  }
  const saved = await supabase.storage.from("documenti").download(path);
  const head = saved.data ? new Uint8Array(await saved.data.slice(0, 5).arrayBuffer()) : new Uint8Array();
  const pdf = head[0] === 0x25 && head[1] === 0x50 && head[2] === 0x44 && head[3] === 0x46;
  if (saved.error || !pdf) {
    console.error("storage pdf", saved.error?.message || "il file salvato non è un PDF");
    await supabase.storage.from("documenti").remove([path]);
    return false;
  }
  return true;
}

export function objectName(name: string) {
  const clean = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9.]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  const file = clean.toLowerCase().endsWith(".pdf") ? clean : `${clean}.pdf`;
  return file.slice(0, 140);
}

async function loadRows(supabase: ServerClient): Promise<LibraryRow[] | "missing"> {
  const rich = await supabase
    .from("set_informativi")
    .select("id, organizzazione_id, compagnia, prodotto, codice_modello_cga, valido_da, file_url, file_name, contratto_url");
  const plain = rich.error
    ? await supabase.from("set_informativi").select("id, organizzazione_id, compagnia, prodotto, codice_modello_cga, valido_da, file_url, file_name")
    : rich;
  if (plain.error) {
    return /set_informativi|schema cache|relation/i.test(plain.error.message) ? "missing" : [];
  }
  return (plain.data ?? []).map((row) => ({
    id: row.id,
    organizzazioneId: "organizzazione_id" in row && typeof row.organizzazione_id === "string" ? row.organizzazione_id : "",
    compagnia: row.compagnia,
    prodotto: row.prodotto,
    codice: "codice_modello_cga" in row && typeof row.codice_modello_cga === "string" ? row.codice_modello_cga : "",
    validoDa: row.valido_da,
    fileUrl: row.file_url,
    fileName: row.file_name,
    contrattoUrl: "contratto_url" in row && typeof row.contratto_url === "string" ? row.contratto_url : "",
  }));
}

function sameEdition(
  row: LibraryRow,
  input: { compagnia: string; prodotto: string; codice: string; validoDa: string },
) {
  if (!input.prodotto || !input.compagnia || !sameValidity(row.validoDa, input.validoDa)) return false;
  return companiesMatch(row.compagnia, input.compagnia) && namesMatch(row.prodotto, input.prodotto);
}

function sameValidity(stored: string, incoming: string) {
  const left = stored.slice(0, 10);
  const right = incoming.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(left) || !/^\d{4}-\d{2}-\d{2}$/.test(right)) return false;
  if (left === right) return true;
  const [leftYear, leftMonth, leftDay] = left.split("-");
  const [rightYear, rightMonth, rightDay] = right.split("-");
  return leftYear === rightYear && leftMonth === rightMonth && (leftDay === "01" || rightDay === "01");
}
