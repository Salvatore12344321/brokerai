/** Tassonomia standard: Macro-area (L1) → Linee prodotto strutturate (L2). */

export type LineaProdotto = {
  id: string;
  nome: string;
  macro: string;
  descrizione: string;
  sinonimi: string[];
  esclusioni: string[];
  ordine: number;
  isFallback?: boolean;
};

export const TUTTE_LE_LINEE: readonly LineaProdotto[] = [
  // —— Casa e Patrimonio ——
  {
    id: "casa_abitazione",
    nome: "Casa / Abitazione",
    macro: "Casa e Patrimonio",
    descrizione: "Incendio, furto, globale fabbricati e abitazione civile.",
    sinonimi: ["Casa", "Abitazione", "Globale fabbricati", "Incendio furto casa", "Multirischi abitazione"],
    esclusioni: [],
    ordine: 10,
  },
  {
    id: "rc_capofamiglia",
    nome: "RC Capofamiglia",
    macro: "Casa e Patrimonio",
    descrizione: "Responsabilità civile della vita privata / famiglia.",
    sinonimi: ["RC famiglia", "Capofamiglia", "RC vita privata", "Famiglia protetta"],
    esclusioni: [],
    ordine: 20,
  },
  {
    id: "animali_domestici",
    nome: "Animali Domestici",
    macro: "Casa e Patrimonio",
    descrizione: "Polizze cane, gatto e animali da compagnia.",
    sinonimi: ["Pet", "Cane", "Gatto", "Animali"],
    esclusioni: [],
    ordine: 30,
  },
  {
    id: "tutela_legale_privata",
    nome: "Tutela Legale Privata",
    macro: "Casa e Patrimonio",
    descrizione: "Tutela legale per la sfera privata (non circolazione).",
    sinonimi: ["Tutela legale", "Protezione legale privata"],
    esclusioni: ["Tutela legale circolazione", "Tutela legale auto"],
    ordine: 40,
  },
  {
    id: "cyber_risk_privato",
    nome: "Cyber Risk Privato",
    macro: "Casa e Patrimonio",
    descrizione: "Rischi informatici per persone fisiche / famiglie.",
    sinonimi: ["Cyber privato", "Cyber famiglia", "Identità digitale"],
    esclusioni: ["Cyber aziendale", "Cyber imprese"],
    ordine: 50,
  },
  {
    id: "catastrofali",
    nome: "Catastrofali",
    macro: "Casa e Patrimonio",
    descrizione: "Terremoto, alluvione e altri eventi catastrofali su beni.",
    sinonimi: ["Cat nat", "Terremoto", "Alluvione", "Eventi catastrofali", "Catastrofe"],
    esclusioni: [],
    ordine: 60,
  },

  // —— Persona e Salute ——
  {
    id: "infortuni",
    nome: "Infortuni",
    macro: "Persona e Salute",
    descrizione: "Infortuni individuali e collettivi (non conducente auto).",
    sinonimi: ["Infortunio", "Infortuni individuali", "Infortuni collettivi", "TI"],
    esclusioni: ["Infortunio conducente", "Infortuni conducente", "IPA conducente"],
    ordine: 10,
  },
  {
    id: "malattia_sanitaria",
    nome: "Malattia / Sanitaria",
    macro: "Persona e Salute",
    descrizione: "Malattia, rimborso spese sanitarie, ricovero.",
    sinonimi: ["Malattia", "Sanitaria", "Health", "Rimborso spese mediche", "Ricovero"],
    esclusioni: [],
    ordine: 20,
  },
  {
    id: "ltc",
    nome: "Non Autosufficienza LTC",
    macro: "Persona e Salute",
    descrizione: "Long term care / non autosufficienza.",
    sinonimi: ["LTC", "Long term care", "Non autosufficienza", "Long-term care"],
    esclusioni: [],
    ordine: 30,
  },
  {
    id: "malattie_gravi",
    nome: "Malattie Gravi",
    macro: "Persona e Salute",
    descrizione: "Dread disease / critical illness.",
    sinonimi: ["Dread disease", "Critical illness", "Malattia grave"],
    esclusioni: [],
    ordine: 40,
  },
  {
    id: "assistenza_persona",
    nome: "Assistenza alla Persona",
    macro: "Persona e Salute",
    descrizione: "Assistenza sanitaria e servizi alla persona (ramo 18 persona).",
    sinonimi: ["Assistenza sanitaria", "Home care", "Assistenza familiare"],
    esclusioni: ["Assistenza stradale"],
    ordine: 50,
  },

  // —— Mobilità e Veicoli ——
  {
    id: "auto_rca",
    nome: "Auto – RC Obbligatoria",
    macro: "Mobilità e Veicoli",
    descrizione: "RCA obbligatoria autoveicoli terrestri.",
    sinonimi: ["Auto", "RCA", "RC Auto", "Responsabilità civile auto", "R.C.A.", "Bonus malus"],
    esclusioni: [],
    ordine: 10,
  },
  {
    id: "auto_accessorie",
    nome: "Auto – Garanzie Accessorie",
    macro: "Mobilità e Veicoli",
    descrizione: "CVT, Kasko, incendio/furto, cristalli, assistenza stradale, tutela legale circolazione, infortuni conducente.",
    sinonimi: [
      "CVT",
      "Kasko",
      "Incendio furto auto",
      "Cristalli",
      "Assistenza stradale",
      "Tutela legale circolazione",
      "Infortunio conducente",
      "Infortuni conducente",
      "Garanzie accessorie auto",
      "Corpi veicoli terrestri",
    ],
    esclusioni: [],
    ordine: 20,
  },
  {
    id: "moto_ciclomotori",
    nome: "Moto e Ciclomotori",
    macro: "Mobilità e Veicoli",
    descrizione: "Moto, scooter e ciclomotori.",
    sinonimi: ["Moto", "Scooter", "Ciclomotore", "Ciclomotori", "Motocicli", "Motoveicolo", "Motoveicoli", "Moto-carrozzette"],
    esclusioni: [],
    ordine: 30,
  },
  {
    id: "altri_veicoli",
    nome: "Altri Veicoli",
    macro: "Mobilità e Veicoli",
    descrizione: "Camper, autocarri, macchine agricole/operatrici, carrelli, veicoli speciali.",
    sinonimi: [
      "Camper",
      "Autocarro",
      "Camion",
      "Macchine agricole",
      "Macchine operatrici",
      "Carrelli",
      "Veicoli speciali",
      "Rimorchio",
    ],
    esclusioni: [],
    ordine: 40,
  },
  {
    id: "nautica",
    nome: "Nautica",
    macro: "Mobilità e Veicoli",
    descrizione: "Natanti, barche e yacht.",
    sinonimi: ["Natanti", "Barca", "Yacht", "Nautica da diporto", "RC natanti"],
    esclusioni: [],
    ordine: 50,
  },
  {
    id: "micromobilita",
    nome: "Micromobilità",
    macro: "Mobilità e Veicoli",
    descrizione: "Monopattini e micromobilità elettrica.",
    sinonimi: ["Monopattino", "Micromobilità elettrica", "Bici elettrica"],
    esclusioni: [],
    ordine: 60,
  },

  // —— Vita, Risparmio e Previdenza ——
  {
    id: "vita_tcm",
    nome: "Vita / Caso Morte TCM",
    macro: "Vita, Risparmio e Previdenza",
    descrizione: "Temporanea caso morte e vita di puro rischio.",
    sinonimi: ["TCM", "Caso morte", "Temporanea caso morte", "Vita", "Set. I", "Set. I e II", "Ramo I"],
    esclusioni: [],
    ordine: 10,
  },
  {
    id: "vita_mista_differito",
    nome: "Vita Intera e Mista / Capitale Differito",
    macro: "Vita, Risparmio e Previdenza",
    descrizione: "Vita intera, mista e capitale differito.",
    sinonimi: ["Vita intera", "Vita mista", "Capitale differito", "Mista", "Set. II", "Ramo III mista"],
    esclusioni: [],
    ordine: 20,
  },
  {
    id: "previdenza",
    nome: "Previdenza Complementare",
    macro: "Vita, Risparmio e Previdenza",
    descrizione: "PIP, fondi pensione e previdenza.",
    sinonimi: ["PIP", "Fondo pensione", "Previdenza", "Ramo VI"],
    esclusioni: [],
    ordine: 30,
  },
  {
    id: "risparmio_investimento",
    nome: "Risparmio e Investimento",
    macro: "Vita, Risparmio e Previdenza",
    descrizione: "Unit linked, index linked e prodotti di investimento.",
    sinonimi: ["Unit linked", "Index linked", "Risparmio", "Investimento", "Ramo III", "Capitalizzazione", "Ramo V"],
    esclusioni: [],
    ordine: 40,
  },

  // —— Viaggi e Tempo Libero ——
  {
    id: "viaggi",
    nome: "Viaggi",
    macro: "Viaggi e Tempo Libero",
    descrizione: "Polizze viaggio e travel.",
    sinonimi: ["Viaggio", "Travel", "Annullamento viaggio"],
    esclusioni: [],
    ordine: 10,
  },
  {
    id: "sport_tempo_libero",
    nome: "Sport e Tempo Libero",
    macro: "Viaggi e Tempo Libero",
    descrizione: "Sport e attività del tempo libero.",
    sinonimi: ["Sport", "Tempo libero", "Attività sportive"],
    esclusioni: [],
    ordine: 20,
  },

  // —— Aziende e Professionisti ——
  {
    id: "rc_professionale",
    nome: "RC Professionale",
    macro: "Aziende e Professionisti",
    descrizione: "Professional indemnity / RC professionale.",
    sinonimi: ["RCP", "Professional indemnity", "RC prof", "Errori e omissioni"],
    esclusioni: [],
    ordine: 10,
  },
  {
    id: "multirischio_aziende",
    nome: "Multirischio e Property Aziende",
    macro: "Aziende e Professionisti",
    descrizione: "Multirischi, property, commercio e artigiani.",
    sinonimi: [
      "Aziende / Commercio / Artigiani",
      "Multirischi",
      "Multirischio",
      "Property",
      "Commercio",
      "Artigiani",
      "Aziende",
      "Incendio aziende",
    ],
    esclusioni: [],
    ordine: 20,
  },
  {
    id: "rc_generale",
    nome: "RC Generale RCT/RCO",
    macro: "Aziende e Professionisti",
    descrizione: "RCT/RCO e responsabilità civile generale.",
    sinonimi: ["RCT", "RCO", "R.C.D./R.C.O.", "RCD/RCO", "RC generale", "RCT/RCO"],
    esclusioni: [],
    ordine: 30,
  },
  {
    id: "d_and_o",
    nome: "D&O",
    macro: "Aziende e Professionisti",
    descrizione: "Directors & Officers / amministratori e sindaci.",
    sinonimi: ["D&O", "D and O", "Amministratori e sindaci", "Directors and Officers"],
    esclusioni: [],
    ordine: 40,
  },
  {
    id: "cyber_aziendale",
    nome: "Cyber Risk Aziendale",
    macro: "Aziende e Professionisti",
    descrizione: "Cyber risk per imprese.",
    sinonimi: ["Cyber aziendale", "Cyber imprese", "Cyber risk business"],
    esclusioni: ["Cyber privato"],
    ordine: 50,
  },
  {
    id: "cauzioni",
    nome: "Cauzioni e Fideiussioni",
    macro: "Aziende e Professionisti",
    descrizione: "Cauzioni e fideiussioni.",
    sinonimi: ["Cauzione", "Fideiussione", "Garanzie fideiussorie", "Bond"],
    esclusioni: [],
    ordine: 60,
  },
  {
    id: "credito",
    nome: "Credito",
    macro: "Aziende e Professionisti",
    descrizione: "Credit insurance e rischi di credito.",
    sinonimi: ["Credito commerciale", "Credit insurance", "Assicurazione crediti"],
    esclusioni: [],
    ordine: 70,
  },
  {
    id: "flotte_auto_aziendali",
    nome: "Flotte Auto Aziendali",
    macro: "Aziende e Professionisti",
    descrizione: "Flotte auto aziendali.",
    sinonimi: ["Flotte", "Flotta auto", "Flotte e Trasporti", "Book auto flotte"],
    esclusioni: [],
    ordine: 80,
  },
  {
    id: "trasporti_merci",
    nome: "Trasporti Merci",
    macro: "Aziende e Professionisti",
    descrizione: "Merci trasportate e cargo.",
    sinonimi: ["Trasporti", "Merci", "Cargo", "Merci trasportate"],
    esclusioni: [],
    ordine: 90,
  },
  {
    id: "welfare_aziendale",
    nome: "Welfare Aziendale",
    macro: "Aziende e Professionisti",
    descrizione: "Employee benefits e welfare.",
    sinonimi: ["Welfare", "Employee benefit", "Benefits aziendali"],
    esclusioni: [],
    ordine: 100,
  },
  {
    id: "rischi_tecnologici",
    nome: "Rischi Tecnologici / Ingegneristici",
    macro: "Aziende e Professionisti",
    descrizione: "C.A.R., E.A.R., guasti macchine, elettronica.",
    sinonimi: ["C.A.R.", "CAR", "E.A.R.", "EAR", "Guasti macchine", "Elettronica", "Engineering", "All risks cantiere"],
    esclusioni: [],
    ordine: 110,
  },
  {
    id: "agricoltura",
    nome: "Agricoltura",
    macro: "Aziende e Professionisti",
    descrizione: "Rischi agricoli e grandine colture.",
    sinonimi: ["Agricolo", "Grandine agricola", "Colture", "Zootecnia"],
    esclusioni: [],
    ordine: 120,
  },

  // —— Fallback ——
  {
    id: "non_classificato",
    nome: "Non classificato / Da verificare",
    macro: "Non classificato",
    descrizione: "Prodotti non attribuiti in modo affidabile; da verificare manualmente.",
    sinonimi: ["Da classificare", "Da verificare", "Non classificato", "Altro", "Varie"],
    esclusioni: [],
    ordine: 999,
    isFallback: true,
  },
] as const satisfies readonly LineaProdotto[];

export type LineaId = (typeof TUTTE_LE_LINEE)[number]["id"];
/** @deprecated Preferire LineaId; resta l'id stabile della linea. */
export type LineaStandard = LineaId;

export type MacroAreaStandard =
  | "Casa e Patrimonio"
  | "Persona e Salute"
  | "Mobilità e Veicoli"
  | "Vita, Risparmio e Previdenza"
  | "Viaggi e Tempo Libero"
  | "Aziende e Professionisti"
  | "Non classificato";

export const MACRO_AREE_STANDARD: readonly MacroAreaStandard[] = [
  "Casa e Patrimonio",
  "Persona e Salute",
  "Mobilità e Veicoli",
  "Vita, Risparmio e Previdenza",
  "Viaggi e Tempo Libero",
  "Aziende e Professionisti",
  "Non classificato",
];

/** Macro da seminare come contenitori fissi (esclude il solo fallback). */
export const MACRO_AREE_SEED: readonly MacroAreaStandard[] = MACRO_AREE_STANDARD.filter(
  (m) => m !== "Non classificato",
);

export const LINEE_PER_MACRO: Readonly<Record<MacroAreaStandard, readonly LineaProdotto[]>> = {
  "Casa e Patrimonio": TUTTE_LE_LINEE.filter((l) => l.macro === "Casa e Patrimonio"),
  "Persona e Salute": TUTTE_LE_LINEE.filter((l) => l.macro === "Persona e Salute"),
  "Mobilità e Veicoli": TUTTE_LE_LINEE.filter((l) => l.macro === "Mobilità e Veicoli"),
  "Vita, Risparmio e Previdenza": TUTTE_LE_LINEE.filter((l) => l.macro === "Vita, Risparmio e Previdenza"),
  "Viaggi e Tempo Libero": TUTTE_LE_LINEE.filter((l) => l.macro === "Viaggi e Tempo Libero"),
  "Aziende e Professionisti": TUTTE_LE_LINEE.filter((l) => l.macro === "Aziende e Professionisti"),
  "Non classificato": TUTTE_LE_LINEE.filter((l) => l.macro === "Non classificato"),
};

/** Retrocompatibilità: mappa vecchio nome linea (salvato in DB) → nuovo id. */
export const LEGACY_LINEA_MAP: Readonly<Record<string, LineaId>> = {
  "Casa / Abitazione": "casa_abitazione",
  "RC Capofamiglia": "rc_capofamiglia",
  "Animali Domestici": "animali_domestici",
  "Tutela Legale Privata": "tutela_legale_privata",
  "Cyber Risk Privato": "cyber_risk_privato",
  Catastrofali: "catastrofali",
  Infortuni: "infortuni",
  "Malattia / Sanitaria": "malattia_sanitaria",
  "Non Autosufficienza LTC": "ltc",
  "Malattie Gravi": "malattie_gravi",
  "Assistenza alla Persona": "assistenza_persona",
  Auto: "auto_rca",
  "Auto – RC Obbligatoria": "auto_rca",
  "Auto – Garanzie Accessorie": "auto_accessorie",
  "Moto e Ciclomotori": "moto_ciclomotori",
  "Altri Veicoli": "altri_veicoli",
  Nautica: "nautica",
  Micromobilità: "micromobilita",
  "Vita / Caso Morte TCM": "vita_tcm",
  "Vita Intera e Mista / Capitale Differito": "vita_mista_differito",
  "Previdenza Complementare": "previdenza",
  "Risparmio e Investimento": "risparmio_investimento",
  Viaggi: "viaggi",
  "Sport e Tempo Libero": "sport_tempo_libero",
  "RC Professionale": "rc_professionale",
  "Aziende / Commercio / Artigiani": "multirischio_aziende",
  "Multirischio e Property Aziende": "multirischio_aziende",
  "RC Generale RCT/RCO": "rc_generale",
  "D&O": "d_and_o",
  "Cyber Risk Aziendale": "cyber_aziendale",
  "Cauzioni e Fideiussioni": "cauzioni",
  Credito: "credito",
  "Flotte e Trasporti": "flotte_auto_aziendali",
  "Flotte Auto Aziendali": "flotte_auto_aziendali",
  "Trasporti Merci": "trasporti_merci",
  "Welfare Aziendale": "welfare_aziendale",
  "Rischi Tecnologici / Ingegneristici": "rischi_tecnologici",
  Agricoltura: "agricoltura",
  "Non classificato / Da verificare": "non_classificato",
  "Non classificato": "non_classificato",
};

const byId = new Map<string, LineaProdotto>(TUTTE_LE_LINEE.map((l) => [l.id, l]));

function foldKey(value: string) {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase("it-IT")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

const byNomeFold = new Map<string, LineaProdotto>();
for (const linea of TUTTE_LE_LINEE) {
  byNomeFold.set(foldKey(linea.nome), linea);
  for (const s of linea.sinonimi) byNomeFold.set(foldKey(s), linea);
}
for (const [legacy, id] of Object.entries(LEGACY_LINEA_MAP)) {
  const linea = byId.get(id);
  if (linea) byNomeFold.set(foldKey(legacy), linea);
}

export function getLineaById(id: string): LineaProdotto | null {
  return byId.get(id) ?? null;
}

export function getLineaByNomeOrId(value: string): LineaProdotto | null {
  const raw = value.trim();
  if (!raw) return null;
  return byId.get(raw) ?? byNomeFold.get(foldKey(raw)) ?? null;
}

/** Normalizza un valore legacy o id verso l'id stabile. */
export function normalizzaLineaId(value: string | null | undefined): LineaId | null {
  if (!value) return null;
  const hit = getLineaByNomeOrId(value);
  return hit ? (hit.id as LineaId) : null;
}

/** Linee di una macro (oggetti), ordinate. */
export function lineeDiMacroArea(macro: string): readonly LineaProdotto[] {
  if (macro in LINEE_PER_MACRO) {
    return [...LINEE_PER_MACRO[macro as MacroAreaStandard]].sort((a, b) => a.ordine - b.ordine);
  }
  return [];
}

/** Solo nomi display (helper UI). */
export function nomiLineeDiMacroArea(macro: string): readonly string[] {
  return lineeDiMacroArea(macro).map((l) => l.nome);
}

export function eMacroAreaStandard(value: string): value is MacroAreaStandard {
  return (MACRO_AREE_STANDARD as readonly string[]).includes(value);
}

export function eLineaDiMacro(macro: string, linea: string): boolean {
  const hit = getLineaByNomeOrId(linea);
  if (!hit) return false;
  return hit.macro === macro;
}

/** Elenco piatto utile a prompt Gemini / validazione. */
export function tassonomiaComeTesto(): string {
  return MACRO_AREE_SEED.map((macro) => {
    const linee = lineeDiMacroArea(macro)
      .map((l) => `${l.nome} [${l.id}]`)
      .join(", ");
    return `${macro}: ${linee}`;
  }).join("\n");
}

/** Id ufficiali per responseSchema enum (Fase 2). */
export const LINEA_IDS_ENUM: readonly LineaId[] = TUTTE_LE_LINEE.map((l) => l.id as LineaId);

/** Descrizione ricca per il prompt di classificazione (Fase 2). */
export function tassonomiaPerPromptClassificazione(): string {
  return TUTTE_LE_LINEE.map((l) => {
    const sin = l.sinonimi.length ? ` sinonimi=[${l.sinonimi.join("; ")}]` : "";
    const esc = l.esclusioni.length ? ` esclusioni=[${l.esclusioni.join("; ")}]` : "";
    return `- id=${l.id} | macro="${l.macro}" | nome="${l.nome}" | ${l.descrizione}${sin}${esc}`;
  }).join("\n");
}

export type ClassificazioneProdotto = {
  macroArea: MacroAreaStandard;
  /** Id stabile della linea. */
  linea: LineaId;
};

/** Classifica un nome prodotto/ramo verso Macro-area + Linea (heuristics locali). */
export function classificaNomeProdotto(nome: string, ramoHint?: string | null): ClassificazioneProdotto | null {
  const blob = foldKey(`${nome} ${ramoHint ?? ""}`);
  if (!blob) return null;

  // Esclusioni: se il blob contiene un'esclusione tipica, evita quella linea.
  const candidate: Array<{ linea: LineaProdotto; score: number }> = [];
  for (const linea of TUTTE_LE_LINEE) {
    if (linea.isFallback) continue;
    if (linea.esclusioni.some((ex) => blob.includes(foldKey(ex)))) continue;

    const L = foldKey(linea.nome);
    if (blob === L || blob.includes(L) || L.includes(blob)) {
      candidate.push({ linea, score: L.length + 100 });
      continue;
    }
    for (const s of linea.sinonimi) {
      const S = foldKey(s);
      if (!S) continue;
      if (blob === S || blob.includes(S) || S.includes(blob)) {
        candidate.push({ linea, score: S.length + 80 });
        break;
      }
    }
    const tokens = L.split(" ").filter((t) => t.length >= 4);
    if (tokens.length && tokens.every((t) => blob.includes(t))) {
      candidate.push({ linea, score: tokens.join(" ").length });
    }
  }
  if (candidate.length) {
    candidate.sort((a, b) => b.score - a.score);
    const best = candidate[0].linea;
    return { macroArea: best.macro as MacroAreaStandard, linea: best.id as LineaId };
  }

  for (const rule of REGOLE_CLASSIFICAZIONE) {
    if (rule.pattern.test(blob)) return { macroArea: rule.macro, linea: rule.linea };
  }
  return null;
}

const REGOLE_CLASSIFICAZIONE: Array<{ pattern: RegExp; macro: MacroAreaStandard; linea: LineaId }> = [
  { pattern: /\b(rca|rc\s*auto|responsabilita\s+civile\s+auto)\b/, macro: "Mobilità e Veicoli", linea: "auto_rca" },
  {
    pattern: /\b(cvt|kasko|cristal|incendio\s+furto\s+auto|assistenza\s+stradal|infortun\w*\s+conducent)/,
    macro: "Mobilità e Veicoli",
    linea: "auto_accessorie",
  },
  { pattern: /\b(moto|ciclomotor|scooter)/, macro: "Mobilità e Veicoli", linea: "moto_ciclomotori" },
  { pattern: /\b(natant|barca|yacht|nautic)/, macro: "Mobilità e Veicoli", linea: "nautica" },
  { pattern: /\b(camion|autocarro|rimorchio|camper|mezzi?\s+agricol|carrell)/, macro: "Mobilità e Veicoli", linea: "altri_veicoli" },
  { pattern: /\b(monopattin|micromobil)/, macro: "Mobilità e Veicoli", linea: "micromobilita" },
  { pattern: /\b(casa|abitaz|fabbricat|incendio\s+furto|global\s+casa|\bincendio\b|\bfurto\b)/, macro: "Casa e Patrimonio", linea: "casa_abitazione" },
  { pattern: /\b(capofamig|rc\s*fam|famiglia\s+protett)/, macro: "Casa e Patrimonio", linea: "rc_capofamiglia" },
  { pattern: /\b(animal|cane|gatto|pet)/, macro: "Casa e Patrimonio", linea: "animali_domestici" },
  { pattern: /\b(tutela\s+legal|protezione\s+legal)/, macro: "Casa e Patrimonio", linea: "tutela_legale_privata" },
  { pattern: /\b(cyber.*priv|priv.*cyber)/, macro: "Casa e Patrimonio", linea: "cyber_risk_privato" },
  { pattern: /\b(cat\s*nat|terremot|alluvion|catastrof)/, macro: "Casa e Patrimonio", linea: "catastrofali" },
  { pattern: /\b(infortun)/, macro: "Persona e Salute", linea: "infortuni" },
  { pattern: /\b(malatt|sanitar|health|ricovero)/, macro: "Persona e Salute", linea: "malattia_sanitaria" },
  { pattern: /\b(ltc|non\s+autosuff|long\s+term)/, macro: "Persona e Salute", linea: "ltc" },
  { pattern: /\b(malattie?\s+gravi|dread\s+disease|critical)/, macro: "Persona e Salute", linea: "malattie_gravi" },
  { pattern: /\b(assistenza\s+(alla\s+)?persona|home\s+care)/, macro: "Persona e Salute", linea: "assistenza_persona" },
  { pattern: /\b(tcm|caso\s+morte|temporanea\s+caso)\b/, macro: "Vita, Risparmio e Previdenza", linea: "vita_tcm" },
  { pattern: /\b(vita\s+intera|vita\s+mista|capitale\s+differito)/, macro: "Vita, Risparmio e Previdenza", linea: "vita_mista_differito" },
  { pattern: /\b(previdenz|pip|fondo\s+pens)/, macro: "Vita, Risparmio e Previdenza", linea: "previdenza" },
  { pattern: /\b(risparm|investiment|unit\s+linked|index\s+linked)/, macro: "Vita, Risparmio e Previdenza", linea: "risparmio_investimento" },
  { pattern: /\b(viagg|travel)/, macro: "Viaggi e Tempo Libero", linea: "viaggi" },
  { pattern: /\b(sport|tempo\s+liber)/, macro: "Viaggi e Tempo Libero", linea: "sport_tempo_libero" },
  { pattern: /\b(rc\s*profession|professional\s+indemn)/, macro: "Aziende e Professionisti", linea: "rc_professionale" },
  { pattern: /\b(rct|rco|rc\s*generale|r\.?\s*c\.?\s*d)/, macro: "Aziende e Professionisti", linea: "rc_generale" },
  { pattern: /\b(d\s*&\s*o|amministratori|sindaci)/, macro: "Aziende e Professionisti", linea: "d_and_o" },
  { pattern: /\b(cyber.*aziend|aziend.*cyber)/, macro: "Aziende e Professionisti", linea: "cyber_aziendale" },
  { pattern: /\b(cauzion|fideiuss|garanzie?\s+fidei)/, macro: "Aziende e Professionisti", linea: "cauzioni" },
  { pattern: /\b(credito|credit\s+insurance)/, macro: "Aziende e Professionisti", linea: "credito" },
  { pattern: /\b(flott)/, macro: "Aziende e Professionisti", linea: "flotte_auto_aziendali" },
  { pattern: /\b(trasport\w*|merci|cargo)\b/, macro: "Aziende e Professionisti", linea: "trasporti_merci" },
  { pattern: /\b(welfare|employee\s+benefit)/, macro: "Aziende e Professionisti", linea: "welfare_aziendale" },
  { pattern: /\b(c\.?\s*a\.?\s*r\.?|e\.?\s*a\.?\s*r\.?|guasti?\s+macchin|elettronic)/, macro: "Aziende e Professionisti", linea: "rischi_tecnologici" },
  { pattern: /\b(agricol|coltur|zootecn)/, macro: "Aziende e Professionisti", linea: "agricoltura" },
  { pattern: /\b(multirisch|property|commercio|artigian|impresa)/, macro: "Aziende e Professionisti", linea: "multirischio_aziende" },
];

/** Retrocompat: vecchia mappa nome→linee come stringhe di nomi. */
export const TASSONOMIA_PRODOTTI: Record<MacroAreaStandard, readonly string[]> = {
  "Casa e Patrimonio": nomiLineeDiMacroArea("Casa e Patrimonio"),
  "Persona e Salute": nomiLineeDiMacroArea("Persona e Salute"),
  "Mobilità e Veicoli": nomiLineeDiMacroArea("Mobilità e Veicoli"),
  "Vita, Risparmio e Previdenza": nomiLineeDiMacroArea("Vita, Risparmio e Previdenza"),
  "Viaggi e Tempo Libero": nomiLineeDiMacroArea("Viaggi e Tempo Libero"),
  "Aziende e Professionisti": nomiLineeDiMacroArea("Aziende e Professionisti"),
  "Non classificato": nomiLineeDiMacroArea("Non classificato"),
};
