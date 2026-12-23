import type { MacroAreaStandard, LineaStandard } from "@/lib/tassonomia-prodotti";

/**
 * Albero provvigionale unificato (mandati compagnia).
 *
 * Instradamento documenti:
 * - Mandato compagnia / schema agenzia → `mergeAlberoMandato` su `nodi_provvigionali`
 *   (`lib/mandato-albero.ts` + `lib/nodi-provvigionali.ts`, da upload o ri-elaborazione).
 * - Accordo di subagenzia / collaborazione → `provvigioni_rete` (rete); in futuro
 *   le aliquote collaboratore si agganciano agli stessi nodi senza duplicare l'albero.
 */

export const NODI_TIPI = ["compagnia", "area", "ramo", "sottoramo", "prodotto", "variante"] as const;
export type NodoProvvigionaleTipo = (typeof NODI_TIPI)[number];

export function isNodoProvvigionaleTipo(value: string): value is NodoProvvigionaleTipo {
  return (NODI_TIPI as readonly string[]).includes(value);
}

/** Mapping richiesto: acquisizione/incasso ≡ nuova/rinnovo. */
export type PercentualiNodo = {
  percNuova: number | null;
  percRinnovo: number | null;
};

export type BaseCalcoloNodo = "imponibile" | "lordo" | "non_specificato";
export type StatoValoreNodo =
  | "percentuale"
  | "fisso_euro"
  | "formula"
  | "riservato_direzione"
  | "non_disponibile";

export type CondizioneMatchingNodo = {
  criterio?: string;
  operatore?: string;
  valore?: string | number | boolean | null;
  testo?: string;
  [key: string]: unknown;
};

export type NodoProvvigionale = {
  id: string;
  organizzazioneId: string;
  parentId: string | null;
  mandanteId: string | null;
  compagnia: string;
  nome: string;
  tipo: NodoProvvigionaleTipo;
  percNuova: number | null;
  percRinnovo: number | null;
  macroAreaStandard: MacroAreaStandard | "" | null;
  /** Id stabile linea (snake_case) oppure legacy nome fino a migrazione. */
  lineaStandard: LineaStandard | string | null;
  condizioniMatching: string | null;
  documentoId: string | null;
  regolaOrigineId: string | null;
  creatoIl: string;
  etichettaOriginale: string | null;
  baseCalcolo: BaseCalcoloNodo;
  statoValore: StatoValoreNodo;
  valoreTestuale: string | null;
  ricorrente: boolean;
  condizioni: CondizioneMatchingNodo | CondizioneMatchingNodo[] | null;
  citazione: string | null;
  pagina: number | null;
  confidenza: number | null;
  daVerificare: boolean;
  classificatoManualmente: boolean;
  lineaOriginaleAi: string | null;
  sezioneMandato: string | null;
  ordineRiga: number | null;
};

export type NodoProvvigionaleAlbero = NodoProvvigionale & {
  children: NodoProvvigionaleAlbero[];
  /** Percentuali risolte risalendo i padri (NULL solo se nessun antenato le ha). */
  percNuovaEffettiva: number | null;
  percRinnovoEffettiva: number | null;
  percNuovaEreditata: boolean;
  percRinnovoEreditata: boolean;
  /** Badge UI: polizze collegate a questo nodo (non ai discendenti). */
  polizzeCount: number;
  figliCount: number;
};

export const RADICE_VIRTUALE_ID = "__radice_compagnie__";

export type NodoProvvigionaleInput = {
  parentId?: string | null;
  mandanteId?: string | null;
  compagnia: string;
  nome: string;
  tipo: NodoProvvigionaleTipo;
  percNuova?: number | null;
  percRinnovo?: number | null;
  macroAreaStandard?: string | null;
  lineaStandard?: string | null;
  condizioniMatching?: string | null;
  documentoId?: string | null;
  etichettaOriginale?: string | null;
  baseCalcolo?: BaseCalcoloNodo;
  statoValore?: StatoValoreNodo;
  valoreTestuale?: string | null;
  ricorrente?: boolean;
  condizioni?: CondizioneMatchingNodo | CondizioneMatchingNodo[] | null;
  citazione?: string | null;
  pagina?: number | null;
  confidenza?: number | null;
  daVerificare?: boolean;
  classificatoManualmente?: boolean;
  lineaOriginaleAi?: string | null;
  sezioneMandato?: string | null;
  ordineRiga?: number | null;
};

/** Nodo albero mandato (post Fase 1+2): foglie con metadati v24 + contenitori Macro/Linea. */
export type NodoMandatoGemini = {
  nome: string;
  tipo: NodoProvvigionaleTipo;
  macro_area_standard?: string | null;
  linea_standard?: string | null;
  perc_nuova?: number | null;
  perc_rinnovo?: number | null;
  condizioni_matching?: string | null;
  children?: NodoMandatoGemini[];
  etichetta_originale?: string | null;
  base_calcolo?: BaseCalcoloNodo | null;
  stato_valore?: StatoValoreNodo | null;
  valore_testuale?: string | null;
  ricorrente?: boolean | null;
  condizioni?: CondizioneMatchingNodo | CondizioneMatchingNodo[] | null;
  citazione?: string | null;
  pagina?: number | null;
  confidenza?: number | null;
  da_verificare?: boolean | null;
  linea_originale_ai?: string | null;
  sezione_mandato?: string | null;
  ordine_riga?: number | null;
};

/** Voce piatta fedele al PDF (ordine + sezione), senza albero grafico. */
export type VoceMandatoPiatta = {
  ordine_riga: number;
  sezione_mandato: string;
  etichetta_originale: string;
  compagnia: string;
  perc_nuova: number | null;
  perc_rinnovo: number | null;
  ricorrente: boolean;
  base_calcolo: BaseCalcoloNodo;
  stato_valore: StatoValoreNodo;
  valore_testuale: string | null;
  linea_standard: string | null;
  pagina: number | null;
  citazione: string | null;
  confidenza: number | null;
  da_verificare: boolean;
};
