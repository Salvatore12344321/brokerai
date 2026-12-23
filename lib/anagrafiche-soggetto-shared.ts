export const SOGGETTO_TIPI = ["mandante", "collaborazione", "collaboratore"] as const;
export type SoggettoTipo = (typeof SOGGETTO_TIPI)[number];

/** Ambito delle aliquote in regole_provvigionali (v26). */
export const AMBITI_PROVVIGIONI = ["mandato_diretto", "collaborazione", "subagente"] as const;
export type AmbitoProvvigioni = (typeof AMBITI_PROVVIGIONI)[number];

export type DocumentoRete = {
  id: string;
  tipo: "mandato" | "schema_provvigioni" | "altro";
  nomeFile: string;
  caricatoIl: string;
};

export type ProvvigioneRiga = {
  id: string;
  compagnia: string;
  prodotto: string;
  percentuale: string;
  percentualeAccessorie: string;
  intermediario: string;
  sezioneMandato?: string;
  ordineRiga?: number | null;
  baseCalcolo?: string;
  statoValore?: string;
  valoreTestuale?: string | null;
  ricorrente?: boolean;
  lineaStandard?: string | null;
  daVerificare?: boolean;
  pagina?: number | null;
  citazione?: string | null;
  ambito?: AmbitoProvvigioni;
  canaleOrigine?: string | null;
  collaboratoreNome?: string | null;
};

export type CampoScheda = { etichetta: string; valore: string };

export type SchedaSoggetto = {
  tipo: SoggettoTipo;
  id: string;
  /** Chiave usata in documenti_rete / provvigioni_rete (può differire dall'uuid della card). */
  chiaveDocumenti: string;
  titolo: string;
  sottotitolo: string;
  rui: string;
  /** Campi anagrafici locali (da RUI in registrazione o dall'accordo). */
  campi: CampoScheda[];
  documenti: DocumentoRete[];
  provvigioni: ProvvigioneRiga[];
  notice: string | null;
  /** Per confronto accordo: nomi, nascita, P.IVA, CF. */
  identita: {
    denominazione: string;
    titolare: string;
    nome: string;
    cognome: string;
    rui: string;
    codiceFiscale: string;
    partitaIva: string;
    dataNascita: string;
  };
};

/** Chiave storage documenti: per mandanti resta `compagnia|NOME` anche se la route usa l'uuid. */
export function chiaveDocumentiSoggetto(
  tipo: SoggettoTipo,
  card: { id: string; denominazione: string; tipo?: string },
) {
  if (tipo === "mandante") {
    return `compagnia|${card.denominazione.trim().toUpperCase()}`;
  }
  return card.id;
}

export function isSoggettoTipo(value: string): value is SoggettoTipo {
  return (SOGGETTO_TIPI as readonly string[]).includes(value);
}

export function hrefSoggetto(tipo: SoggettoTipo, id: string) {
  // `|` rompe alcuni path Next: in URL usiamo `~`, poi ripristiniamo in pagina.
  return `/anagrafiche/${tipo}/${encodeURIComponent(id.replaceAll("|", "~"))}`;
}

export function idDaParametroSoggetto(raw: string) {
  return decodeURIComponent(raw).replaceAll("~", "|");
}
