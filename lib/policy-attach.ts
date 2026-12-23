import { revalidatePath } from "next/cache";
import { etichettaCliente } from "@/lib/catalog";
import { writePdf } from "@/lib/product-library";
import { companiesMatch, productsMatch } from "@/lib/set-informativi";
import { createServerSupabase } from "@/lib/supabase-server";

type PaperRole = "schema" | "quietanza";

type PolicyHit = {
  id: string;
  organizzazione_id: string;
  compagnia: string;
  numero_polizza: string;
  decorrenza: string;
  scadenza: string;
  contraente_id: string;
  scheda_polizza_url?: string | null;
  quietanza_url?: string | null;
};

export async function attachToExistingPolicy(input: {
  bytes: Uint8Array;
  role: PaperRole;
  compagnia: string;
  numeroPolizza: string;
  decorrenza: string;
  scadenza: string;
}): Promise<{ message: string } | null> {
  const compagnia = input.compagnia.trim();
  const numero = input.numeroPolizza.trim();
  const decorrenza = input.decorrenza.slice(0, 10);
  const scadenza = input.scadenza.slice(0, 10);
  if (!compagnia || !numero || !iso(decorrenza) || !iso(scadenza) || input.bytes.byteLength < 5) return null;

  const supabase = await createServerSupabase();
  const organizzazioneId = await currentOrganization(supabase);
  if (!organizzazioneId) return null;
  const listed = await supabase
    .from("polizze")
    .select("id, organizzazione_id, compagnia, numero_polizza, decorrenza, scadenza, contraente_id, scheda_polizza_url, quietanza_url")
    .eq("organizzazione_id", organizzazioneId)
    .eq("decorrenza", decorrenza)
    .eq("scadenza", scadenza);
  const rows = (listed.error ? [] : listed.data ?? []) as PolicyHit[];
  const hit = rows.find((row) => samePolicyNumber(row.numero_polizza, numero) && companiesMatch(row.compagnia, compagnia));
  if (!hit) return null;

  const quietanza = input.role === "quietanza";
  const column = quietanza ? "quietanza_url" : "scheda_polizza_url";
  const stored = String(hit[column] ?? "").trim();
  const number = hit.numero_polizza;
  const period = `dal ${italianDay(decorrenza)} al ${italianDay(scadenza)}`;
  if (stored) {
    return {
      message: quietanza
        ? `La polizza ${number} è già inserita per il periodo ${period} e la quietanza risulta già caricata. La polizza non verrà registrata.`
        : `La polizza ${number} è già inserita per il periodo ${period} e il contratto risulta già caricato. La polizza non verrà registrata.`,
    };
  }

  const name = quietanza ? "Quietanza.pdf" : "Contratto di polizza.pdf";
  const path = `${hit.organizzazione_id}/${hit.id}/${crypto.randomUUID()}/${name}`;
  const written = await writePdf(supabase, path, input.bytes);
  if (!written) {
    return { message: `Ho trovato la polizza ${number}, ma non sono riuscito a caricare il PDF.` };
  }
  await supabase.from("documenti").insert({
    organizzazione_id: hit.organizzazione_id,
    cliente_id: hit.contraente_id,
    polizza_id: hit.id,
    tipo: quietanza ? "quietanza" : "contratto",
    nome_file: name,
    storage_path: path,
    mime_type: "application/pdf",
    dimensione_byte: input.bytes.byteLength,
  });
  const updated = await supabase.from("polizze").update({ [column]: path }).eq("id", hit.id);
  if (updated.error) {
    return { message: `Ho trovato la polizza ${number}, ma non sono riuscito ad allegare il PDF.` };
  }
  revalidatePath("/");
  revalidatePath("/polizze");
  return {
    message: quietanza
      ? `La polizza ${number} è già inserita per il periodo ${period}. Ho caricato la quietanza, che mancava.`
      : `La polizza ${number} è già inserita per il periodo ${period}. Ho caricato il contratto, che mancava.`,
  };
}

type ContinuityRow = {
  id: string;
  compagnia: string;
  numero_polizza: string;
  decorrenza: string;
  scadenza: string;
  prossima_scadenza_rata?: string | null;
  frazionamento?: string | null;
  scheda_polizza_url?: string | null;
  polizza_precedente_id?: string | null;
};

const CADENZE: Record<string, number> = {
  mensile: 1,
  trimestrale: 3,
  quadrimestrale: 4,
  semestrale: 6,
  annuale: 12,
};

export async function findContinuingPolicy(input: {
  compagnia: string;
  numeroPolizza: string;
  decorrenza: string;
  scadenza: string;
  prossimaScadenza?: string;
  frazionamento?: string;
}): Promise<{ id: string; contractPath: string; via: "scadenza" | "intervallo" } | null> {
  const compagnia = input.compagnia.trim();
  const numero = input.numeroPolizza.trim();
  const decorrenza = input.decorrenza.slice(0, 10);
  const scadenza = input.scadenza.slice(0, 10);
  const prossima = (input.prossimaScadenza ?? "").slice(0, 10);
  const frazionamento = (input.frazionamento ?? "").trim();
  if (!compagnia || !numero || !iso(decorrenza) || !iso(scadenza) || decorrenza === scadenza) return null;

  const supabase = await createServerSupabase();
  const organizzazioneId = await currentOrganization(supabase);
  if (!organizzazioneId) return null;
  const rich = await supabase
    .from("polizze")
    .select("id, compagnia, numero_polizza, decorrenza, scadenza, scheda_polizza_url, polizza_precedente_id")
    .eq("organizzazione_id", organizzazioneId)
    .eq("scadenza", decorrenza);
  const plain = rich.error
    ? await supabase
        .from("polizze")
        .select("id, compagnia, numero_polizza, decorrenza, scadenza, scheda_polizza_url")
        .eq("organizzazione_id", organizzazioneId)
        .eq("scadenza", decorrenza)
    : rich;
  const rows = (plain.data ?? []) as ContinuityRow[];
  const hit = rows.find(
    (row) =>
      samePolicyNumber(row.numero_polizza, numero) &&
      companiesMatch(row.compagnia, compagnia) &&
      row.decorrenza.slice(0, 10) !== decorrenza,
  );
  if (hit) return contractOf(supabase, hit, "scadenza");
  return linkBySchedule(supabase, organizzazioneId, {
    compagnia,
    numero,
    decorrenza,
    prossima,
    frazionamento,
  });
}

async function linkBySchedule(
  supabase: Awaited<ReturnType<typeof createServerSupabase>>,
  organizzazioneId: string,
  input: { compagnia: string; numero: string; decorrenza: string; prossima: string; frazionamento: string },
) {
  const step = CADENZE[input.frazionamento];
  if (!step || !iso(input.prossima) || input.prossima <= input.decorrenza) return null;
  if (monthIndex(input.prossima) - monthIndex(input.decorrenza) !== step) return null;
  const rich = await supabase
    .from("polizze")
    .select("id, compagnia, numero_polizza, decorrenza, scadenza, prossima_scadenza_rata, frazionamento, scheda_polizza_url, polizza_precedente_id")
    .eq("organizzazione_id", organizzazioneId);
  if (rich.error || !rich.data) return null;
  const family = (rich.data as ContinuityRow[])
    .filter((row) => samePolicyNumber(row.numero_polizza, input.numero) && companiesMatch(row.compagnia, input.compagnia))
    .sort((left, right) => left.decorrenza.slice(0, 10).localeCompare(right.decorrenza.slice(0, 10)));
  const origin = family[0];
  if (!origin || family.some((row) => String(row.frazionamento ?? "").trim() !== input.frazionamento)) return null;
  const anchor = iso(String(origin.prossima_scadenza_rata ?? "").slice(0, 10))
    ? String(origin.prossima_scadenza_rata).slice(0, 10)
    : origin.decorrenza.slice(0, 10);
  if (!sameCadence(anchor, step, input.decorrenza) || !sameCadence(anchor, step, input.prossima)) return null;
  const aligned = family.every((row, index) => {
    if (index === 0) return true;
    const start = row.decorrenza.slice(0, 10);
    const due = String(row.prossima_scadenza_rata ?? "").slice(0, 10);
    return sameCadence(anchor, step, start) && (!iso(due) || sameCadence(anchor, step, due));
  });
  if (!aligned) return null;
  const previous = family.filter((row) => row.decorrenza.slice(0, 10) < input.decorrenza).at(-1);
  if (!previous) return null;
  return { id: previous.id, contractPath: "", via: "intervallo" as const };
}

function sameCadence(anchor: string, step: number, date: string) {
  if (!iso(date) || anchor.slice(8, 10) !== date.slice(8, 10)) return false;
  const diff = monthIndex(date) - monthIndex(anchor);
  return diff % step === 0;
}

function monthIndex(isoDate: string) {
  const [year, month] = isoDate.split("-").map(Number);
  return year * 12 + (month - 1);
}

async function contractOf(
  supabase: Awaited<ReturnType<typeof createServerSupabase>>,
  hit: ContinuityRow,
  via: "scadenza" | "intervallo",
) {
  let contractPath = String(hit.scheda_polizza_url ?? "").trim();
  let previousId = hit.polizza_precedente_id ?? "";
  while (!contractPath && previousId) {
    const earlier = await supabase.from("polizze").select("scheda_polizza_url, polizza_precedente_id").eq("id", previousId).maybeSingle();
    if (earlier.error || !earlier.data) break;
    contractPath = String(earlier.data.scheda_polizza_url ?? "").trim();
    previousId = String(earlier.data.polizza_precedente_id ?? "");
  }
  return { id: hit.id, contractPath, via };
}

function iso(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function italianDay(isoDate: string) {
  const [year, month, day] = isoDate.split("-");
  const names = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];
  return `${Number(day)} ${names[Number(month) - 1] ?? ""} ${year}`.replace(/\s+/g, " ").trim();
}

async function currentOrganization(supabase: Awaited<ReturnType<typeof createServerSupabase>>) {
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (!userId) return "";
  const profile = await supabase.from("profili_utenti").select("organizzazione_id").eq("id", userId).maybeSingle();
  return profile.data?.organizzazione_id ?? "";
}

function samePolicyNumber(stored: string, incoming: string) {
  const clean = (value: string) => value.replace(/\s+/g, "").toUpperCase();
  const compact = (value: string) => clean(value).replace(/[^A-Z0-9]/g, "");
  if (clean(stored) === clean(incoming)) return true;
  const left = compact(stored);
  const right = compact(incoming);
  if (left.length >= 5 && left === right) return true;
  const tail = (value: string) => clean(value).split("/").filter(Boolean).at(-1) ?? "";
  const storedTail = tail(stored);
  const incomingTail = tail(incoming);
  return storedTail.length >= 5 && storedTail === incomingTail;
}

export async function contractSharedFields(compagnia: string, numeroPolizza: string) {
  const company = compagnia.trim();
  const number = numeroPolizza.trim();
  if (!company || !number) return null;
  const supabase = await createServerSupabase();
  const organizzazioneId = await currentOrganization(supabase);
  if (!organizzazioneId) return null;
  const rich = await supabase
    .from("polizze")
    .select("id, compagnia, numero_polizza, ramo, codice_ramo, prodotto, decorrenza, set_informativo_id, contraente_id")
    .eq("organizzazione_id", organizzazioneId)
    .order("decorrenza", { ascending: true });
  const listed = rich.error
    ? await supabase
        .from("polizze")
        .select("id, compagnia, numero_polizza, ramo, prodotto, decorrenza, contraente_id")
        .eq("organizzazione_id", organizzazioneId)
        .order("decorrenza", { ascending: true })
    : rich;
  if (listed.error || !listed.data) return null;
  const hit = listed.data.find(
    (row) => samePolicyNumber(row.numero_polizza, number) && companiesMatch(row.compagnia, company),
  );
  if (!hit) return null;
  const lettura = await supabase.from("letture_polizza").select("registrato").eq("polizza_id", hit.id).maybeSingle();
  const registrato = lettura.data?.registrato;
  const fromReading =
    registrato && typeof registrato === "object" && !Array.isArray(registrato)
      ? (registrato as Record<string, unknown>).decorrenzaOriginaria
      : "";
  let decorrenzaOriginaria = typeof fromReading === "string" && /^\d{4}-\d{2}-\d{2}/.test(fromReading) ? fromReading.slice(0, 10) : "";
  const setId = "set_informativo_id" in hit && typeof hit.set_informativo_id === "string" ? hit.set_informativo_id : "";
  if (!decorrenzaOriginaria && setId) {
    const edition = await supabase.from("set_informativi").select("valido_da").eq("id", setId).maybeSingle();
    const day = edition.data?.valido_da?.slice(0, 10) ?? "";
    if (/^\d{4}-\d{2}-\d{2}$/.test(day)) decorrenzaOriginaria = day;
  }
  const clienteId = "contraente_id" in hit && typeof hit.contraente_id === "string" ? hit.contraente_id : "";
  const cliente = clienteId
    ? await supabase.from("clienti").select("nome, cognome, codice_fiscale, partita_iva").eq("id", clienteId).maybeSingle()
    : null;
  const anagrafica = cliente?.data;
  const codiceFiscale = anagrafica?.partita_iva?.trim() || anagrafica?.codice_fiscale?.trim() || "";
  const contraente = anagrafica
    ? etichettaCliente({
        nome: anagrafica.nome,
        cognome: anagrafica.cognome,
        partitaIva: anagrafica.partita_iva,
        codiceFiscale: anagrafica.codice_fiscale,
      })
    : "";
  return {
    ramo: hit.ramo ?? "",
    codiceRamo: "codice_ramo" in hit && typeof hit.codice_ramo === "string" ? hit.codice_ramo : "",
    prodotto: hit.prodotto ?? "",
    decorrenzaOriginaria,
    contraente: contraente === "—" ? "" : contraente,
    codiceFiscale,
  };
}

export function prodottoUtile(prodotto: string, compagnia: string) {
  const nome = prodotto.trim();
  if (!nome) return "";
  const fold = (value: string) =>
    value
      .toLocaleLowerCase("it-IT")
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .replace(/[^a-z0-9]+/g, " ")
      .trim()
      .replace(/\s+/g, " ");
  const prodottoPiegato = fold(nome).replace(/\b(spa|srl|sapa|sas|snc|assicurazioni|assicurazione)\b/g, "").replace(/\s+/g, " ").trim();
  const compagniaPiegata = fold(compagnia).replace(/\b(spa|srl|sapa|sas|snc|assicurazioni|assicurazione)\b/g, "").replace(/\s+/g, " ").trim();
  // Solo se il "prodotto" è di fatto il nome compagnia (es. "Allianz"), non se il marchio è parte del prodotto (es. "Allianz Ultra Casa").
  if (compagniaPiegata && prodottoPiegato === compagniaPiegata) return "";
  return nome;
}

export function directProductFields(input: {
  compagnia: string;
  stampato: string;
  precedente: { prodotto: string; ramo: string; codiceRamo: string; decorrenzaOriginaria: string } | null;
  memoria: { ramo: string | null; codiceRamo: string | null } | null;
  validita: string;
}) {
  const printed = prodottoUtile(input.stampato, input.compagnia);
  const saved = input.precedente?.prodotto.trim() ?? "";
  const prodotto = printed || saved;
  const stesso = Boolean(prodotto && saved && productsMatch(prodotto, saved));
  const ramoMemoria = input.memoria?.ramo?.trim() ?? "";
  const codiceMemoria = input.memoria?.codiceRamo?.trim() ?? "";
  const dataPrecedente = stesso ? input.precedente?.decorrenzaOriginaria.trim() ?? "" : "";
  const data = dataPrecedente || input.validita.trim();
  const salvato = stesso || Boolean(ramoMemoria || codiceMemoria || input.validita.trim());
  if (!prodotto || !salvato) {
    return { prodotto: printed, ramo: "", codiceRamo: "", decorrenzaOriginaria: "", salvato: false };
  }
  return {
    prodotto,
    ramo: ramoMemoria || (stesso ? input.precedente?.ramo.trim() ?? "" : ""),
    codiceRamo: codiceMemoria || (stesso ? input.precedente?.codiceRamo.trim() ?? "" : ""),
    decorrenzaOriginaria: data,
    salvato: true,
  };
}

export function applySharedContract(
  draft: {
    compagnia: string;
    prodotto: string;
    ramo: string;
    codiceRamo: string;
    decorrenzaOriginaria: string;
    contraente: string;
    codiceFiscale: string;
  },
  precedente: {
    ramo: string;
    codiceRamo: string;
    prodotto: string;
    decorrenzaOriginaria: string;
    contraente: string;
    codiceFiscale: string;
  },
) {
  if (!draft.codiceRamo.trim() && precedente.codiceRamo) draft.codiceRamo = precedente.codiceRamo;
  if (!draft.decorrenzaOriginaria && precedente.decorrenzaOriginaria) draft.decorrenzaOriginaria = precedente.decorrenzaOriginaria;
  if (!draft.ramo.trim() && precedente.ramo) draft.ramo = precedente.ramo;
  const prodotto = draft.prodotto.trim();
  if (precedente.prodotto && (!prodotto || productsMatch(prodotto, precedente.prodotto) || !prodottoUtile(prodotto, draft.compagnia))) {
    draft.prodotto = precedente.prodotto;
  }
  if (!draft.contraente.trim() && precedente.contraente) draft.contraente = precedente.contraente;
  if (!draft.codiceFiscale.trim() && precedente.codiceFiscale) draft.codiceFiscale = precedente.codiceFiscale;
}
