import { CANALI_MONTE, paymentLabel, romeToday } from "@/lib/policy";
import { createServerSupabase } from "@/lib/supabase-server";

export type IncassoVoce = {
  data: string;
  decorrenza: string;
  scadenza: string;
  incassata: boolean;
  contraente: string;
  numero: string;
  premio: number;
  cassa: number;
  compagnia: string;
  prodotto: string;
  ramo: string;
  modalita: string;
  collaborazione: string;
  intermediarioMonte: string;
  subagente: string;
  luogo: string;
  provvigioneMonte: number;
  provvigioneValle: number;
  aliquotaMonte: number | null;
  aliquotaValle: number | null;
  periodo: string;
};

type ChiaveFiltro = "compagnia" | "modalita" | "collaborazione" | "subagente" | "luogo" | "intermediarioMonte";

const LUOGHI: Record<string, string> = {
  mandante: "Al mandante",
  agenzia: "In agenzia",
  collaboratore: "Al collaboratore",
};

const SELECT_RICH =
  "numero_polizza, prodotto, ramo, decorrenza, scadenza, prossima_scadenza_rata, data_incasso, stato_incasso, premio_lordo, importo_cassa, compagnia, modalita_pagamento, modalita_prima_rata, canale_monte, fornitore_monte, produttore_esterno, codice_subagenzia, luogo_incasso, aliquota_agenzia, aliquota_collaboratore, provvigione_agenzia, provvigione_collaboratore, clienti(nome, cognome), collaboratore:profili_utenti!polizze_collaboratore_fk(nome, cognome)";

const SELECT_PLAIN =
  "numero_polizza, prodotto, ramo, decorrenza, scadenza, data_incasso, stato_incasso, premio_lordo, compagnia, modalita_pagamento, canale_monte, fornitore_monte, produttore_esterno, luogo_incasso, clienti(nome, cognome)";

export async function loadIncassi(): Promise<{ rows: IncassoVoce[]; dal: string; al: string; error: string | null }> {
  const oggi = romeToday();
  const dal = `${oggi.slice(0, 4)}-01-01`;
  const supabase = await createServerSupabase();
  const rich = await supabase.from("polizze").select(SELECT_RICH);
  const plain = rich.error ? await supabase.from("polizze").select(SELECT_PLAIN) : null;
  const data = rich.error ? plain?.data : rich.data;
  const error = rich.error ? plain?.error : null;
  if (error) return { rows: [], dal, al: oggi, error: error.message };

  return {
    dal,
    al: oggi,
    error: null,
    rows: (data ?? []).map((row) => mapRow(row as Record<string, unknown>)),
  };
}

function mapRow(row: Record<string, unknown>): IncassoVoce {
  const modalita = text(row.modalita_pagamento);
  const primaRata = "modalita_prima_rata" in row ? text(row.modalita_prima_rata) : "";
  const canale = text(row.canale_monte);
  const collaborazione = CANALI_MONTE.find((item) => item.value === canale)?.label || "Non indicata";
  const profilo = "collaboratore" in row ? clienteDi(row.collaboratore) : null;
  const dalProfilo = [text(profilo?.cognome), text(profilo?.nome)].filter(Boolean).join(" ");
  const subagente =
    text(row.produttore_esterno) ||
    dalProfilo ||
    ("codice_subagenzia" in row && text(row.codice_subagenzia) ? `Codice ${text(row.codice_subagenzia)}` : "Senza subagente");
  const cliente = clienteDi(row.clienti);
  const incassata = text(row.stato_incasso) === "incassata";
  const decorrenza = text(row.decorrenza).slice(0, 10);
  const scadenza =
    text(row.scadenza).slice(0, 10) ||
    text(row.prossima_scadenza_rata).slice(0, 10);
  const monteStored = "provvigione_agenzia" in row ? numberOrNull(row.provvigione_agenzia) : null;
  const valleStored = "provvigione_collaboratore" in row ? numberOrNull(row.provvigione_collaboratore) : null;
  const aliquotaMonte = "aliquota_agenzia" in row ? numberOrNull(row.aliquota_agenzia) : null;
  const aliquotaValle = "aliquota_collaboratore" in row ? numberOrNull(row.aliquota_collaboratore) : null;
  const premio = number(row.premio_lordo);
  // Fallback se manca v27: stima su lordo × aliquota (approssimata).
  const provvigioneMonte =
    monteStored != null
      ? monteStored
      : aliquotaMonte != null
        ? Math.round(((premio * aliquotaMonte) / 100) * 100) / 100
        : 0;
  const provvigioneValle =
    valleStored != null
      ? valleStored
      : aliquotaValle != null
        ? Math.round(((premio * aliquotaValle) / 100) * 100) / 100
        : 0;
  const intermediarioMonte =
    text(row.fornitore_monte) ||
    (canale === "mandato_diretto" || !canale ? text(row.compagnia) || "Diretta con la compagnia" : "Non indicato");

  return {
    data: text(row.data_incasso).slice(0, 10),
    decorrenza,
    scadenza,
    periodo: periodoTesto(decorrenza, scadenza),
    incassata,
    contraente: [text(cliente?.cognome), text(cliente?.nome)].filter(Boolean).join(" ") || "Senza contraente",
    numero: text(row.numero_polizza),
    premio,
    cassa:
      incassata && "importo_cassa" in row && row.importo_cassa !== undefined && row.importo_cassa !== null
        ? number(row.importo_cassa)
        : incassata
          ? premio
          : 0,
    compagnia: text(row.compagnia) || "Senza compagnia",
    prodotto: text(row.prodotto) || "—",
    ramo: text(row.ramo) || "—",
    modalita: modalita ? paymentLabel(modalita, primaRata) : "Non indicata",
    collaborazione,
    intermediarioMonte,
    subagente,
    luogo: LUOGHI[text(row.luogo_incasso)] || "Non indicato",
    provvigioneMonte,
    provvigioneValle,
    aliquotaMonte,
    aliquotaValle,
  };
}

export type { ChiaveFiltro };

function periodoTesto(decorrenza: string, scadenza: string) {
  if (decorrenza && scadenza) return `${dataIt(decorrenza)} → ${dataIt(scadenza)}`;
  if (decorrenza) return `Dal ${dataIt(decorrenza)}`;
  if (scadenza) return `Fino al ${dataIt(scadenza)}`;
  return "—";
}

function dataIt(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const [y, m, d] = value.split("-");
  return `${d}/${m}/${y}`;
}

function clienteDi(value: unknown) {
  const row = Array.isArray(value) ? value[0] : value;
  if (!row || typeof row !== "object") return null;
  return row as { nome?: string | null; cognome?: string | null };
}

function text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function number(value: unknown) {
  const amount = Number(value ?? 0);
  return Number.isFinite(amount) ? amount : 0;
}

function numberOrNull(value: unknown) {
  if (value === null || value === undefined || value === "") return null;
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : null;
}
