import { createServerSupabase } from "@/lib/supabase-server";

export type InformativeSet = {
  id: string;
  compagnia: string;
  prodotto: string;
  titolo: string;
  codice: string;
  fileLabel: string;
  condizioniLabel: string;
  periodo: string;
  note: string;
};

export type SetMatch =
  | { status: "missing" }
  | { status: "none" }
  | {
      status: "linked";
      id: string;
      titolo: string;
      codice: string;
      via: "continuita" | "codice" | "decorrenza";
      codiceAssente?: string;
      codiceDiverso?: string;
    };

type SetCandidate = {
  id: string;
  compagnia: string;
  prodotto: string;
  titolo_edizione: string;
  codice_modello_cga: string | null;
  valido_da: string;
  valido_a: string | null;
};

type HistoryRow = {
  decorrenza: string;
  set_informativo_id: string | null;
  codice_modello_cga: string | null;
};

const STOP = new Set(["spa", "srl", "sas", "snc", "assicurazioni", "assicurazione", "compagnia", "gruppo"]);

export type CatalogProduct = {
  compagnia: string;
  prodotto: string;
  validoDa: string;
  validoA: string;
};

let catalogHasValidoA: boolean | null = null;

export async function listCatalogProducts(): Promise<CatalogProduct[]> {
  const supabase = await createServerSupabase();
  const rich =
    catalogHasValidoA === false
      ? await supabase.from("set_informativi").select("compagnia, prodotto, valido_da")
      : await supabase.from("set_informativi").select("compagnia, prodotto, valido_da, valido_a");
  if (rich.error && catalogHasValidoA !== false && /valido_a/i.test(rich.error.message)) {
    catalogHasValidoA = false;
    const plain = await supabase.from("set_informativi").select("compagnia, prodotto, valido_da");
    if (plain.error || !plain.data) return [];
    return plain.data.flatMap((row) => {
      const compagnia = row.compagnia?.trim() ?? "";
      const prodotto = row.prodotto?.trim() ?? "";
      const validoDa = (row.valido_da ?? "").slice(0, 10);
      return compagnia && prodotto && validoDa ? [{ compagnia, prodotto, validoDa, validoA: "" }] : [];
    });
  }
  if (rich.error || !rich.data) return [];
  catalogHasValidoA = catalogHasValidoA === false ? false : true;
  return rich.data.flatMap((row) => {
    const compagnia = row.compagnia?.trim() ?? "";
    const prodotto = row.prodotto?.trim() ?? "";
    const validoDa = (row.valido_da ?? "").slice(0, 10);
    const validoA = "valido_a" in row && typeof row.valido_a === "string" ? row.valido_a.slice(0, 10) : "";
    return compagnia && prodotto && validoDa ? [{ compagnia, prodotto, validoDa, validoA }] : [];
  });
}

export function editionValidOn(rows: CatalogProduct[], compagnia: string, prodotto: string, decorrenza: string) {
  const day = decorrenza.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !compagnia.trim() || !prodotto.trim()) return null;
  const valid = rows.filter((row) => {
    if (!companiesMatch(row.compagnia, compagnia) || !productsMatch(row.prodotto, prodotto)) return false;
    if (row.validoDa > day) return false;
    if (row.validoA && row.validoA < day) return false;
    return true;
  });
  valid.sort((left, right) => right.validoDa.localeCompare(left.validoDa));
  return valid[0] ?? null;
}

export async function loadInformativeSets(): Promise<{ rows: InformativeSet[]; error: string | null }> {
  const supabase = await createServerSupabase();
  const listed = await supabase
    .from("set_informativi")
    .select("id, compagnia, prodotto, titolo_edizione, codice_modello_cga, valido_da, valido_a, note, creato_il, file_name, contratto_url, contratto_name")
    .order("creato_il", { ascending: false });
  const rows = listed.error
    ? (
        await supabase
          .from("set_informativi")
          .select("id, compagnia, prodotto, titolo_edizione, valido_da, valido_a, note, creato_il, file_name")
          .order("creato_il", { ascending: false })
      )
    : listed;
  if (rows.error) {
    return {
      rows: [],
      error: /set_informativi|schema cache|relation/i.test(rows.error.message)
        ? "Esegui supabase_migration_v6_set_informativi.sql e poi supabase_migration_v7_cga.sql nel SQL Editor di Supabase."
        : rows.error.message,
    };
  }
  return {
    rows: (rows.data ?? []).map((row) => ({
      id: row.id,
      compagnia: row.compagnia,
      prodotto: row.prodotto,
      titolo: row.titolo_edizione,
      codice: "codice_modello_cga" in row && typeof row.codice_modello_cga === "string" ? row.codice_modello_cga : "",
      fileLabel: pdfLabel("file_name" in row ? row.file_name : "", "Set Informativo"),
      condizioniLabel:
        "contratto_url" in row && typeof row.contratto_url === "string" && row.contratto_url.length > 0
          ? pdfLabel("contratto_name" in row ? row.contratto_name : "", "Condizioni di assicurazione")
          : "",
      periodo: periodLabel(row.valido_da, row.valido_a),
      note: row.note?.trim() ?? "",
    })),
    error: null,
  };
}

function pdfLabel(value: unknown, fallback: string) {
  const text = typeof value === "string" ? value.replace(/\.pdf$/i, "").trim() : "";
  return text || fallback;
}

export async function findMatchingSet(
  supabase: Awaited<ReturnType<typeof createServerSupabase>>,
  input: {
    compagnia: string;
    prodotto: string;
    decorrenza: string;
    decorrenzaOriginaria: string;
    numeroPolizza: string;
    codiceModelloCga: string;
  },
): Promise<SetMatch> {
  const loaded = await loadCandidates(supabase);
  if (loaded.status === "missing") return { status: "missing" };
  const sets = loaded.rows;
  const history = await loadHistory(supabase, input.numeroPolizza);
  const origin = input.decorrenzaOriginaria || earliest(history.map((row) => row.decorrenza)) || input.decorrenza;
  const incoming = modelCode(input.codiceModelloCga);
  const previous = history
    .filter((row) => row.set_informativo_id)
    .sort((left, right) => left.decorrenza.localeCompare(right.decorrenza))[0];

  if (previous?.set_informativo_id) {
    const previousSet = sets.find((row) => row.id === previous.set_informativo_id);
    const previousCode = modelCode(previous.codice_modello_cga || previousSet?.codice_modello_cga || "");
    const titolo = previousSet?.titolo_edizione || "fascicolo già associato";
    const diverso = incoming && previousCode && incoming !== previousCode ? incoming : "";
    return {
      status: "linked",
      id: previous.set_informativo_id,
      titolo,
      codice: previousCode,
      via: "continuita",
      ...(diverso ? { codiceDiverso: diverso } : {}),
    };
  }

  if (incoming) {
    const byCode = sets.filter((row) => modelCode(row.codice_modello_cga || "") === incoming);
    const chosen = byDate(byCode, origin)[0] ?? byCode[0];
    if (chosen) {
      return { status: "linked", id: chosen.id, titolo: chosen.titolo_edizione, codice: incoming, via: "codice" };
    }
  }

  if (!origin) return { status: "none" };
  const temporal = byDate(
    sets.filter(
      (row) =>
        companiesMatch(row.compagnia, input.compagnia) &&
        productsMatch(row.prodotto, input.prodotto) &&
        row.valido_da <= origin &&
        (!row.valido_a || row.valido_a >= origin),
    ),
    origin,
  )[0];
  return temporal
    ? { status: "linked", id: temporal.id, titolo: temporal.titolo_edizione, codice: incoming, via: "decorrenza" }
    : { status: "none" };
}

async function loadCandidates(
  supabase: Awaited<ReturnType<typeof createServerSupabase>>,
): Promise<{ status: "ok"; rows: SetCandidate[] } | { status: "missing" }> {
  const rich = await supabase
    .from("set_informativi")
    .select("id, compagnia, prodotto, titolo_edizione, codice_modello_cga, valido_da, valido_a");
  const plain = rich.error
    ? await supabase.from("set_informativi").select("id, compagnia, prodotto, titolo_edizione, valido_da, valido_a")
    : rich;
  if (plain.error) {
    return /set_informativi|schema cache|relation/i.test(plain.error.message) ? { status: "missing" } : { status: "ok", rows: [] };
  }
  return {
    status: "ok",
    rows: (plain.data ?? []).map((row) => ({
      id: row.id,
      compagnia: row.compagnia,
      prodotto: row.prodotto,
      titolo_edizione: row.titolo_edizione,
      codice_modello_cga: "codice_modello_cga" in row && typeof row.codice_modello_cga === "string" ? row.codice_modello_cga : null,
      valido_da: row.valido_da,
      valido_a: row.valido_a,
    })),
  };
}

async function loadHistory(
  supabase: Awaited<ReturnType<typeof createServerSupabase>>,
  numeroPolizza: string,
): Promise<HistoryRow[]> {
  if (!numeroPolizza) return [];
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (!userId) return [];
  const profile = await supabase.from("profili_utenti").select("organizzazione_id").eq("id", userId).maybeSingle();
  const organizzazioneId = profile.data?.organizzazione_id;
  if (!organizzazioneId) return [];
  const rich = await supabase
    .from("polizze")
    .select("decorrenza, set_informativo_id, codice_modello_cga")
    .eq("organizzazione_id", organizzazioneId)
    .eq("numero_polizza", numeroPolizza);
  const plain = rich.error
    ? await supabase
        .from("polizze")
        .select("decorrenza, set_informativo_id")
        .eq("organizzazione_id", organizzazioneId)
        .eq("numero_polizza", numeroPolizza)
    : rich;
  if (plain.error || !plain.data) return [];
  return plain.data.map((row) => ({
    decorrenza: row.decorrenza,
    set_informativo_id: "set_informativo_id" in row && typeof row.set_informativo_id === "string" ? row.set_informativo_id : null,
    codice_modello_cga: "codice_modello_cga" in row && typeof row.codice_modello_cga === "string" ? row.codice_modello_cga : null,
  }));
}

function byDate(rows: SetCandidate[], origin: string) {
  return rows
    .filter((row) => !origin || (row.valido_da <= origin && (!row.valido_a || row.valido_a >= origin)))
    .sort((left, right) => right.valido_da.localeCompare(left.valido_da));
}

function earliest(dates: string[]) {
  return dates.filter(Boolean).sort()[0] ?? "";
}

function modelCode(value: string | null | undefined) {
  return (value ?? "").toUpperCase().replace(/[^0-9A-Z_]/g, "");
}

export function namesMatch(stored: string, incoming: string) {
  return sameName(stored, incoming);
}

export function productsMatch(stored: string, incoming: string) {
  const left = productKey(stored);
  const right = productKey(incoming);
  return left.length > 0 && left === right;
}

export function companiesMatch(stored: string, incoming: string) {
  if (sameCompany(stored, incoming)) return true;
  const left = companyParts(stored);
  const right = companyParts(incoming);
  if (left.length < 2 && right.length < 2) return false;
  return left.some((part) => right.some((other) => sameCompany(part, other)));
}

function productKey(value: string) {
  const key = tokens(value).join(" ").replace(/\bcondominio pi\b/g, "condominio piu");
  if (/\bcondominio piu\b/.test(key)) return "unipolsai condominio piu";
  return key;
}

function sameCompany(stored: string, incoming: string) {
  const left = companyTokens(stored);
  const right = companyTokens(incoming);
  if (left.join(" ") === right.join(" ")) return left.length > 0;
  if (!left.length || !right.length) return false;
  const [small, large] = left.length <= right.length ? [left, right] : [right, left];
  return small.every((token) => large.includes(token));
}

function companyTokens(value: string) {
  return tokens(value).map((token) => (token === "unipolsai" ? "unipol" : token));
}

function companyParts(value: string) {
  return value
    .split(/\s*\/\s*/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function sameName(stored: string, incoming: string) {
  const left = tokens(stored);
  const right = tokens(incoming);
  if (left.join(" ") === right.join(" ")) return left.length > 0;
  if (!left.length || !right.length) return false;
  const [small, large] = left.length <= right.length ? [left, right] : [right, left];
  return small.every((token) => large.includes(token));
}

function tokens(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter((token) => token.length > 1 && !STOP.has(token));
}

function periodLabel(from: string, to: string | null) {
  const start = formatDay(from);
  if (!to) return `dal ${start}`;
  return `dal ${start} al ${formatDay(to)}`;
}

function formatDay(value: string) {
  const [year, month, day] = value.slice(0, 10).split("-");
  if (!year || !month || !day) return value;
  return `${day}/${month}/${year}`;
}
