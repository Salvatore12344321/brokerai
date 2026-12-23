"use server";

import { createHash } from "node:crypto";
import { askPolicyContract, fontiAnalizzate, type PolicyAnswer } from "@/lib/policy-question";
import { estrattiDelSet, notaConteggi, notaPagineAnalizzate, notaPdfIntero } from "@/lib/set-pages";
import { createServerSupabase } from "@/lib/supabase-server";
import { extractText } from "unpdf";

const MAX_BYTES = 20 * 1024 * 1024;

export async function askPolicy(
  polizzaId: string,
  question: string,
): Promise<{ ok: true; answer: PolicyAnswer; fonti: string } | { ok: false; error: string }> {
  const id = polizzaId.trim();
  const asked = question.replace(/\s+/g, " ").trim();
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, error: "Polizza non trovata." };
  if (asked.length < 8) return { ok: false, error: "Scrivi la domanda sul DIP o sul contratto." };
  if (asked.length > 2000) return { ok: false, error: "La domanda è troppo lunga." };

  const supabase = await createServerSupabase();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return { ok: false, error: "Accedi all'agenzia per interrogare la polizza." };

  const queryStarted = Date.now();
  console.time("chiedi:supabase");
  const rich = await supabase
    .from("polizze")
    .select("id, numero_polizza, compagnia, targa, scheda_polizza_url, set_informativo_id, codice_modello_cga")
    .eq("id", id)
    .maybeSingle();
  const policy = rich.error
    ? await supabase
        .from("polizze")
        .select("id, numero_polizza, compagnia, targa, scheda_polizza_url, set_informativo_id")
        .eq("id", id)
        .maybeSingle()
    : rich;
  if (policy.error || !policy.data) {
    console.timeEnd("chiedi:supabase");
    return { ok: false, error: "Polizza non trovata." };
  }

  const documents = await supabase
    .from("documenti")
    .select("tipo, storage_path, nome_file")
    .eq("polizza_id", id)
    .order("caricato_il", { ascending: false });
  if (documents.error) {
    console.timeEnd("chiedi:supabase");
    return { ok: false, error: "Non riesco a leggere il fascicolo della polizza." };
  }
  const contract = (documents.data ?? []).find((row) => row.tipo === "contratto" || row.nome_file === "Schema.pdf" || row.nome_file === "Contratto di polizza.pdf");

  const schedaPath = textOf(policy.data, "scheda_polizza_url") || contract?.storage_path || "";
  const setId = textOf(policy.data, "set_informativo_id");
  let masterRow: { data: Record<string, unknown> | null } = { data: null };
  if (setId) {
    const richSet = await supabase
      .from("set_informativi")
      .select("file_url, contratto_url, titolo_edizione, prodotto, organizzazione_id")
      .eq("id", setId)
      .maybeSingle();
    masterRow = richSet.error
      ? await supabase.from("set_informativi").select("file_url, titolo_edizione, prodotto").eq("id", setId).maybeSingle()
      : richSet;
  }
  const dipPath = masterRow.data ? textOf(masterRow.data, "file_url") : "";
  const condizioniPath = masterRow.data ? textOf(masterRow.data, "contratto_url") : "";
  const setSeparato = Boolean(condizioniPath && condizioniPath !== dipPath);
  const orgId = masterRow.data ? textOf(masterRow.data, "organizzazione_id") : "";
  console.timeEnd("chiedi:supabase");
  console.log(`[chiedi] supabase ${Date.now() - queryStarted}ms`);

  const storageStarted = Date.now();
  console.time("chiedi:storage");
  const scheda = schedaPath ? await loadPdf(supabase, schedaPath, "contratto") : { error: "missing" as const };
  const estratto = setId && dipPath && orgId
    ? await estrattiDelSet(supabase, { setId, organizzazioneId: orgId, path: dipPath, domanda: asked })
    : { kind: "assente" as const };
  const [condizioni, setIntero] = await Promise.all([
    setSeparato ? loadPdf(supabase, condizioniPath, "condizioni") : Promise.resolve(null),
    estratto.kind === "assente" || estratto.kind === "intero"
      ? dipPath
        ? loadPdf(supabase, dipPath, "set")
        : Promise.resolve(null)
      : Promise.resolve(null),
  ]);
  console.timeEnd("chiedi:storage");
  console.log(`[chiedi] storage ${Date.now() - storageStarted}ms`);
  const setOk = estratto.kind === "pagine" || estratto.kind === "scan" || Boolean(setIntero && isReadyPdf(setIntero));
  const condizioniOk = Boolean(condizioni && isReadyPdf(condizioni));
  if (!isReadyPdf(scheda)) {
    return { ok: false, error: "Manca il Simplo della polizza. L'assistente si attiva solo se sono leggibili sia lo schema di polizza sia il Set Informativo collegato." };
  }
  if (!setId || !dipPath) {
    return {
      ok: false,
      error: "Manca il Set Informativo collegato. Collegarlo dalla Libreria fascicoli: l'assistente non legge lo schema di polizza al posto del fascicolo.",
    };
  }
  const setPronto = setIntero && isReadyPdf(setIntero) ? setIntero : null;
  const stessoPercorso = schedaPath === dipPath;
  const stessaMole = estratto.kind === "scan" && estratto.totale > 0 && estratto.totale === scheda.pagine && estratto.byteLength === scheda.byteLength;
  const stessoFile = stessoPercorso || stessaMole || Boolean(
    (estratto.kind === "scan" && estratto.impronta === scheda.impronta) ||
      (setPronto && setPronto.impronta === scheda.impronta),
  );
  const pagineSimplo = scheda.pagine;
  const pagineSet = estratto.kind === "pagine" || estratto.kind === "scan" ? estratto.totale : setPronto?.pagine ?? 0;
  console.log(`[chiedi] fonti simplo=${pagineSimplo} set=${pagineSet} stessoFile=${stessoFile ? "si" : "no"}`);
  if (stessoFile) {
    return {
      ok: false,
      error: `Il PDF in set_informativi.file_url è lo stesso file del Simplo (${pagineSimplo} pag.). In Libreria fascicoli sostituiscilo con il Set Informativo del prodotto.`,
    };
  }
  if (!setOk) {
    return { ok: false, error: "Il Set Informativo collegato non è leggibile. L'assistente non risponde usando solo la polizza." };
  }

  const modello = masterRow.data ? textOf(masterRow.data, "prodotto") || textOf(masterRow.data, "titolo_edizione") : "";
  const fonti = fontiAnalizzate({
    numero: policy.data.numero_polizza,
    compagnia: policy.data.compagnia,
    modello: modello || "set informativo",
  });
  const contratto = testoOppurePdf(scheda);
  const set = estratto.kind === "pagine"
    ? { testo: estratto.testo }
    : estratto.kind === "scan"
      ? { pdf: estratto.base64 }
      : setPronto
        ? testoOppurePdf(setPronto)
        : nessunDocumento();
  const condizioniSeparate = condizioniOk && condizioni && isReadyPdf(condizioni) ? testoOppurePdf(condizioni) : nessunDocumento();
  const dettaglio = estratto.kind === "pagine"
    ? notaPagineAnalizzate(estratto)
    : estratto.kind === "scan"
      ? notaPdfIntero(estratto.totale)
      : "";
  const pagineLette = notaConteggi(pagineSimplo, pagineSet, dettaglio);
  const answer = await askPolicyContract({
    contrattoPdf: contratto.pdf,
    contrattoTesto: contratto.testo,
    setPdf: set.pdf,
    setTesto: set.testo,
    setTotale: estratto.kind === "scan" ? estratto.totale : undefined,
    condizioniPdf: condizioniSeparate.pdf,
    condizioniTesto: condizioniSeparate.testo,
    question: asked,
    numero: policy.data.numero_polizza,
    compagnia: policy.data.compagnia,
    targa: policy.data.targa?.trim() ?? "",
  });
  if (!answer.ok) return answer;
  return { ok: true, answer: answer.answer, fonti: `${fonti}${pagineLette}` };
}

type PdfPronto = {
  base64: string;
  mimeType: string;
  text: string;
  pagine: number;
  byteLength: number;
  impronta: string;
};

function isReadyPdf(value: PdfPronto | { error: "missing" | "large" }): value is PdfPronto {
  return "base64" in value;
}

function nessunDocumento(): { pdf?: string; testo?: string } {
  return {};
}

function testoOppurePdf(file: { base64: string; text: string }): { pdf?: string; testo?: string } {
  if (file.text.length >= 1500) return { testo: file.text };
  return { pdf: file.base64 };
}

function textOf(row: object, key: string) {
  if (!(key in row)) return "";
  const value = (row as Record<string, unknown>)[key];
  return typeof value === "string" ? value.trim() : "";
}

const testiPronti = new Map<string, PdfPronto>();

async function loadPdf(
  supabase: Awaited<ReturnType<typeof createServerSupabase>>,
  path: string | null,
  ruolo: string,
) {
  if (!path) return { error: "missing" as const };
  const started = Date.now();
  const gia = testiPronti.get(path);
  if (gia) {
    console.log(`[chiedi] storage ${ruolo} cache ${Date.now() - started}ms testo=${(gia.text.length / 1024 / 1024).toFixed(2)}MB caratteri=${gia.text.length} pagine=${gia.pagine} invio=testo-intero`);
    return gia;
  }
  const downloaded = await supabase.storage.from("documenti").download(path);
  if (downloaded.error || !downloaded.data) return { error: "missing" as const };
  if (downloaded.data.size <= 0 || downloaded.data.size > MAX_BYTES) {
    return { error: downloaded.data.size > MAX_BYTES ? ("large" as const) : ("missing" as const) };
  }
  const bytes = new Uint8Array(await downloaded.data.arrayBuffer());
  const pdf = bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
  if (!pdf) return { error: "missing" as const };
  let text = "";
  let pagine = 0;
  try {
    const read = await extractText(Uint8Array.from(bytes), { mergePages: true });
    const raw = typeof read.text === "string" ? read.text : "";
    text = raw.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, 240000);
    pagine = read.totalPages || 0;
  } catch {
    text = "";
  }
  const pronto: PdfPronto = {
    base64: "",
    mimeType: "application/pdf",
    text,
    pagine,
    byteLength: bytes.byteLength,
    impronta: createHash("sha256").update(bytes).digest("hex"),
  };
  const rawMb = bytes.byteLength / 1024 / 1024;
  if (text.length >= 1500) {
    testiPronti.set(path, pronto);
    console.log(`[chiedi] storage ${ruolo} download ${Date.now() - started}ms pdf=${rawMb.toFixed(2)}MB testo=${(text.length / 1024 / 1024).toFixed(2)}MB caratteri=${text.length} pagine=${pagine} invio=testo-intero`);
    return pronto;
  }
  pronto.base64 = Buffer.from(bytes).toString("base64");
  console.log(`[chiedi] storage ${ruolo} download ${Date.now() - started}ms pdf=${rawMb.toFixed(2)}MB base64=${(pronto.base64.length / 1024 / 1024).toFixed(2)}MB caratteri=${text.length} pagine=${pagine} invio=pdf-base64-intero`);
  return pronto;
}
