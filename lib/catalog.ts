import { addressFromStoredPdf } from "@/lib/address-ocr";
import { eSocieta, isSedeDiretta, romeToday } from "@/lib/policy";
import { createServerSupabase } from "@/lib/supabase-server";

export type VoceScheda = { etichetta: string; valore: string };

export type ModificaPolizza = {
  id: string;
  clienteId: string;
  numero: string;
  codiceFiscale: string;
  partitaIva: string;
  contraente: string;
  indirizzo: string;
  telefono: string;
  email: string;
  compagnia: string;
  prodotto: string;
  ramo: string;
  codiceRamo: string;
  targa: string;
  frazionamento: string;
  decorrenza: string;
  prossimaScadenza: string;
  scadenza: string;
  incassata: boolean;
  dataIncasso: string;
  modalita: string;
  modalitaPrimaRata: string;
  importoPrimaRata: string;
  importoCassa: string;
  canale: string;
  codiceAgenzia: string;
  codiceSubagenzia: string;
  fornitoreMonte: string;
  produttoreEsterno: string;
  note: string;
  premioNetto: string;
  premioNettoRca: string;
  premioNettoAccessorie: string;
  imposte: string;
  contributoSsn: string;
  premioLordo: string;
};

export type RetePolizza = {
  /** Subagente / produttore sulla polizza */
  subagente: boolean;
  /** Collaboratore a monte = collaborazione orizzontale (Sez. A/B) */
  monte: boolean;
  /** Collaboratore a valle — da definire; per ora sempre assente */
  valle: boolean;
  /** Denominazione e iscrizione RUI / codice, se noti */
  subagenteDettaglio: string;
  monteDettaglio: string;
  valleDettaglio: string;
};

export type PeriodoPolizza = {
  id: string;
  dal: string;
  al: string;
  premio: string;
  incasso: string;
  inElenco: boolean;
  dataPagamento: string;
  modalita: string;
  rete: RetePolizza;
  modifica: ModificaPolizza;
};

export type PolicyRow = {
  id: string;
  numero: string;
  contraente: string;
  indirizzo: string;
  compagnia: string;
  prodotto: string;
  ramo: string;
  targa: string | null;
  scadenza: string;
  premioLordo: number;
  incassata: boolean;
  haSimplo: boolean;
  codiceModelloCga: string;
  rete: RetePolizza;
  fascicolo: { id: string; titolo: string } | null;
  fascicoloStato: "collegato" | "assente" | "sconosciuto";
  anagrafica: VoceScheda[];
  scheda: VoceScheda[];
  modifica: ModificaPolizza;
  periodi: PeriodoPolizza[];
  documentiIds: string[];
};

export type ClientRow = {
  id: string;
  nominativo: string;
  codice: string;
  telefono: string;
  email: string;
  polizzeAttive: number;
  statoAnagrafica: string;
  incompleta: boolean;
  scadenzaTesto: string;
  scadenzaUrgenza: "scaduto" | "in_scadenza" | "valido" | null;
  targhe: string;
  anagrafica: VoceScheda[];
};

type Person = {
  id?: string | null;
  nome: string | null;
  cognome: string | null;
  partita_iva?: string | null;
  codice_fiscale?: string | null;
  indirizzo?: string | null;
};

export function etichettaCliente(input: {
  nome?: string | null;
  cognome?: string | null;
  partitaIva?: string | null;
  codiceFiscale?: string | null;
}) {
  const nome = input.nome?.trim() ?? "";
  const cognome = input.cognome?.trim() ?? "";
  if (eSocieta(`${nome} ${cognome}`, input.partitaIva, input.codiceFiscale)) {
    return [nome, cognome].filter(Boolean).join(" ") || "—";
  }
  return [cognome, nome].filter(Boolean).join(" ") || "—";
}

const POLIZZA_RICCA =
  "id, contraente_id, numero_polizza, compagnia, prodotto, ramo, codice_ramo, targa, decorrenza, prossima_scadenza_rata, scadenza, premio_lordo, premio_netto, premio_netto_rca, premio_netto_accessorie, imposte, contributo_ssn, stato_incasso, modalita_pagamento, data_incasso, frazionamento, codice_agenzia, codice_subagenzia, fornitore_monte, produttore_esterno, note, canale_monte, luogo_incasso, importo_cassa, importo_prima_rata, modalita_prima_rata, set_informativo_id, scheda_polizza_url, quietanza_url, codice_modello_cga, creato_il, clienti(id, nome, cognome, codice_fiscale, partita_iva, telefono, email, indirizzo, data_nascita, comune_nascita, stato_anagrafica, numero_documento, tipo_documento, scadenza_documento)";

export async function loadPolicies(): Promise<{ rows: PolicyRow[]; error: string | null }> {
  const supabase = await createServerSupabase();
  const rich = await supabase.from("polizze").select(POLIZZA_RICCA).order("scadenza", { ascending: true });
  const withCode = rich.error
    ? await supabase
        .from("polizze")
        .select(
          "id, numero_polizza, compagnia, ramo, targa, scadenza, premio_lordo, stato_incasso, set_informativo_id, scheda_polizza_url, codice_modello_cga, clienti(nome, cognome, codice_fiscale, partita_iva, telefono, email, indirizzo)",
        )
        .order("scadenza", { ascending: true })
    : rich;
  const withSheet = withCode.error
    ? await supabase
        .from("polizze")
        .select(
          "id, numero_polizza, compagnia, ramo, targa, scadenza, premio_lordo, stato_incasso, set_informativo_id, scheda_polizza_url, clienti(nome, cognome, codice_fiscale, partita_iva, telefono, email, indirizzo)",
        )
        .order("scadenza", { ascending: true })
    : withCode;
  const plain = withSheet.error
    ? await supabase
        .from("polizze")
        .select("id, numero_polizza, compagnia, ramo, targa, scadenza, premio_lordo, stato_incasso, clienti(nome, cognome, codice_fiscale, partita_iva, telefono, email, indirizzo)")
        .order("scadenza", { ascending: true })
    : withSheet;

  if (plain.error || !plain.data) return { rows: [], error: plain.error?.message ?? "Polizze non disponibili." };
  await completaIndirizzi(supabase, plain.data);
  const titles = new Map<string, string>();
  const knowsSet = plain.data.some((row) => "set_informativo_id" in row);
  if (knowsSet) {
    const ids = [
      ...new Set(
        plain.data
          .map((row) => setIdOf(row))
          .filter((id): id is string => Boolean(id)),
      ),
    ];
    if (ids.length) {
      const sets = await supabase.from("set_informativi").select("id, titolo_edizione").in("id", ids);
      for (const set of sets.data ?? []) titles.set(set.id, set.titolo_edizione);
    }
  }
  const righe = plain.data.map((row) => rigaPolizza(row, titles, knowsSet));
  return { rows: unisciRinnovi(righe).sort((left, right) => left.scadenza.localeCompare(right.scadenza)), error: null };
}

export async function loadClients(): Promise<{ rows: ClientRow[]; error: string | null }> {
  const supabase = await createServerSupabase();
  const polizze = await supabase
    .from("polizze")
    .select("contraente_id, scheda_polizza_url, quietanza_url, clienti(id, indirizzo)");
  if (!polizze.error && polizze.data) await completaIndirizzi(supabase, polizze.data);
  const rich = await supabase
    .from("clienti")
    .select(
      "id, nome, cognome, codice_fiscale, partita_iva, telefono, email, indirizzo, data_nascita, comune_nascita, stato_anagrafica, numero_documento, tipo_documento, scadenza_documento, polizze(stato, decorrenza, scadenza, numero_polizza, compagnia)",
    )
    .order("cognome", { ascending: true, nullsFirst: false })
    .order("nome", { ascending: true });
  const fallback = rich.error
    ? await supabase
        .from("clienti")
        .select("id, nome, cognome, codice_fiscale, partita_iva, telefono, email, indirizzo, polizze(stato, decorrenza, scadenza, numero_polizza, compagnia)")
        .order("cognome", { ascending: true, nullsFirst: false })
        .order("nome", { ascending: true })
    : null;
  const data = rich.error ? fallback?.data : rich.data;
  const error = rich.error ? fallback?.error : null;
  if (error) return { rows: [], error: error.message };

  const vehicles = await supabase.from("veicoli").select("targa, intestatario_id, cointestatario_id");
  const plates = new Map<string, string[]>();
  if (!vehicles.error) {
    for (const vehicle of vehicles.data ?? []) {
      for (const ownerId of [vehicle.intestatario_id, vehicle.cointestatario_id]) {
        if (!ownerId) continue;
        const list = plates.get(ownerId) ?? [];
        if (vehicle.targa && !list.includes(vehicle.targa)) list.push(vehicle.targa);
        plates.set(ownerId, list);
      }
    }
  }

  const today = romeToday();
  const soon = isoAddDays(today, 90);
  return {
    rows: (data ?? []).map((row) => {
      const policies = Array.isArray(row.polizze) ? row.polizze : [];
      const expiry = "scadenza_documento" in row && typeof row.scadenza_documento === "string" ? row.scadenza_documento : "";
      const incomplete = "stato_anagrafica" in row && row.stato_anagrafica === "incompleta";
      return {
        id: row.id,
        nominativo: etichettaCliente({
          nome: row.nome,
          cognome: row.cognome,
          partitaIva: row.partita_iva,
          codiceFiscale: row.codice_fiscale,
        }),
        codice: row.partita_iva?.trim() || row.codice_fiscale?.trim() || "—",
        telefono: row.telefono?.trim() || "—",
        email: row.email?.trim() || "—",
        polizzeAttive: contaContrattiAttivi(policies, today),
        statoAnagrafica: incomplete ? "Incompleta (Da perfezionare con polizza)" : "Completa",
        incompleta: incomplete,
        scadenzaTesto: expiry ? expiryLabel(expiry, today, soon) : "—",
        scadenzaUrgenza: expiry ? expiryUrgency(expiry, today, soon) : null,
        targhe: plates.get(row.id)?.join(", ") || "—",
        anagrafica: anagraficaDi(row),
      };
    }).sort((left, right) => left.nominativo.localeCompare(right.nominativo, "it")),
    error: null,
  };
}

function contaContrattiAttivi(
  policies: Array<{ stato?: string | null; decorrenza?: string | null; scadenza?: string | null; numero_polizza?: string | null; compagnia?: string | null }>,
  today: string,
) {
  const contratti = new Set<string>();
  for (const policy of policies) {
    const scadenza = String(policy.scadenza || "").slice(0, 10);
    const decorrenza = String(policy.decorrenza || "").slice(0, 10);
    const inCorso = policy.stato === "attiva" || (scadenza >= today && (!decorrenza || decorrenza <= scadenza));
    if (!inCorso || (scadenza && scadenza < today)) continue;
    const numero = String(policy.numero_polizza || "").replace(/\s+/g, "").toLocaleUpperCase("it-IT");
    const compagnia = String(policy.compagnia || "").trim().toLocaleLowerCase("it-IT");
    contratti.add(`${compagnia}|${numero || policy.decorrenza || "polizza"}`);
  }
  return contratti.size;
}

function expiryUrgency(expiry: string, today: string, soon: string): "scaduto" | "in_scadenza" | "valido" {
  if (expiry < today) return "scaduto";
  if (expiry <= soon) return "in_scadenza";
  return "valido";
}

function expiryLabel(expiry: string, today: string, soon: string) {
  const urgency = expiryUrgency(expiry, today, soon);
  const label = formatIso(expiry);
  if (urgency === "scaduto") return `Scaduto il ${label}`;
  if (urgency === "in_scadenza") return `In scadenza il ${label}`;
  return `Valido fino al ${label}`;
}

function formatIso(value: string) {
  const [year, month, day] = value.split("-");
  return `${day}/${month}/${year}`;
}

function isoAddDays(iso: string, days: number) {
  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function setIdOf(row: object) {
  return textColumn(row, "set_informativo_id") || null;
}

type BozzaPolizza = PolicyRow & { decorrenza: string; creato: string };

function rigaPolizza(row: {
  id: string;
  numero_polizza: string;
  compagnia: string;
  ramo: string;
  targa: string | null;
  scadenza: string;
  premio_lordo: number | null;
  stato_incasso: string;
  clienti: Person | Person[] | null;
}, titles: Map<string, string>, knowsSet: boolean): BozzaPolizza {
  const setId = setIdOf(row);
  const titolo = setId ? titles.get(setId) : "";
  const fascicolo = setId ? { id: setId, titolo: titolo || "fascicolo collegato" } : null;
  const cliente = clienteDi(row.clienti);
  const indirizzo = textColumn(cliente, "indirizzo");
  const incassata = row.stato_incasso === "incassata";
  const premio = Number(row.premio_lordo ?? 0);
  return {
    id: row.id,
    numero: row.numero_polizza,
    contraente: personLabel(row.clienti),
    indirizzo,
    compagnia: row.compagnia,
    prodotto: textColumn(row, "prodotto"),
    ramo: row.ramo,
    targa: row.targa?.trim() ? row.targa : null,
    scadenza: String(row.scadenza).slice(0, 10),
    decorrenza: textColumn(row, "decorrenza").slice(0, 10),
    creato: textColumn(row, "creato_il"),
    premioLordo: premio,
    incassata,
    haSimplo: textColumn(row, "scheda_polizza_url").length > 0,
    codiceModelloCga: textColumn(row, "codice_modello_cga"),
    rete: reteDi(row),
    fascicolo,
    fascicoloStato: fascicolo ? "collegato" : knowsSet ? "assente" : "sconosciuto",
    anagrafica: anagraficaDi(cliente),
    scheda: schedaDi(row, personLabel(row.clienti), indirizzo, premio, incassata),
    modifica: modificaDi(row, cliente, personLabel(row.clienti), indirizzo),
    periodi: [],
    documentiIds: [row.id],
  };
}

function reteDi(row: object): RetePolizza {
  const canale = textColumn(row, "canale_monte");
  const codiceSub = textColumn(row, "codice_subagenzia");
  const produttore = textColumn(row, "produttore_esterno");
  const fornitore = textColumn(row, "fornitore_monte");
  const subCodice = codiceSub && !isSedeDiretta(codiceSub) ? codiceSub : "";
  const subagente = Boolean(produttore) || Boolean(subCodice);
  const monte = canale === "altra_agenzia" || canale === "altro_broker";
  return {
    subagente,
    monte,
    valle: false,
    subagenteDettaglio: subagente ? dettaglioRete(produttore, subCodice) : "",
    monteDettaglio: monte ? dettaglioRete(fornitore, "") : "",
    valleDettaglio: "",
  };
}

/** Unisce denominazione e iscrizione RUI/codice senza duplicarli. */
function dettaglioRete(denominazione: string, codice: string) {
  const nome = denominazione.replace(/\s+/g, " ").trim();
  const iscrizione = codice.replace(/\s+/g, " ").trim();
  if (!nome) return iscrizione;
  if (!iscrizione) return nome;
  if (nome.toLocaleUpperCase("it-IT").includes(iscrizione.toLocaleUpperCase("it-IT"))) return nome;
  return `${nome} · ${iscrizione}`;
}

function unisciRinnovi(righe: BozzaPolizza[]): PolicyRow[] {
  const gruppi = new Map<string, BozzaPolizza[]>();
  for (const riga of righe) {
    const chiave = `${riga.compagnia.trim().toLocaleLowerCase("it-IT")}|${riga.numero.replace(/\s+/g, "").toLocaleUpperCase("it-IT")}`;
    const gruppo = gruppi.get(chiave) ?? [];
    gruppo.push(riga);
    gruppi.set(chiave, gruppo);
  }
  return [...gruppi.values()].map((gruppo) => {
    // Prima riga = primo documento caricato (contratto o quietanza); le quietanze successive restano sotto.
    const scelta = gruppo.reduce((prima, attuale) => (piuVecchia(attuale, prima) ? attuale : prima));
    const ordinati = [...gruppo].sort(
      (left, right) =>
        left.decorrenza.localeCompare(right.decorrenza) ||
        left.scadenza.localeCompare(right.scadenza) ||
        left.creato.localeCompare(right.creato),
    );
    const periodi = ordinati.map((periodo) => ({
      id: periodo.id,
      dal: periodo.decorrenza,
      al: periodo.scadenza,
      premio: euro(periodo.premioLordo),
      incasso: periodo.incassata ? "Incassata" : "Da incassare",
      inElenco: periodo.id === scelta.id,
      dataPagamento: periodo.modifica.dataIncasso,
      modalita: etichettaElenco(periodo.modifica.modalita, PAGAMENTI),
      rete: periodo.rete,
      modifica: periodo.modifica,
    }));
    const fascicolo = scelta.fascicolo ?? gruppo.find((periodo) => periodo.fascicolo)?.fascicolo ?? null;
    const prodotto =
      gruppo.reduce((migliore, attuale) => (attuale.prodotto.length > migliore.prodotto.length ? attuale : migliore)).prodotto ||
      scelta.prodotto;
    return {
      ...scelta,
      prodotto,
      rete: scelta.rete,
      haSimplo: gruppo.some((periodo) => periodo.haSimplo),
      fascicolo,
      fascicoloStato: fascicolo ? "collegato" : scelta.fascicoloStato,
      // Tutti i PDF della polizza restano sulla riga principale.
      documentiIds: gruppo.map((periodo) => periodo.id),
      periodi,
    };
  });
}

function piuVecchia(candidata: BozzaPolizza, attuale: BozzaPolizza) {
  if (candidata.creato && attuale.creato && candidata.creato !== attuale.creato) {
    return candidata.creato < attuale.creato;
  }
  if (candidata.decorrenza !== attuale.decorrenza) return candidata.decorrenza < attuale.decorrenza;
  return candidata.scadenza < attuale.scadenza;
}

function anagraficaDi(cliente: object | null): VoceScheda[] {
  if (!cliente) return [];
  const nascita = [dataItaliana(textColumn(cliente, "data_nascita")), textColumn(cliente, "comune_nascita")].filter(Boolean).join(", ");
  const documento = [etichettaDocumento(textColumn(cliente, "tipo_documento")), textColumn(cliente, "numero_documento")].filter(Boolean).join(" ");
  return voci([
    ["Codice fiscale", textColumn(cliente, "codice_fiscale")],
    ["Partita IVA", textColumn(cliente, "partita_iva")],
    ["Indirizzo", textColumn(cliente, "indirizzo")],
    ["Telefono", textColumn(cliente, "telefono")],
    ["Email", textColumn(cliente, "email")],
    ["Nascita", nascita],
    ["Documento", documento],
    ["Scadenza documento", dataItaliana(textColumn(cliente, "scadenza_documento"))],
    ["Anagrafica", statoAnagrafica(textColumn(cliente, "stato_anagrafica"))],
  ]);
}

function schedaDi(row: object, contraente: string, indirizzo: string, premio: number, incassata: boolean): VoceScheda[] {
  const nettoRca = numeroColonna(row, "premio_netto_rca");
  const accessorie = numeroColonna(row, "premio_netto_accessorie");
  return voci([
    ["Numero polizza", textColumn(row, "numero_polizza")],
    ["Compagnia", textColumn(row, "compagnia")],
    ["Contraente", contraente],
    ["Indirizzo", indirizzo],
    ["Prodotto", textColumn(row, "prodotto")],
    ["Linea prodotto", textColumn(row, "ramo")],
    ["Codice ramo", textColumn(row, "codice_ramo")],
    ["Targa", textColumn(row, "targa")],
    ["Frazionamento", etichettaElenco(textColumn(row, "frazionamento"), FRAZIONI)],
    ["Decorrenza", dataItaliana(textColumn(row, "decorrenza"))],
    ["Prossima scadenza", dataItaliana(textColumn(row, "prossima_scadenza_rata"))],
    ["Scadenza annuale", dataItaliana(textColumn(row, "scadenza"))],
    ["Premio netto", nettoRca === null && accessorie === null ? euroSe(numeroColonna(row, "premio_netto")) : ""],
    ["Premio netto RCA", euroSe(nettoRca)],
    ["Premio netto accessorie", euroSe(accessorie)],
    ["Imposte", euroSe(numeroColonna(row, "imposte"))],
    ["Contributo SSN", euroSe(numeroColonna(row, "contributo_ssn"))],
    ["Premio lordo", euro(premio)],
    ["Incasso", incassata ? "Incassata" : "Da incassare"],
    ["Data incasso", dataItaliana(textColumn(row, "data_incasso"))],
    ["Modalità", etichettaElenco(textColumn(row, "modalita_pagamento"), PAGAMENTI)],
    ["Modalità prima rata", etichettaElenco(textColumn(row, "modalita_prima_rata"), PAGAMENTI)],
    ["Importo prima rata", euroSe(numeroColonna(row, "importo_prima_rata"))],
    ["Importo in cassa", euroSe(numeroColonna(row, "importo_cassa"))],
    ["Collaborazione", etichettaElenco(textColumn(row, "canale_monte"), MANDATI)],
    ["Codice agenzia", textColumn(row, "codice_agenzia")],
    ["Codice subagenzia", textColumn(row, "codice_subagenzia")],
    ["Fornitore a monte", textColumn(row, "fornitore_monte")],
    ["Collaboratore", textColumn(row, "produttore_esterno")],
    ["Incasso del premio", etichettaElenco(textColumn(row, "luogo_incasso"), LUOGHI)],
    ["Note", textColumn(row, "note")],
  ]);
}

const FRAZIONI: Record<string, string> = {
  annuale: "Annuale",
  semestrale: "Semestrale",
  quadrimestrale: "Quadrimestrale",
  trimestrale: "Trimestrale",
  mensile: "Mensile",
};

const PAGAMENTI: Record<string, string> = {
  pagamento_diretto: "Pagamento diretto",
  contanti: "Contanti",
  bonifico: "Bonifico",
  carta_credito: "Carta di Credito",
  carta_prepagata: "Carta Prepagata",
  assegno: "Assegno",
  altro: "Altro",
  rateale: "Rateale",
};

const MANDATI: Record<string, string> = {
  mandato_diretto: "Diretta con la compagnia",
  altra_agenzia: "Con altro intermediario",
  altro_broker: "Altro broker",
  altro: "Altro",
};

const LUOGHI: Record<string, string> = {
  mandante: "Al mandante",
  agenzia: "In agenzia",
  collaboratore: "Al collaboratore",
};

const DOCUMENTI: Record<string, string> = {
  cie: "Carta d'identità",
  patente: "Patente",
  codice_fiscale: "Codice fiscale",
  passaporto: "Passaporto",
  altro: "Altro documento",
};

function voci(coppie: [string, string][]): VoceScheda[] {
  return coppie
    .map(([etichetta, valore]) => ({ etichetta, valore: valore.trim() }))
    .filter((voce) => voce.valore.length > 0);
}

function etichettaElenco(valore: string, elenco: Record<string, string>) {
  if (!valore) return "";
  return elenco[valore] ?? valore;
}

function etichettaDocumento(valore: string) {
  return valore ? (DOCUMENTI[valore] ?? valore) : "";
}

function statoAnagrafica(valore: string) {
  if (valore === "incompleta") return "Incompleta";
  if (valore === "completa") return "Completa";
  return "";
}

function modificaDi(row: object, cliente: object | null, contraente: string, indirizzo: string): ModificaPolizza {
  const decorrenza = textColumn(row, "decorrenza").slice(0, 10);
  const scadenza = textColumn(row, "scadenza").slice(0, 10);
  const prossima = textColumn(row, "prossima_scadenza_rata").slice(0, 10);
  return {
    id: textColumn(row, "id"),
    clienteId: textColumn(cliente ?? {}, "id"),
    numero: textColumn(row, "numero_polizza"),
    codiceFiscale: textColumn(cliente ?? {}, "codice_fiscale"),
    partitaIva: textColumn(cliente ?? {}, "partita_iva"),
    contraente: contraente === "—" ? "" : contraente,
    indirizzo,
    telefono: textColumn(cliente ?? {}, "telefono"),
    email: textColumn(cliente ?? {}, "email"),
    compagnia: textColumn(row, "compagnia"),
    prodotto: textColumn(row, "prodotto"),
    ramo: textColumn(row, "ramo"),
    codiceRamo: textColumn(row, "codice_ramo"),
    targa: textColumn(row, "targa"),
    frazionamento: textColumn(row, "frazionamento") || "annuale",
    decorrenza,
    prossimaScadenza: prossima || scadenza,
    scadenza,
    incassata: textColumn(row, "stato_incasso") === "incassata",
    dataIncasso: textColumn(row, "data_incasso").slice(0, 10),
    modalita: textColumn(row, "modalita_pagamento"),
    modalitaPrimaRata: textColumn(row, "modalita_prima_rata"),
    importoPrimaRata: denaro(numeroColonna(row, "importo_prima_rata")),
    importoCassa: denaro(numeroColonna(row, "importo_cassa")),
    canale: textColumn(row, "canale_monte"),
    codiceAgenzia: textColumn(row, "codice_agenzia"),
    codiceSubagenzia: textColumn(row, "codice_subagenzia"),
    fornitoreMonte: textColumn(row, "fornitore_monte"),
    produttoreEsterno: textColumn(row, "produttore_esterno"),
    note: textColumn(row, "note"),
    premioNetto: denaro(numeroColonna(row, "premio_netto")),
    premioNettoRca: denaro(numeroColonna(row, "premio_netto_rca")),
    premioNettoAccessorie: denaro(numeroColonna(row, "premio_netto_accessorie")),
    imposte: denaro(numeroColonna(row, "imposte")),
    contributoSsn: denaro(numeroColonna(row, "contributo_ssn")),
    premioLordo: denaro(numeroColonna(row, "premio_lordo")),
  };
}

function denaro(value: number | null) {
  if (value === null) return "";
  return new Intl.NumberFormat("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
}

function euro(value: number) {
  return `${new Intl.NumberFormat("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value)} €`;
}

function euroSe(value: number | null) {
  if (value === null || value <= 0) return "";
  return euro(value);
}

function numeroColonna(row: object, key: string) {
  if (!(key in row)) return null;
  const value = (row as Record<string, unknown>)[key];
  if (value === null || value === undefined || value === "") return null;
  const numero = Number(value);
  return Number.isFinite(numero) ? numero : null;
}

function dataItaliana(value: string) {
  const [year, month, day] = value.slice(0, 10).split("-");
  if (!year || !month || !day || year.length !== 4) return "";
  return `${day}/${month}/${year}`;
}

function clienteDi(value: Person | Person[] | null) {
  const person = Array.isArray(value) ? value[0] : value;
  return person ?? null;
}

async function completaIndirizzi(
  supabase: Awaited<ReturnType<typeof createServerSupabase>>,
  rows: object[],
) {
  const documenti = await percorsiDocumenti(supabase, rows);
  const visti = new Set<string>();
  for (const row of rows) {
    const id = textColumn(row, "contraente_id") || textColumn(clienteDi(clientiDi(row)), "id");
    const cliente = clienteDi(clientiDi(row));
    if (!id || !cliente || visti.has(id)) continue;
    const gia = textColumn(cliente, "indirizzo");
    if (gia) {
      const corretto = allineaAlNome(gia, nomeCliente(cliente));
      if (corretto !== gia) {
        cliente.indirizzo = corretto;
        await supabase.from("clienti").update({ indirizzo: corretto }).eq("id", id);
      }
      continue;
    }
    const paths = percorsiDelCliente(row, documenti);
    const address = allineaAlNome(await indirizzoDaiFile(supabase, paths), nomeCliente(cliente));
    if (!address) continue;
    visti.add(id);
    const updated = await supabase.from("clienti").update({ indirizzo: address }).eq("id", id).select("id");
    if (updated.error || !updated.data?.length) {
      console.error("indirizzo", "salvataggio", updated.error?.message ?? "nessuna riga");
    }
    for (const altro of rows) {
      const stesso = textColumn(altro, "contraente_id") || textColumn(clienteDi(clientiDi(altro)), "id");
      if (stesso !== id) continue;
      const persona = clienteDi(clientiDi(altro));
      if (persona) persona.indirizzo = address;
    }
  }
}

function nomeCliente(cliente: Person) {
  return [cliente.nome, cliente.cognome].filter(Boolean).join(" ");
}

function allineaAlNome(indirizzo: string, nome: string) {
  const parole = nome.toLocaleUpperCase("it-IT").split(/[^A-ZÀ-Ý]+/).filter((parola) => parola.length >= 4);
  if (!indirizzo || !parole.length) return indirizzo;
  return indirizzo.replace(/[A-Za-zÀ-ÿ']{4,}/g, (parola) => {
    const maiuscola = parola.toLocaleUpperCase("it-IT");
    if (parole.includes(maiuscola)) return parola;
    return parole.find((candidata) => distanzaUno(maiuscola, candidata)) ?? parola;
  });
}

function distanzaUno(left: string, right: string) {
  if (Math.abs(left.length - right.length) > 1) return false;
  let i = 0;
  let j = 0;
  let scarti = 0;
  while (i < left.length && j < right.length) {
    if (left[i] === right[j]) {
      i += 1;
      j += 1;
      continue;
    }
    scarti += 1;
    if (scarti > 1) return false;
    if (left.length === right.length) {
      i += 1;
      j += 1;
    } else if (left.length > right.length) i += 1;
    else j += 1;
  }
  return scarti + (left.length - i) + (right.length - j) === 1;
}

function percorsiDelCliente(row: object, documenti: { clienteId: string; polizzaId: string; path: string }[]) {
  const id = textColumn(row, "contraente_id") || textColumn(clienteDi(clientiDi(row)), "id");
  const polizzaId = textColumn(row, "id");
  const diretti = [textColumn(row, "scheda_polizza_url"), textColumn(row, "quietanza_url")].filter(Boolean);
  const altri = documenti
    .filter((file) => (id && file.clienteId === id) || (polizzaId && file.polizzaId === polizzaId))
    .map((file) => file.path);
  return [...new Set([...diretti, ...altri])];
}

async function percorsiDocumenti(
  supabase: Awaited<ReturnType<typeof createServerSupabase>>,
  rows: object[],
) {
  const clienti = rows
    .map((row) => textColumn(row, "contraente_id") || textColumn(clienteDi(clientiDi(row)), "id"))
    .filter(Boolean);
  if (!clienti.length) return [];
  const letti = await supabase
    .from("documenti")
    .select("cliente_id, polizza_id, tipo, nome_file, storage_path")
    .in("cliente_id", [...new Set(clienti)]);
  if (letti.error || !letti.data) return [];
  return letti.data
    .filter((file) => /contratto|quietanza/i.test(`${file.tipo ?? ""} ${file.nome_file ?? ""}`) && file.storage_path)
    .map((file) => ({
      clienteId: file.cliente_id ?? "",
      polizzaId: file.polizza_id ?? "",
      path: file.storage_path,
    }));
}

async function indirizzoDaiFile(
  supabase: Awaited<ReturnType<typeof createServerSupabase>>,
  paths: string[],
) {
  for (const path of paths) {
    const saved = await supabase.storage.from("documenti").download(path);
    if (saved.error || !saved.data) continue;
    const address = await addressFromStoredPdf(new Uint8Array(await saved.data.arrayBuffer()));
    if (address) return address;
  }
  return "";
}

function clientiDi(row: object) {
  if (!("clienti" in row)) return null;
  return (row as { clienti: Person | Person[] | null }).clienti;
}

function textColumn(row: object | null | undefined, key: string) {
  if (!row || !(key in row)) return "";
  const value = (row as Record<string, unknown>)[key];
  return typeof value === "string" ? value : "";
}

function personLabel(value: Person | Person[] | null) {
  const person = Array.isArray(value) ? value[0] : value;
  if (!person) return "—";
  return etichettaCliente({
    nome: person.nome,
    cognome: person.cognome,
    partitaIva: person.partita_iva,
    codiceFiscale: person.codice_fiscale,
  });
}
