const mismatchMessage = "Nessuna corrispondenza trovata nel registro RUI per il nominativo indicato";

export function isDesignerIdentity(nome: string, cognome: string) {
  const fold = (value: string) =>
    value
      .trim()
      .toLocaleLowerCase("it-IT")
      .normalize("NFD")
      .replace(/\p{M}/gu, "");
  return fold(nome) === "progettista" && fold(cognome) === "brokerai";
}

export function normalizeRui(value: string) {
  const rui = value.trim().toUpperCase().replace(/\s+/g, "");
  if (rui === "000000") return rui;
  if (/^[A-E]\d{3,}$/.test(rui)) return rui;
  return null;
}

export function canonicalRui(value: string) {
  const rui = normalizeRui(value);
  if (!rui || rui === "000000") return rui;
  const digits = rui.slice(1).replace(/^0+/, "") || "0";
  return `${rui[0]}${digits.padStart(9, "0")}`;
}

export function ruiEquivalent(left: string, right: string) {
  const a = canonicalRui(left);
  const b = canonicalRui(right);
  return Boolean(a && b && a === b);
}

export function ruiIdentical(typed: string, matricola: string) {
  const a = typed.trim().toUpperCase().replace(/\s+/g, "");
  const b = matricola.trim().toUpperCase().replace(/\s+/g, "");
  return a.length > 0 && a === b;
}

function foldName(value: string) {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toUpperCase()
    .replace(/[^A-Z]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function identityMatches(nome: string, cognome: string, recordNome: string, recordCognome: string) {
  const first = foldName(nome);
  const last = foldName(cognome);
  return first.length > 0 && last.length > 0 && first === foldName(recordNome) && last === foldName(recordCognome);
}

type RuiRecord = {
  NOME?: string;
  COGNOME?: string;
  NOMINATIVO?: string;
  MATRICOLA?: string;
  SEZIONE?: string;
  ID_ISCRIZIONE?: string;
  PG_PF?: string;
  CODICE_FISCALE?: string;
  PARTITA_IVA?: string;
  PIVA?: string;
  DATA_NASCITA?: string;
  EMAIL?: string;
  PEC?: string;
  OPERATIVITA_GENERALE?: string;
};

export type RuiCollaboratore = {
  nome: string;
  cognome: string;
  denominazione: string;
  rui: string;
  sezione: string;
  natura: "PF" | "PG" | "";
  codiceFiscale: string;
  partitaIva: string;
  dataNascita: string;
  email: string;
  indirizzo: string;
  cap: string;
  comune: string;
  provincia: string;
};

export type RuiMandante = {
  denominazione: string;
  tipo: "compagnia" | "agente" | "broker";
  rui: string;
};

export type RuiSede = {
  indirizzo: string;
  cap: string;
  comune: string;
  provincia: string;
};

export type RuiAnagrafica = {
  rui: string;
  denominazione: string;
  nome: string;
  cognome: string;
  sezione: string;
  natura: "PF" | "PG" | "";
  codiceFiscale: string;
  partitaIva: string;
  dataNascita: string;
  indirizzo: string;
  cap: string;
  comune: string;
  provincia: string;
  sedi: RuiSede[];
  collaboratori: RuiCollaboratore[];
  mandanti: RuiMandante[];
};

const managerRoot = "https://ruipubblico.ivass.it/inquiry-public-manager";
const registryBase = `${managerRoot}/inquiry-public`;

const testAnagrafica: RuiAnagrafica = {
  rui: "000000",
  denominazione: "Agenzia Prova BrokerAI",
  nome: "Utente",
  cognome: "Prova",
  sezione: "A",
  natura: "PG",
  codiceFiscale: "",
  partitaIva: "01234567890",
  dataNascita: "",
  indirizzo: "Via della Prova 1",
  cap: "00100",
  comune: "Roma",
  provincia: "RM",
  sedi: [{ indirizzo: "Via della Prova 1", cap: "00100", comune: "Roma", provincia: "RM" }],
  collaboratori: [
    {
      nome: "Luca",
      cognome: "Bianchi",
      denominazione: "Luca Bianchi",
      rui: "E000000001",
      sezione: "E",
      natura: "PF",
      codiceFiscale: "",
      partitaIva: "",
      dataNascita: "1980-01-15",
      email: "",
      indirizzo: "",
      cap: "",
      comune: "",
      provincia: "",
    },
    {
      nome: "Giulia",
      cognome: "Verdi",
      denominazione: "Giulia Verdi",
      rui: "E000000002",
      sezione: "E",
      natura: "PF",
      codiceFiscale: "",
      partitaIva: "",
      dataNascita: "",
      email: "",
      indirizzo: "",
      cap: "",
      comune: "",
      provincia: "",
    },
    {
      nome: "Andrea",
      cognome: "Neri",
      denominazione: "Andrea Neri",
      rui: "E000000003",
      sezione: "E",
      natura: "PF",
      codiceFiscale: "",
      partitaIva: "",
      dataNascita: "",
      email: "",
      indirizzo: "",
      cap: "",
      comune: "",
      provincia: "",
    },
  ],
  mandanti: [
    { denominazione: "Allianz", tipo: "compagnia", rui: "" },
    { denominazione: "UnipolSai", tipo: "compagnia", rui: "" },
    { denominazione: "Agenzia Esempio", tipo: "agente", rui: "A000000010" },
    { denominazione: "Broker Esempio", tipo: "broker", rui: "B000000010" },
  ],
};

export async function verifyOwnerRui(rui: string, nome: string, cognome: string) {
  if (rui === "000000") return { ok: true as const };
  const canonical = canonicalRui(rui);
  if (!canonical) {
    return {
      ok: false as const,
      error: "Il RUI deve essere la lettera di sezione seguita dalle cifre, ad esempio A000123456. Per la prova usa 000000.",
    };
  }

  try {
    const typed = normalizeRui(rui) ?? "";
    const records = await searchRegistry(canonical, false);
    const sameNumber = records.filter((record) => ruiIdentical(typed, record.MATRICOLA ?? ""));
    const person = sameNumber.find(
      (record) =>
        record.PG_PF !== "PG" && identityMatches(nome, cognome, record.NOME ?? "", record.COGNOME ?? ""),
    );
    if (person) return { ok: true as const };
    const company = sameNumber.find((record) => record.PG_PF === "PG");
    if (company && (await personRepresentsCompany(nome, cognome, typed))) return { ok: true as const };
    return { ok: false as const, error: mismatchMessage };
  } catch {
    return {
      ok: false as const,
      error: "Il registro RUI non è raggiungibile in questo momento. Riprova tra poco.",
    };
  }
}

const registryCache = new Map<string, { at: number; value: RuiAnagrafica }>();
const registryCacheMs = 10 * 60 * 1000;

export async function lookupRui(rui: string): Promise<RuiAnagrafica | null> {
  if (rui === "000000") return testAnagrafica;
  const canonical = canonicalRui(rui);
  if (!canonical) return null;
  const cached = registryCache.get(canonical);
  if (cached && Date.now() - cached.at < registryCacheMs) return cached.value;

  const records = await searchRegistry(canonical, false);
  const record = records.find((item) => ruiEquivalent(item.MATRICOLA ?? "", canonical));
  if (!record?.ID_ISCRIZIONE) return null;

  const agency = await agencyRecord(record);
  const [places, collaborators, mandanti] = await Promise.all([
    readPlaces(agency.ID_ISCRIZIONE ?? ""),
    readCollaborators(agency.ID_ISCRIZIONE ?? ""),
    readMandati(agency.ID_ISCRIZIONE ?? ""),
  ]);
  const nome = clean(record.NOME);
  const cognome = clean(record.COGNOME);
  const identity = identityFromRecord(agency);
  const profile: RuiAnagrafica = {
    rui: canonicalRui(agency.MATRICOLA ?? "") || canonical,
    denominazione: clean(agency.NOMINATIVO) || [cognome, nome].filter(Boolean).join(" "),
    nome,
    cognome,
    sezione: clean(agency.SEZIONE || record.SEZIONE).slice(0, 1),
    natura: identity.natura,
    codiceFiscale: identity.codiceFiscale,
    partitaIva: identity.partitaIva,
    dataNascita: identity.dataNascita,
    indirizzo: places.principale.indirizzo,
    cap: places.principale.cap,
    comune: places.principale.comune,
    provincia: places.principale.provincia,
    sedi: places.sedi,
    collaboratori: collaborators,
    mandanti,
  };
  registryCache.set(canonical, { at: Date.now(), value: profile });
  return profile;
}

/** Operatività sul registro RUI: OPERATIVITA_GENERALE = 0 significa inoperativo. */
export async function intermediarioInoperativo(rui: string): Promise<boolean> {
  if (!rui || rui === "000000") return false;
  const typed = normalizeRui(rui);
  const canonical = canonicalRui(rui);
  if (!typed || !canonical) return false;
  const records = await searchRegistry(canonical, false);
  const same = records.filter(
    (record) => ruiEquivalent(record.MATRICOLA ?? "", canonical) || ruiIdentical(typed, record.MATRICOLA ?? ""),
  );
  const record = same.find((item) => item.PG_PF === "PG") ?? same[0];
  if (!record) return false;
  if (statoPersona(record).inoperativo) return true;
  const agency = await agencyRecord(record);
  return statoPersona(agency).inoperativo;
}

/** Arricchisce i collaboratori in import/setup: PF → data di nascita; società → indirizzo. */
export async function completaCollaboratoriRui(people: RuiCollaboratore[]) {
  return enrichCollaboratori(people);
}

export async function lookupDirectory(rui: string) {
  if (rui === "000000") {
    return {
      rui: testAnagrafica.rui,
      denominazione: testAnagrafica.denominazione,
      nome: testAnagrafica.nome,
      cognome: testAnagrafica.cognome,
      sezione: testAnagrafica.sezione,
      indirizzo: testAnagrafica.indirizzo,
      cap: testAnagrafica.cap,
      comune: testAnagrafica.comune,
      provincia: testAnagrafica.provincia,
      sedi: testAnagrafica.sedi,
      mandanti: testAnagrafica.mandanti,
    };
  }
  const canonical = canonicalRui(rui);
  if (!canonical) return null;
  const cached = registryCache.get(canonical);
  if (cached && Date.now() - cached.at < registryCacheMs) return cached.value;
  const records = await searchRegistry(canonical, false);
  const record = records.find((item) => ruiEquivalent(item.MATRICOLA ?? "", canonical));
  if (!record?.ID_ISCRIZIONE) return null;
  const agency = await agencyRecord(record);
  const [places, mandanti] = await Promise.all([
    readPlaces(agency.ID_ISCRIZIONE ?? ""),
    readMandati(agency.ID_ISCRIZIONE ?? ""),
  ]);
  const nome = clean(record.NOME);
  const cognome = clean(record.COGNOME);
  const identity = identityFromRecord(agency);
  return {
    rui: canonicalRui(agency.MATRICOLA ?? "") || canonical,
    denominazione: clean(agency.NOMINATIVO) || [cognome, nome].filter(Boolean).join(" "),
    nome,
    cognome,
    sezione: clean(agency.SEZIONE || record.SEZIONE).slice(0, 1),
    natura: identity.natura,
    codiceFiscale: identity.codiceFiscale,
    partitaIva: identity.partitaIva,
    dataNascita: identity.dataNascita,
    indirizzo: places.principale.indirizzo,
    cap: places.principale.cap,
    comune: places.principale.comune,
    provincia: places.principale.provincia,
    sedi: places.sedi,
    collaboratori: [],
    mandanti,
  };
}

export async function lookupSeats(rui: string): Promise<RuiSede[]> {
  if (rui === "000000") return testAnagrafica.sedi;
  const canonical = canonicalRui(rui);
  if (!canonical) return [];
  const cached = registryCache.get(canonical);
  if (cached && Date.now() - cached.at < registryCacheMs) return cached.value.sedi;
  const records = await searchRegistry(canonical, false);
  const record = records.find((item) => ruiEquivalent(item.MATRICOLA ?? "", canonical));
  if (!record?.ID_ISCRIZIONE) return [];
  const agency = await agencyRecord(record);
  const places = await readPlaces(agency.ID_ISCRIZIONE ?? "");
  return places.sedi;
}

export async function registrationCompanies(rui: string, nome: string, cognome: string): Promise<string[] | null> {
  if (rui === "000000") return [testAnagrafica.denominazione];
  const typed = normalizeRui(rui);
  const canonical = canonicalRui(rui);
  if (!typed || !canonical) return null;
  const records = await searchRegistry(canonical, false);
  const sameNumber = records.filter((record) => ruiIdentical(typed, record.MATRICOLA ?? ""));
  const person = sameNumber.find(
    (record) => record.PG_PF !== "PG" && identityMatches(nome, cognome, record.NOME ?? "", record.COGNOME ?? ""),
  );
  if (person) {
    const names = await companyNames(person);
    return names.length > 0 ? names : null;
  }
  const company = sameNumber.find((record) => record.PG_PF === "PG");
  if (company && (await personRepresentsCompany(nome, cognome, typed))) {
    const name = clean(company.NOMINATIVO);
    return name ? [name] : null;
  }
  return null;
}

export type SocietaCollaborazione = {
  denominazione: string;
  rui: string;
  sezione: string;
  tipo: "agente" | "broker";
  individuale: boolean;
  indirizzo: string;
  cap: string;
  comune: string;
  provincia: string;
  inoperativo: boolean;
  inoperativoDal: string;
  giaCensita?: boolean;
};

export type RicercaCollaborazione = {
  nome: string;
  cognome: string;
  rui: string;
  sezione: string;
  inoperativo: boolean;
  inoperativoDal: string;
  societa: SocietaCollaborazione[];
};

/** Agente o broker esterno: nome e cognome, più le società (con il loro numero RUI) da scegliere. */
export async function lookupSocietaCollaborazione(rui: string): Promise<RicercaCollaborazione | null> {
  const typed = normalizeRui(rui);
  if (!typed) return null;
  if (typed === "000000") {
    return {
      nome: "Utente",
      cognome: "Prova",
      rui: "000000",
      sezione: "A",
      societa: [
        {
          denominazione: "Agenzia Esempio",
          rui: "A000000010",
          sezione: "A",
          tipo: "agente",
          individuale: false,
          indirizzo: "Via Roma 1",
          cap: "00100",
          comune: "Roma",
          provincia: "RM",
          inoperativo: false,
          inoperativoDal: "",
        },
        {
          denominazione: "Broker Esempio",
          rui: "B000000010",
          sezione: "B",
          tipo: "broker",
          individuale: false,
          indirizzo: "Via Milano 2",
          cap: "20100",
          comune: "Milano",
          provincia: "MI",
          inoperativo: false,
          inoperativoDal: "",
        },
      ],
      inoperativo: false,
      inoperativoDal: "",
    };
  }
  const canonical = canonicalRui(typed);
  if (!canonical) return null;
  const records = await searchRegistry(canonical, false);
  const same = records.filter(
    (record) => ruiEquivalent(record.MATRICOLA ?? "", canonical) || ruiIdentical(typed, record.MATRICOLA ?? ""),
  );
  const person = same.find((record) => record.PG_PF !== "PG" && record.ID_ISCRIZIONE);
  if (person) return profiloCollaborazioneDaPersona(person);
  const company = same.find((record) => record.PG_PF === "PG");
  if (!company) return null;
  return profiloCollaborazioneDaSocieta(company);
}

async function profiloCollaborazioneDaPersona(record: RuiRecord): Promise<RicercaCollaborazione | null> {
  const nome = clean(record.NOME);
  const cognome = clean(record.COGNOME);
  const matricola = canonicalRui(record.MATRICOLA ?? "") || clean(record.MATRICOLA).toUpperCase();
  const sezione = clean(record.SEZIONE).slice(0, 1) || matricola.slice(0, 1);
  const stato = statoPersona(record);
  const societa = await elencoSocieta(record, stato);
  if (!nome && !cognome && societa.length === 0) return null;
  return {
    nome,
    cognome,
    rui: matricola,
    sezione,
    inoperativo: stato.inoperativo,
    inoperativoDal: stato.dal,
    societa,
  };
}

async function profiloCollaborazioneDaSocieta(record: RuiRecord): Promise<RicercaCollaborazione | null> {
  const societa = voceSocieta(clean(record.NOMINATIVO), clean(record.MATRICOLA), false);
  if (!societa) return null;
  const stato = statoPersona(record);
  const completa = await conSede(
    { ...societa, inoperativo: stato.inoperativo, inoperativoDal: "" },
    record.ID_ISCRIZIONE ?? "",
  );
  return {
    nome: "",
    cognome: "",
    rui: completa.rui,
    sezione: completa.sezione,
    inoperativo: stato.inoperativo,
    inoperativoDal: stato.dal,
    societa: [completa],
  };
}

async function conSede(voce: SocietaCollaborazione, idIscrizione: string): Promise<SocietaCollaborazione> {
  const sede = await sedeAnagrafica(idIscrizione);
  return { ...voce, ...sede };
}

async function sedeAnagrafica(idIscrizione: string) {
  const empty = { indirizzo: "", cap: "", comune: "", provincia: "" };
  if (!idIscrizione) return empty;
  try {
    const places = await readPlaces(idIscrizione);
    const sede =
      places.principale.indirizzo || places.principale.comune ? places.principale : places.sedi[0];
    if (!sede) return empty;
    return { indirizzo: sede.indirizzo, cap: sede.cap, comune: sede.comune, provincia: sede.provincia };
  } catch {
    return empty;
  }
}

function statoPersona(record: RuiRecord) {
  return { inoperativo: clean(record.OPERATIVITA_GENERALE) === "0", dal: "" };
}

async function elencoSocieta(
  record: RuiRecord,
  statoPersona: { inoperativo: boolean; dal: string },
): Promise<SocietaCollaborazione[]> {
  const companies: SocietaCollaborazione[] = [];
  const seen = new Set<string>();
  const personRui = canonicalRui(record.MATRICOLA ?? "") || "";
  if (record.ID_ISCRIZIONE && record.PG_PF !== "PG") {
    try {
      const roles = await registryGet<{
        content?: Array<{ MATRICOLA?: string; NOMINATIVO?: string }>;
      }>("/ricerca/operativitaSocietaria", { idIscrizione: record.ID_ISCRIZIONE });
      for (const row of roles.content ?? []) {
        const voce = voceSocieta(clean(row.NOMINATIVO), clean(row.MATRICOLA), false);
        if (!voce || seen.has(voce.rui) || voce.rui === personRui) continue;
        seen.add(voce.rui);
        companies.push(voce);
      }
    } catch {
      // Senza elenco società resta il titolo individuale.
    }
  }
  if (companies.length > 0) {
    return Promise.all(companies.map((voce) => completaSocieta(voce)));
  }
  const sezione = clean(record.SEZIONE).slice(0, 1);
  if (sezione !== "A" && sezione !== "B") return [];
  const nome = [clean(record.COGNOME), clean(record.NOME)].filter(Boolean).join(" ");
  const individuale = voceSocieta(nome || "A titolo individuale", clean(record.MATRICOLA), true);
  if (!individuale) return [];
  return [
    await conSede(
      { ...individuale, inoperativo: statoPersona.inoperativo, inoperativoDal: "" },
      record.ID_ISCRIZIONE ?? "",
    ),
  ];
}

async function completaSocieta(voce: SocietaCollaborazione) {
  const canonical = canonicalRui(voce.rui);
  let found: RuiRecord | undefined;
  if (canonical) {
    try {
      const records = await searchRegistry(canonical, false);
      found = records.find((item) => ruiEquivalent(item.MATRICOLA ?? "", canonical) && item.PG_PF === "PG") ??
        records.find((item) => ruiEquivalent(item.MATRICOLA ?? "", canonical));
    } catch {
      found = undefined;
    }
  }
  const sede = await conSede(voce, found?.ID_ISCRIZIONE ?? "");
  if (clean(found?.OPERATIVITA_GENERALE) !== "0" || !found) return sede;
  return { ...sede, inoperativo: true, inoperativoDal: "" };
}

function voceSocieta(denominazione: string, matricola: string, individuale: boolean): SocietaCollaborazione | null {
  const rui = canonicalRui(matricola) || matricola.trim().toUpperCase();
  const sezione = rui.slice(0, 1);
  if (!denominazione.trim() || (sezione !== "A" && sezione !== "B")) return null;
  return {
    denominazione: denominazione.replace(/\s+/g, " ").trim(),
    rui,
    sezione,
    tipo: sezione === "B" ? "broker" : "agente",
    individuale,
    indirizzo: "",
    cap: "",
    comune: "",
    provincia: "",
    inoperativo: false,
    inoperativoDal: "",
  };
}

const individualLabel = "A titolo individuale";

async function companyNames(record: RuiRecord) {
  if (record.PG_PF === "PG") {
    const name = clean(record.NOMINATIVO);
    return name ? [name] : [];
  }
  if (!record.ID_ISCRIZIONE) return [individualLabel];
  try {
    const roles = await registryGet<{
      content?: Array<{ MATRICOLA?: string; NOMINATIVO?: string }>;
    }>("/ricerca/operativitaSocietaria", { idIscrizione: record.ID_ISCRIZIONE });
    const names: string[] = [];
    const seen = new Set<string>();
    for (const row of roles.content ?? []) {
      const name = clean(row.NOMINATIVO);
      if (!row.MATRICOLA || !name || seen.has(name.toUpperCase())) continue;
      seen.add(name.toUpperCase());
      names.push(name);
    }
    if (names.length === 0 || (await hasPersonalMandates(record.ID_ISCRIZIONE))) names.push(individualLabel);
    return names;
  } catch {
    const agency = await agencyRecord(record);
    if (agency.PG_PF === "PG") {
      const name = clean(agency.NOMINATIVO);
      if (!name) return [individualLabel];
      const names = [name];
      if (await hasPersonalMandates(record.ID_ISCRIZIONE ?? "")) names.push(individualLabel);
      return names;
    }
    return [individualLabel];
  }
}

async function hasPersonalMandates(idIscrizione: string) {
  try {
    for (let page = 0; page < 4; page += 1) {
      const payload = await registryGet<{
        content?: Array<{ DATA_CESSAZIONE?: string }>;
        last?: boolean;
      }>("/incarichi/incarichi", { idIscrizione, page: String(page), size: "50" });
      if ((payload.content ?? []).some((row) => !clean(row.DATA_CESSAZIONE))) return true;
      if (payload.last || (payload.content ?? []).length === 0) break;
    }
  } catch {
    return false;
  }
  return false;
}

async function agencyRecord(record: RuiRecord) {
  if (record.PG_PF === "PG" || !record.ID_ISCRIZIONE) return record;
  const company = await representedCompany(record.ID_ISCRIZIONE);
  if (!company?.MATRICOLA) return record;
  const records = await searchRegistry(canonicalRui(company.MATRICOLA) ?? company.MATRICOLA, false);
  const found = records.find((item) => ruiEquivalent(item.MATRICOLA ?? "", company.MATRICOLA ?? ""));
  return found?.ID_ISCRIZIONE ? found : record;
}

async function representedCompany(idIscrizione: string) {
  try {
    const roles = await registryGet<{
      content?: Array<{ MATRICOLA?: string; NOMINATIVO?: string; QUALIFICA_INTERMEDIARIO?: string }>;
    }>("/ricerca/operativitaSocietaria", { idIscrizione });
    const rows = roles.content ?? [];
    return (
      rows.find((row) => row.MATRICOLA && /responsabile/i.test(row.QUALIFICA_INTERMEDIARIO ?? "")) ??
      rows.find((row) => row.MATRICOLA) ??
      null
    );
  } catch {
    return null;
  }
}

async function personRepresentsCompany(nome: string, cognome: string, companyRui: string) {
  const payload = await registryGet<{ content?: RuiRecord[] }>("/ricerca/anagrafiche", {
    page: "0",
    size: "10",
    cognome: foldName(cognome),
    nome: foldName(nome),
    pgPf: "PF",
    sezione: "A,B,C,D,E,F,G",
    accessorieta: "0",
  });
  const people = (payload.content ?? []).filter(
    (record) =>
      Boolean(record.ID_ISCRIZIONE) && identityMatches(nome, cognome, record.NOME ?? "", record.COGNOME ?? ""),
  );
  for (const person of people.slice(0, 5)) {
    const roles = await registryGet<{ content?: Array<{ MATRICOLA?: string }> }>("/ricerca/operativitaSocietaria", {
      idIscrizione: person.ID_ISCRIZIONE ?? "",
    });
    const linked = (roles.content ?? []).some((role) => ruiEquivalent(role.MATRICOLA ?? "", companyRui));
    if (linked) return true;
  }
  return false;
}

async function searchRegistry(matricola: string, personOnly: boolean) {
  const payload = await registryGet<{ content?: RuiRecord[] }>("/ricerca/anagrafiche", {
    page: "0",
    size: "5",
    matricola,
    sezione: "A,B,C,D,E,F,G",
    accessorieta: "0",
    ...(personOnly ? { pgPf: "PF" } : {}),
  });
  return payload.content ?? [];
}

async function readMandati(idIscrizione: string) {
  const found: RuiMandante[] = [];
  const seen = new Set<string>();
  for (let page = 0; page < 4; page += 1) {
    const payload = await registryGet<{
      content?: Array<{ COMPAGNIA?: string; DATA_CESSAZIONE?: string }>;
      last?: boolean;
    }>("/incarichi/incarichi", { idIscrizione, page: String(page), size: "50" });
    for (const row of payload.content ?? []) {
      if (clean(row.DATA_CESSAZIONE)) continue;
      const denominazione = clean(row.COMPAGNIA);
      const key = denominazione.toUpperCase();
      if (!denominazione || seen.has(key)) continue;
      seen.add(key);
      found.push({ denominazione, tipo: "compagnia", rui: "" });
    }
    if (payload.last || (payload.content ?? []).length === 0) break;
  }
  return found;
}

async function readPlaces(idIscrizione: string) {
  const rows: Array<{ INDIRIZZO?: string; CIVICO?: string; CAP?: string; COMUNE?: string; SIGLA?: string; TIPO_SEDE?: string }> = [];
  for (let page = 0; page < 4; page += 1) {
    const payload = await registryGet<{
      content?: Array<{ INDIRIZZO?: string; CIVICO?: string; CAP?: string; COMUNE?: string; SIGLA?: string; TIPO_SEDE?: string }>;
      last?: boolean;
    }>("/attivita/sedeLegaleOperativa", { idIscrizione, page: String(page), size: "50" });
    rows.push(...(payload.content ?? []));
    if (payload.last || (payload.content ?? []).length === 0) break;
  }
  const empty = { indirizzo: "", cap: "", comune: "", provincia: "" };
  const principale = rows.find((row) => row.TIPO_SEDE === "1") ?? rows[0];
  const operative = rows.filter((row) => row.TIPO_SEDE === "2");
  const chosen = operative.length > 0 ? operative : rows;
  const sedi: RuiSede[] = [];
  const seen = new Set<string>();
  for (const row of chosen) {
    const sede = sedeFrom(row);
    if (!sede.indirizzo && !sede.comune) continue;
    const key = [sede.indirizzo, sede.cap, sede.comune, sede.provincia].join("|").toUpperCase();
    if (seen.has(key)) continue;
    seen.add(key);
    sedi.push(sede);
  }
  return { principale: principale ? sedeFrom(principale) : empty, sedi };
}

function sedeFrom(row: { INDIRIZZO?: string; CIVICO?: string; CAP?: string; COMUNE?: string; SIGLA?: string }): RuiSede {
  return {
    indirizzo: [clean(row.INDIRIZZO), clean(row.CIVICO)].filter(Boolean).join(" "),
    cap: clean(row.CAP),
    comune: clean(row.COMUNE),
    provincia: clean(row.SIGLA),
  };
}

async function readCollaborators(idIscrizione: string) {
  const found: RuiCollaboratore[] = [];
  const seen = new Set<string>();
  for (let page = 0; page < 4; page += 1) {
    const payload = await registryGet<{
      content?: Array<{
        NOME?: string;
        COGNOME?: string;
        NOMINATIVO?: string;
        RAGIONE_SOCIALE?: string;
        MATRICOLA?: string;
        SEZIONE?: string;
        DATA_FINE_RAPPORTO?: string;
      }>;
      last?: boolean;
    }>("/collaboratoriAll", {
      idIscrizioneIntermediario: idIscrizione,
      page: String(page),
      size: "50",
      sort: "MATRICOLA,asc",
    });
    for (const row of payload.content ?? []) {
      const sezione = clean(row.SEZIONE).slice(0, 1);
      const matricola = clean(row.MATRICOLA).toUpperCase();
      if (clean(row.DATA_FINE_RAPPORTO)) continue;
      if (sezione !== "E" && !matricola.startsWith("E")) continue;
      if (!matricola || seen.has(matricola)) continue;
      seen.add(matricola);
      const nome = clean(row.NOME);
      const cognome = clean(row.COGNOME);
      const denominazione =
        clean(row.RAGIONE_SOCIALE) || clean(row.NOMINATIVO) || [nome, cognome].filter(Boolean).join(" ");
      if (!denominazione) continue;
      found.push({
        nome,
        cognome,
        denominazione,
        rui: matricola,
        sezione: "E",
        natura: clean(row.RAGIONE_SOCIALE) && !nome ? "PG" : "PF",
        codiceFiscale: "",
        partitaIva: "",
        dataNascita: "",
        email: "",
        indirizzo: "",
        cap: "",
        comune: "",
        provincia: "",
      });
    }
    if (payload.last || (payload.content ?? []).length === 0) break;
  }
  return found;
}

function clean(value: string | undefined) {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

function identityFromRecord(record: RuiRecord) {
  const natura = record.PG_PF === "PG" ? ("PG" as const) : record.PG_PF === "PF" ? ("PF" as const) : ("" as const);
  return {
    natura,
    codiceFiscale: clean(record.CODICE_FISCALE),
    partitaIva: clean(record.PARTITA_IVA || record.PIVA),
    dataNascita: normalizeRuiDate(record.DATA_NASCITA),
  };
}

function normalizeRuiDate(value: string | undefined) {
  const raw = clean(value);
  if (!raw) return "";
  const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const it = raw.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/);
  if (it) return `${it[3]}-${it[2].padStart(2, "0")}-${it[1].padStart(2, "0")}`;
  return "";
}

function eSocietaCollaboratore(person: RuiCollaboratore) {
  return person.natura === "PG" || (!person.nome && Boolean(person.denominazione));
}

/** Arricchimento minimo in parallelo: PF → data di nascita; società → indirizzo. */
async function enrichCollaboratori(people: RuiCollaboratore[]) {
  if (people.length === 0) return people;
  const concurrency = Math.min(8, people.length);
  const out = new Array<RuiCollaboratore>(people.length);
  let next = 0;
  async function worker() {
    while (next < people.length) {
      const index = next;
      next += 1;
      out[index] = await enrichCollaboratore(people[index]!);
    }
  }
  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  return out;
}

async function enrichCollaboratore(person: RuiCollaboratore): Promise<RuiCollaboratore> {
  if (!person.rui) return person;
  const societa = eSocietaCollaboratore(person);
  // Re-import: salta se il dato minimo utile c'è già.
  if (societa ? Boolean(person.indirizzo) : Boolean(person.dataNascita)) return person;
  try {
    const records = await searchRegistry(person.rui, false);
    const record = records.find((item) => ruiEquivalent(item.MATRICOLA ?? "", person.rui));
    if (!record) return person;
    const identity = identityFromRecord(record);
    const natura = identity.natura || person.natura;
    const isPg = natura === "PG" || societa;

    if (isPg) {
      const seats = record.ID_ISCRIZIONE ? await readPlaces(record.ID_ISCRIZIONE).catch(() => null) : null;
      return {
        ...person,
        denominazione: person.denominazione || clean(record.NOMINATIVO) || person.denominazione,
        natura: "PG",
        indirizzo: seats?.principale.indirizzo || person.indirizzo,
        cap: seats?.principale.cap || person.cap,
        comune: seats?.principale.comune || person.comune,
        provincia: seats?.principale.provincia || person.provincia,
      };
    }

    return {
      ...person,
      nome: person.nome || clean(record.NOME),
      cognome: person.cognome || clean(record.COGNOME),
      denominazione:
        person.denominazione ||
        clean(record.NOMINATIVO) ||
        [clean(record.NOME), clean(record.COGNOME)].filter(Boolean).join(" "),
      natura: "PF",
      dataNascita: identity.dataNascita || person.dataNascita,
    };
  } catch {
    return person;
  }
}

export type IntermediarioStampato = {
  denominazione: string;
  rui: string;
  sezione: string;
  canale: "altra_agenzia" | "altro_broker";
  indirizzo: string;
  cap: string;
  comune: string;
  provincia: string;
};

const printCache = new Map<string, { at: number; value: IntermediarioStampato | null }>();
const streetStop = new Set(["via", "viale", "vle", "piazza", "pzza", "corso", "largo", "numero", "civico", "strada", "contrada", "localita", "traversa", "vicolo", "piazzale"]);

function foldPrint(value: string) {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function printedPlace(value: string) {
  const flat = value.replace(/\s+/g, " ").trim();
  const cap = flat.match(/\b(\d{5})\b/)?.[1] ?? "";
  const city = flat.match(/\b\d{5}\s+([A-Za-zÀ-ÿ' ]{2,40}?)\s*\(([A-Za-z]{2})\)/)?.[1]?.replace(/\s+/g, " ").trim() ?? "";
  const sigla = flat.match(/\(([A-Za-z]{2})\)/)?.[1]?.toUpperCase() ?? "";
  const cityFold = foldPrint(city);
  const street = foldPrint(flat)
    .split(" ")
    .filter((token) => token.length >= 5 && !/^\d+$/.test(token) && !streetStop.has(token) && token !== cityFold);
  return { cap, city, sigla, street };
}

function placeConfirms(printed: string, seats: RuiSede[]) {
  const place = printedPlace(printed);
  if (place.street.length === 0) return false;
  return seats.some((seat) => {
    const seatFold = foldPrint(`${seat.indirizzo} ${seat.comune}`);
    const streetHit = place.street.some((token) => seatFold.includes(token));
    const capHit = !place.cap || seat.cap.replace(/\D/g, "") === place.cap;
    const cityHit = !place.city || (foldPrint(seat.comune).length >= 4 && foldPrint(place.city) === foldPrint(seat.comune));
    return streetHit && capHit && cityHit;
  });
}

function agencyNumber(denominazione: string) {
  const numbers = foldPrint(denominazione)
    .split(" ")
    .filter((part) => /^\d{2,4}$/.test(part))
    .sort((a, b) => b.length - a.length);
  return numbers[0] ?? "";
}

function fallbackWord(denominazione: string, city: string) {
  const cityFold = foldPrint(city);
  const generic = new Set(["agenzia", "agenzie", "broker", "assicurazioni", "assicurazione", "societa"]);
  const brands = new Set(["allianz", "unipol", "unipolsai", "generali", "axa", "zurich", "reale", "cattolica", "itas", "groupama", "helvetia", "quixa", "prima"]);
  const words = foldPrint(denominazione)
    .split(" ")
    .filter((part) => part.length >= 4 && part !== cityFold && !generic.has(part) && !streetStop.has(part) && !/^\d+$/.test(part));
  const brand = words.find((part) => brands.has(part));
  if (brand) return brand;
  words.sort((a, b) => b.length - a.length);
  return words[0] ?? "";
}

type AnagraficaPage = { content?: RuiRecord[]; totalElements?: number };
type ProvinceRow = { id?: { codiceProvincia?: number | string } | number | string; sigla?: string };

function provinceCode(row: ProvinceRow) {
  const id = row.id;
  if (id && typeof id === "object") return id.codiceProvincia ? String(id.codiceProvincia) : "";
  return id ? String(id) : "";
}
type TownRow = { id?: { codiceComune?: string | number }; comune?: string };

let provinceRows: ProvinceRow[] | null = null;
const townCodes = new Map<string, string>();

async function comuneCode(city: string, sigla: string) {
  const key = `${sigla}|${foldPrint(city)}`;
  const cached = townCodes.get(key);
  if (cached !== undefined) return cached;
  if (!provinceRows) {
    provinceRows = await registryFetch<ProvinceRow[]>(`${managerRoot}/mtd/province`, 8_000);
  }
  const province = provinceRows.find((row) => clean(row.sigla).toUpperCase() === sigla);
  const code = province ? provinceCode(province) : "";
  if (!code) {
    townCodes.set(key, "");
    return "";
  }
  const towns = await registryFetch<TownRow[]>(`${managerRoot}/mtd/comuni/${code}`, 8_000);
  const town = towns.find((row) => foldPrint(row.comune ?? "") === foldPrint(city));
  const townCode = town?.id?.codiceComune ? String(town.id.codiceComune) : "";
  townCodes.set(key, townCode);
  return townCode;
}

function canaleDiSezione(sezione: string): IntermediarioStampato["canale"] | null {
  if (sezione === "A") return "altra_agenzia";
  if (sezione === "B") return "altro_broker";
  return null;
}

function intermediarioDaScheda(record: RuiRecord): IntermediarioStampato | null {
  const sezione = clean(record.SEZIONE || record.MATRICOLA).slice(0, 1).toUpperCase();
  const canale = canaleDiSezione(sezione);
  const matricola = canonicalRui(record.MATRICOLA ?? "");
  if (!canale || !matricola) return null;
  const nome = clean(record.NOME);
  const cognome = clean(record.COGNOME);
  return {
    denominazione: clean(record.NOMINATIVO) || [cognome, nome].filter(Boolean).join(" "),
    rui: matricola,
    sezione,
    canale,
    indirizzo: "",
    cap: "",
    comune: "",
    provincia: "",
  };
}

async function confirmedCandidate(record: RuiRecord, indirizzo: string): Promise<IntermediarioStampato | null> {
  const base = intermediarioDaScheda(record);
  if (!base || !record.ID_ISCRIZIONE) return null;
  const seats = await readMatchSeats(record.ID_ISCRIZIONE);
  const sede = seats.find((seat) => placeConfirms(indirizzo, [seat]));
  if (!sede) return null;
  return {
    ...base,
    indirizzo: sede.indirizzo,
    cap: sede.cap,
    comune: sede.comune,
    provincia: sede.provincia,
  };
}

async function readMatchSeats(idIscrizione: string) {
  const payload = await registryGet<{
    content?: Array<{ INDIRIZZO?: string; CIVICO?: string; CAP?: string; COMUNE?: string; SIGLA?: string }>;
  }>(
    "/attivita/sedeLegaleOperativa",
    { idIscrizione, page: "0", size: "20" },
    8_000,
  );
  return (payload.content ?? []).map((row) => sedeFrom(row));
}

function recordLabel(record: RuiRecord) {
  return clean(record.NOMINATIVO) || [clean(record.COGNOME), clean(record.NOME)].filter(Boolean).join(" ");
}

function namePrefersRecord(printedName: string, record: RuiRecord) {
  const want = foldPrint(printedName);
  const got = foldPrint(recordLabel(record));
  if (!want || !got) return false;
  if (want === got || got.includes(want) || want.includes(got)) return true;
  const number = agencyNumber(printedName);
  if (number && !got.includes(number)) return false;
  const wantParts = want.split(" ").filter((part) => part.length >= 4 || /^\d{2,4}$/.test(part));
  const gotParts = new Set(got.split(" "));
  return wantParts.length > 0 && wantParts.every((part) => gotParts.has(part));
}

async function matchOnce(params: Record<string, string>, indirizzo: string, printedName = "") {
  const page = await registryGet<AnagraficaPage>(
    "/ricerca/anagrafiche",
    { page: "0", size: "8", sezione: "A,B", accessorieta: "0", ...params },
    12_000,
  );
  const records = page.content ?? [];
  const total = page.totalElements ?? records.length;
  if (total < 1) return null;
  if (total === 1) return records[0] ? intermediarioDaScheda(records[0]) : null;

  const preferred = printedName ? records.filter((record) => namePrefersRecord(printedName, record)) : [];
  if (preferred.length === 1) return intermediarioDaScheda(preferred[0]);

  // Con più candidati conferma con indirizzo; se il totale è alto prova comunque i preferiti o i primi risultati.
  if (printedPlace(indirizzo).street.length === 0) return null;
  const pool = (preferred.length > 0 ? preferred : records).slice(0, Math.min(5, preferred.length || records.length));
  if (total > 12 && preferred.length === 0) return null;
  const found = (await Promise.all(pool.map((record) => confirmedCandidate(record, indirizzo)))).filter(
    (item): item is IntermediarioStampato => Boolean(item),
  );
  return found.length === 1 ? found[0] : null;
}

export async function matchPrintedIntermediary(
  denominazione: string,
  indirizzo: string,
  opts?: { bypassCache?: boolean },
): Promise<IntermediarioStampato | null> {
  const name = denominazione.replace(/\s+/g, " ").trim();
  const place = indirizzo.replace(/\s+/g, " ").trim();
  const printed = printedPlace(place);
  if (!name) return null;
  const cacheKey = `${foldPrint(name)}|${foldPrint(place)}`;
  const cached = printCache.get(cacheKey);
  const cacheTtl = cached?.value ? registryCacheMs : 3_000;
  if (!opts?.bypassCache && cached && Date.now() - cached.at < cacheTtl) return cached.value;

  const number = agencyNumber(name);
  const word = fallbackWord(name, printed.city);
  let found: IntermediarioStampato | null = null;
  try {
    // Marchio + numero (es. ALLIANZ 871) è la chiave più precisa.
    if (word && number) {
      found = await matchOnce({ pgPf: "PG", ragSoc: `${word.toUpperCase()} ${number}` }, place, name);
    }
    // Solo numero agenzia, se resta univoco o combacia col nome stampato.
    if (!found && number) {
      found = await matchOnce({ pgPf: "PG", ragSoc: number }, place, name);
    }
    // Marchio + comune (es. ALLIANZ a Cosenza), anche come ripiego se il numero non basta.
    if (!found && word && printed.city && printed.sigla) {
      const code = await comuneCode(printed.city, printed.sigla);
      if (code) {
        if (number) {
          found = await matchOnce(
            { pgPf: "PG", ragSoc: `${word.toUpperCase()} ${number}`, codiceComune: code },
            place,
            name,
          );
        }
        if (!found) {
          found = await matchOnce({ pgPf: "PG", ragSoc: word.toUpperCase(), codiceComune: code }, place, name);
        }
      }
    }
    if (!found && word && !printed.city) {
      found = await matchOnce({ pgPf: "PG", ragSoc: word.toUpperCase() }, place, name);
    }
  } catch {
    // Non cacheare a lungo i fallimenti di rete: IVASS è intermittente.
    printCache.set(cacheKey, { at: Date.now(), value: null });
    return null;
  }
  printCache.set(cacheKey, { at: Date.now(), value: found });
  return found;
}

async function registryFetch<T>(url: string, timeoutMs = 20_000) {
  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });
  if (!response.ok) throw new Error("Registro RUI non disponibile");
  return (await response.json()) as T;
}

async function registryGet<T>(path: string, params: Record<string, string>, timeoutMs = 20_000) {
  const url = new URL(`${registryBase}${path}`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return registryFetch<T>(url.toString(), timeoutMs);
}

export { mismatchMessage };
