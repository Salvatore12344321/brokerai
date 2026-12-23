import { canonicalRui, intermediarioInoperativo, normalizeRui, type RuiMandante } from "@/lib/rui";
import { createServerSupabase } from "@/lib/supabase-server";
import type { AnagraficaCard, AnagraficheData, CollaboratoreCard, MandanteCard } from "@/lib/anagrafiche-shared";

export type { AnagraficaCard, AnagraficheData, CollaboratoreCard, MandanteCard };

function textField(row: object | null, key: string) {
  if (!row || !(key in row)) return "";
  const value = (row as Record<string, unknown>)[key];
  return typeof value === "string" ? value : "";
}

/** Dati già in agenzia. Il registro RUI si consulta solo per lo stato di operatività. */
export async function loadAnagrafiche(): Promise<AnagraficheData> {
  const empty = { agenzia: null, mandanti: [], collaborazioni: [], collaboratori: [], notice: null };
  const supabase = await createServerSupabase();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  const accountEmail = typeof data?.claims?.email === "string" ? data.claims.email : null;
  if (!userId) return empty;

  const { data: profilo } = await supabase
    .from("profili_utenti")
    .select("organizzazione_id, nome, cognome")
    .eq("id", userId)
    .maybeSingle();
  if (!profilo?.organizzazione_id) return empty;

  const orgId = profilo.organizzazione_id;

  const [rich, storedCollaborators, storedMandanti, polizze] = await Promise.all([
    supabase
      .from("organizzazioni")
      .select(
        "nome, rui, sezione, denominazione_rui, indirizzo, cap, comune, provincia, natura, codice_fiscale, partita_iva, nome_titolare, cognome_titolare, data_nascita_titolare",
      )
      .eq("id", orgId)
      .maybeSingle(),
    supabase
      .from("collaboratori_rete")
      .select(
        "id, nome, cognome, denominazione, rui, sezione, natura, codice_fiscale, partita_iva, data_nascita, email, indirizzo, cap, comune, provincia",
      )
      .order("cognome", { ascending: true }),
    supabase
      .from("mandanti")
      .select("id, tipo, denominazione, rui, nome, cognome, rui_intermediario, individuale, indirizzo, cap, comune, provincia"),
    supabase
      .from("polizze")
      .select("canale_monte, fornitore_monte")
      .in("canale_monte", ["altra_agenzia", "altro_broker"])
      .not("fornitore_monte", "is", null),
  ]);

  const org = rich.error
    ? (
        await supabase
          .from("organizzazioni")
          .select("nome, rui, sezione, denominazione_rui, indirizzo, cap, comune, provincia")
          .eq("id", orgId)
          .maybeSingle()
      ).data
    : rich.data;

  const peopleRows =
    storedCollaborators.error && /codice_fiscale|partita_iva|data_nascita|natura|email/i.test(storedCollaborators.error.message)
      ? (
          await supabase
            .from("collaboratori_rete")
            .select("id, nome, cognome, denominazione, rui, sezione")
            .order("cognome", { ascending: true })
        ).data ?? []
      : storedCollaborators.data ?? [];

  const rui = textField(org, "rui");
  const titolareOrg = [textField(org, "nome_titolare"), textField(org, "cognome_titolare")].filter(Boolean).join(" ").trim();
  const titolare = titolareOrg || [profilo.nome, profilo.cognome].filter(Boolean).join(" ").trim();
  const stored = {
    denominazione: textField(org, "denominazione_rui") || textField(org, "nome"),
    sezione: textField(org, "sezione"),
    indirizzo: textField(org, "indirizzo"),
    cap: textField(org, "cap"),
    comune: textField(org, "comune"),
    provincia: textField(org, "provincia"),
    natura: textField(org, "natura"),
    codiceFiscale: textField(org, "codice_fiscale"),
    partitaIva: textField(org, "partita_iva"),
    dataNascitaTitolare: textField(org, "data_nascita_titolare"),
  };

  const agenzia: AnagraficaCard | null = org
    ? {
        denominazione: stored.denominazione,
        titolare,
        sezione: stored.sezione,
        rui,
        natura: stored.natura,
        codiceFiscale: stored.codiceFiscale,
        partitaIva: stored.partitaIva,
        dataNascitaTitolare: stored.dataNascitaTitolare,
        indirizzo: stored.indirizzo,
        cap: stored.cap,
        comune: stored.comune,
        provincia: stored.provincia,
        sedi:
          stored.indirizzo || stored.comune
            ? [{ indirizzo: stored.indirizzo, cap: stored.cap, comune: stored.comune, provincia: stored.provincia }]
            : [],
        accesso: accountEmail,
      }
    : null;

  const collaboratori: CollaboratoreCard[] = peopleRows.map((person) => ({
    id: person.id,
    denominazione: person.denominazione || [person.nome, person.cognome].filter(Boolean).join(" "),
    nome: person.nome ?? "",
    cognome: person.cognome ?? "",
    rui: person.rui ?? "",
    sezione: person.sezione ?? "E",
    natura: "natura" in person ? String(person.natura ?? "") : "",
    codiceFiscale: "codice_fiscale" in person ? String(person.codice_fiscale ?? "") : "",
    partitaIva: "partita_iva" in person ? String(person.partita_iva ?? "") : "",
    dataNascita: "data_nascita" in person ? String(person.data_nascita ?? "") : "",
    email: "email" in person ? String(person.email ?? "") : "",
    indirizzo: "indirizzo" in person ? String(person.indirizzo ?? "") : "",
    cap: "cap" in person ? String(person.cap ?? "") : "",
    comune: "comune" in person ? String(person.comune ?? "") : "",
    provincia: "provincia" in person ? String(person.provincia ?? "") : "",
  }));

  const mandantiRighe =
    storedMandanti.error && /nome|cognome|rui_intermediario|individuale|indirizzo|cap|comune|provincia/i.test(storedMandanti.error.message)
      ? (
          await supabase.from("mandanti").select("id, tipo, denominazione, rui")
        ).data ?? []
      : storedMandanti.data ?? [];

  const mandantiSalvate = mandantiRighe.filter((row) => row.tipo === "compagnia" && row.denominazione?.trim());
  const mandanti: MandanteCard[] = [];
  const seen = new Set<string>();
  for (const row of mandantiSalvate) {
    const denominazione = String(row.denominazione ?? "").trim();
    const uuid = String(row.id ?? "").trim();
    if (!denominazione || !uuid || seen.has(uuid)) continue;
    seen.add(uuid);
    mandanti.push({
      id: uuid,
      tipo: "compagnia",
      denominazione,
      rui: String(row.rui ?? ""),
    });
  }
  mandanti.sort((left, right) => left.denominazione.localeCompare(right.denominazione, "it"));

  const collaborazioni = unisciCollaborazioni(
    collaborazioniSalvate(mandantiRighe),
    collaborazioniDallePolizze(polizze.data ?? []),
  );

  // Liste vuote non bastano: l'intermediario può essere in regola e risultare inoperativo sul RUI.
  let notice: string | null = null;
  if (rui) {
    try {
      if (await intermediarioInoperativo(rui)) {
        notice = "L'intermediario risulta inoperativo.";
      }
    } catch {
      notice = null;
    }
  }

  return { agenzia, mandanti, collaborazioni, collaboratori, notice };
}

export async function collaborazioneGiaRegistrata(denominazione: string) {
  const name = denominazione.replace(/\s+/g, " ").trim();
  if (!name) return null;
  const supabase = await createServerSupabase();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) return null;
  const polizze = await supabase
    .from("polizze")
    .select("canale_monte, fornitore_monte")
    .in("canale_monte", ["altra_agenzia", "altro_broker"])
    .not("fornitore_monte", "is", null);
  if (polizze.error) return null;
  const simili = collaborazioniDallePolizze(polizze.data ?? []).filter((item) => nomiSimili(name, item.denominazione));
  if (simili.length !== 1) return null;
  const scelta = simili[0];
  const sezione = scelta.rui.slice(0, 1).toUpperCase();
  return {
    denominazione: scelta.denominazione,
    rui: scelta.rui,
    sezione: sezione === "A" || sezione === "B" ? sezione : "",
    canale: scelta.tipo === "broker" || sezione === "B" ? ("altro_broker" as const) : ("altra_agenzia" as const),
    indirizzo: "",
    cap: "",
    comune: "",
    provincia: "",
    origine: "sito" as const,
  };
}

function nomiSimili(printed: string, saved: string) {
  const left = foldNome(printed);
  const right = foldNome(saved);
  if (!left || !right) return false;
  if (left === right) return true;
  const numeriStampati: string[] = left.match(/\b\d{2,4}\b/g) ?? [];
  const numeriSalvati: string[] = right.match(/\b\d{2,4}\b/g) ?? [];
  if (numeriStampati.length > 0 && !numeriStampati.every((n) => numeriSalvati.includes(n))) return false;
  const printedTokens = tokenNome(printed);
  const savedTokens = tokenNome(saved);
  if (printedTokens.length === 0 || savedTokens.length === 0) return false;
  const short = printedTokens.length <= savedTokens.length ? printedTokens : savedTokens;
  const long = printedTokens.length <= savedTokens.length ? savedTokens : printedTokens;
  if (!short.every((token) => long.includes(token))) return false;
  return short.some((token) => !/^\d+$/.test(token));
}

function foldNome(value: string) {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function tokenNome(value: string) {
  const generic = new Set(["agenzia", "agenzie", "broker", "assicurazioni", "assicurazione", "societa", "sas", "srl", "snc", "spa", "di", "del", "della", "dei", "delle"]);
  return foldNome(value)
    .split(" ")
    .filter((token) => (token.length >= 4 || /^\d{2,4}$/.test(token)) && !generic.has(token));
}

function collaborazioniSalvate(
  rows: Array<{
    id?: string;
    tipo?: string | null;
    denominazione?: string | null;
    rui?: string | null;
    nome?: string | null;
    cognome?: string | null;
    rui_intermediario?: string | null;
    individuale?: boolean | null;
    indirizzo?: string | null;
    cap?: string | null;
    comune?: string | null;
    provincia?: string | null;
  }>,
): MandanteCard[] {
  const cards: MandanteCard[] = [];
  for (const row of rows) {
    if (row.tipo !== "agente" && row.tipo !== "broker") continue;
    const denominazione = String(row.denominazione ?? "").trim();
    const id = String(row.id ?? "").trim();
    if (!denominazione || !id) continue;
    cards.push({
      id,
      tipo: row.tipo,
      denominazione,
      rui: String(row.rui ?? ""),
      nome: String(row.nome ?? ""),
      cognome: String(row.cognome ?? ""),
      ruiIntermediario: String(row.rui_intermediario ?? ""),
      individuale: row.individuale === true,
      indirizzo: String(row.indirizzo ?? ""),
      cap: String(row.cap ?? ""),
      comune: String(row.comune ?? ""),
      provincia: String(row.provincia ?? ""),
    });
  }
  return cards;
}

function unisciCollaborazioni(salvate: MandanteCard[], dallePolizze: MandanteCard[]) {
  const out = [...salvate];
  const nomi = new Set(salvate.map((item) => foldNome(item.denominazione)));
  const numeri = new Set(salvate.map((item) => canonicalRui(item.rui) || "").filter(Boolean));
  for (const item of dallePolizze) {
    const numero = canonicalRui(item.rui) || "";
    if (numero && numeri.has(numero)) continue;
    if (nomi.has(foldNome(item.denominazione))) continue;
    out.push(item);
  }
  return out.sort((left, right) => left.denominazione.localeCompare(right.denominazione, "it"));
}

function collaborazioniDallePolizze(rows: Array<{ canale_monte?: string | null; fornitore_monte?: string | null }>) {
  const viste = new Map<string, MandanteCard>();
  for (const row of rows) {
    const letto = leggiFornitore(row.fornitore_monte ?? "");
    const tipo = tipoCollaborazione(row.canale_monte ?? "", letto.rui);
    if (!tipo || !letto.denominazione || !collaborazionePlausibile(letto.denominazione, letto.rui)) continue;
    const chiave = `${tipo}|${letto.denominazione.toLocaleUpperCase("it-IT")}`;
    const gia = viste.get(chiave);
    if (gia) {
      if (!gia.rui && letto.rui) gia.rui = letto.rui;
      continue;
    }
    viste.set(chiave, { id: chiave, tipo, denominazione: letto.denominazione, rui: letto.rui });
  }
  return [...viste.values()].sort((left, right) => left.denominazione.localeCompare(right.denominazione, "it"));
}

/** Esclude codici agenzia finiti per errore in fornitore_monte (es. "333", "8901"). */
function collaborazionePlausibile(denominazione: string, rui: string) {
  if (rui) return true;
  const nome = denominazione.trim();
  if (nome.length < 3) return false;
  if (/^\d{2,6}$/.test(nome)) return false;
  return /[A-Za-zÀ-ÿ]/.test(nome);
}

function leggiFornitore(value: string) {
  const parti = value.split(" · ").map((parte) => parte.trim()).filter(Boolean);
  if (parti.length >= 2) {
    const rui = normalizeRui(parti[parti.length - 1]) ?? "";
    return { denominazione: (rui ? parti.slice(0, -1) : parti).join(" · "), rui };
  }
  return { denominazione: value.trim(), rui: "" };
}

function tipoCollaborazione(canale: string, rui: string): "agente" | "broker" | null {
  const sezione = rui.slice(0, 1);
  if (rui) {
    if (sezione === "A") return "agente";
    if (sezione === "B") return "broker";
    return null;
  }
  if (canale === "altro_broker") return "broker";
  if (canale === "altra_agenzia") return "agente";
  return null;
}
