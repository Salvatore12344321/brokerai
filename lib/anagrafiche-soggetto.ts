import { loadAnagrafiche } from "@/lib/anagrafiche";
import { testoSede, type CollaboratoreCard, type MandanteCard } from "@/lib/anagrafiche-shared";
import {
  chiaveDocumentiSoggetto,
  type DocumentoRete,
  type ProvvigioneRiga,
  type SchedaSoggetto,
  type SoggettoTipo,
} from "@/lib/anagrafiche-soggetto-shared";
import { normalizeLabel } from "@/lib/policy";
import { companiesMatch } from "@/lib/set-informativi";
import { createServerSupabase } from "@/lib/supabase-server";

export type { DocumentoRete, ProvvigioneRiga, SchedaSoggetto, SoggettoTipo };
export { hrefSoggetto, isSoggettoTipo, SOGGETTO_TIPI } from "@/lib/anagrafiche-soggetto-shared";

export async function loadSchedaSoggetto(tipo: SoggettoTipo, id: string): Promise<SchedaSoggetto | null> {
  const anagrafiche = await loadAnagrafiche();
  const card = trovaSoggetto(anagrafiche, tipo, id);
  if (!card) return null;

  const supabase = await createServerSupabase();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return null;

  const chiaveDocumenti = chiaveDocumentiSoggetto(tipo, card);
  const [documenti, provvigioni] = await Promise.all([
    caricaDocumenti(supabase, tipo, chiaveDocumenti),
    caricaProvvigioni(supabase, tipo, card, chiaveDocumenti),
  ]);

  return {
    tipo,
    id: card.id,
    chiaveDocumenti,
    titolo: card.denominazione,
    sottotitolo: etichettaTipo(tipo, "tipo" in card ? card.tipo : undefined),
    rui: card.rui,
    campi: campiDaSoggetto(tipo, card, anagrafiche.agenzia),
    identita: identitaDaSoggetto(tipo, card, anagrafiche.agenzia),
    documenti,
    provvigioni,
    notice: anagrafiche.notice,
  };
}

function campiDaSoggetto(
  tipo: SoggettoTipo,
  card: MandanteCard | CollaboratoreCard,
  agenzia: Awaited<ReturnType<typeof loadAnagrafiche>>["agenzia"],
) {
  const campi: { etichetta: string; valore: string }[] = [];
  const push = (etichetta: string, valore: string) => {
    if (valore.trim()) campi.push({ etichetta, valore: valore.trim() });
  };

  if (tipo === "collaboratore" && "natura" in card) {
    push("Nome", card.nome ?? "");
    push("Cognome", card.cognome ?? "");
    push("Denominazione", card.denominazione);
    push("Natura", card.natura === "PG" ? "Società (PG)" : card.natura === "PF" ? "Persona fisica (PF)" : card.natura);
    push("RUI", card.rui);
    push("Sezione", card.sezione);
    push("Codice fiscale", card.codiceFiscale);
    push("Partita IVA", card.partitaIva);
    push("Data di nascita", formatDataIt(card.dataNascita));
    push("Email", card.email);
    push("Indirizzo", [card.indirizzo, card.cap, card.comune, card.provincia].filter(Boolean).join(", "));
    return campi;
  }

  if (tipo === "collaborazione" && "ruiIntermediario" in card) {
    const persona = [card.cognome, card.nome].filter(Boolean).join(" ");
    const ruiPersona = card.ruiIntermediario || card.rui;
    push("Nome", card.nome ?? "");
    push("Cognome", card.cognome ?? "");
    if (card.individuale) {
      push("RUI", ruiPersona);
    } else {
      push("RUI intermediario", ruiPersona);
      push("Società", card.denominazione);
      push("RUI società", card.rui);
    }
    push("Indirizzo", testoSede({ indirizzo: card.indirizzo ?? "", cap: card.cap ?? "", comune: card.comune ?? "", provincia: card.provincia ?? "" }));
    if (!persona && !card.individuale) push("Denominazione", card.denominazione);
    return campi;
  }

  push("Denominazione", card.denominazione);
  push("Tipo", "tipo" in card ? card.tipo : "");
  push("RUI", card.rui);
  if (tipo === "mandante" && agenzia) {
    push("Titolare agenzia (PF)", agenzia.titolare);
    push("Società / agenzia (PG)", agenzia.denominazione);
    push("P.IVA agenzia", agenzia.partitaIva);
    push("CF agenzia", agenzia.codiceFiscale);
  }
  return campi;
}

function identitaDaSoggetto(
  tipo: SoggettoTipo,
  card: MandanteCard | CollaboratoreCard,
  agenzia: Awaited<ReturnType<typeof loadAnagrafiche>>["agenzia"],
) {
  if (tipo === "collaborazione" && "ruiIntermediario" in card && (card.nome || card.cognome || card.ruiIntermediario)) {
    return {
      denominazione: card.individuale ? [card.cognome, card.nome].filter(Boolean).join(" ") : card.denominazione,
      titolare: [card.nome, card.cognome].filter(Boolean).join(" "),
      nome: card.nome ?? "",
      cognome: card.cognome ?? "",
      rui: card.ruiIntermediario || card.rui,
      codiceFiscale: "",
      partitaIva: "",
      dataNascita: "",
    };
  }
  if (tipo === "collaboratore" && "natura" in card) {
    return {
      denominazione: card.denominazione,
      titolare: [card.nome, card.cognome].filter(Boolean).join(" "),
      nome: card.nome ?? "",
      cognome: card.cognome ?? "",
      rui: card.rui,
      codiceFiscale: card.codiceFiscale ?? "",
      partitaIva: card.partitaIva ?? "",
      dataNascita: card.dataNascita ?? "",
    };
  }
  return {
    denominazione: card.denominazione,
    titolare: agenzia?.titolare ?? "",
    nome: "",
    cognome: "",
    rui: card.rui,
    codiceFiscale: agenzia?.codiceFiscale ?? "",
    partitaIva: agenzia?.partitaIva ?? "",
    dataNascita: agenzia?.dataNascitaTitolare ?? "",
  };
}

function formatDataIt(value: string) {
  const m = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return value;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

function trovaSoggetto(
  data: Awaited<ReturnType<typeof loadAnagrafiche>>,
  tipo: SoggettoTipo,
  id: string,
): MandanteCard | CollaboratoreCard | null {
  if (tipo === "mandante") return data.mandanti.find((item) => item.id === id) ?? null;
  if (tipo === "collaborazione") return data.collaborazioni.find((item) => item.id === id) ?? null;
  return data.collaboratori.find((item) => item.id === id) ?? null;
}

function etichettaTipo(tipo: SoggettoTipo, ruolo?: MandanteCard["tipo"]) {
  if (tipo === "collaboratore") return "Collaboratore";
  if (tipo === "collaborazione") {
    if (ruolo === "broker") return "Collaborazione · Broker";
    if (ruolo === "agente") return "Collaborazione · Agente";
    return "Collaborazione";
  }
  return "Mandante";
}

async function caricaDocumenti(
  supabase: Awaited<ReturnType<typeof createServerSupabase>>,
  tipo: SoggettoTipo,
  chiave: string,
) {
  const rows = await supabase
    .from("documenti_rete")
    .select("id, tipo, nome_file, caricato_il")
    .eq("soggetto_tipo", tipo)
    .eq("soggetto_chiave", chiave)
    .order("caricato_il", { ascending: false });

  if (rows.error) {
    if (/documenti_rete|schema cache|does not exist/i.test(rows.error.message)) return [];
    console.error("documenti_rete", rows.error.message);
    return [];
  }

  return (rows.data ?? []).map((row) => ({
    id: row.id as string,
    tipo: row.tipo as DocumentoRete["tipo"],
    nomeFile: row.nome_file as string,
    caricatoIl: row.caricato_il as string,
  }));
}

async function caricaProvvigioni(
  supabase: Awaited<ReturnType<typeof createServerSupabase>>,
  tipo: SoggettoTipo,
  card: MandanteCard | CollaboratoreCard,
  chiaveDocumenti: string,
) {
  const ambito =
    tipo === "mandante" ? "mandato_diretto" : tipo === "collaborazione" ? "collaborazione" : "subagente";

  const rich = await supabase
    .from("regole_provvigionali")
    .select(
      "id, compagnia, prodotto, percentuale, percentuale_accessorie, intermediario, sezione_mandato, ordine_riga, etichetta_originale, base_calcolo_mandato, stato_valore, valore_testuale, ricorrente, linea_standard, da_verificare, pagina, citazione, ambito, canale_origine, collaboratore_id, collaboratore_nome",
    )
    .order("ordine_riga", { ascending: true, nullsFirst: false });

  const rows = rich.error
    ? (
        await supabase
          .from("regole_provvigionali")
          .select("id, compagnia, prodotto, percentuale, percentuale_accessorie, intermediario")
          .order("compagnia", { ascending: true })
      ).data?.map((row) => ({
        ...row,
        intermediario: row.intermediario ?? "",
        ambito: undefined as string | undefined,
        canale_origine: null as string | null,
        collaboratore_id: null as string | null,
        collaboratore_nome: null as string | null,
      }))
    : rich.data;

  if (rows?.length) {
    const mapped = (list: typeof rows) =>
      list
        .map(mapRegola)
        .sort((a, b) => (a.ordineRiga ?? 99999) - (b.ordineRiga ?? 99999) || a.prodotto.localeCompare(b.prodotto, "it"));

    if (tipo === "mandante") {
      const diretti = mapped(
        rows.filter((row) => {
          const a = String(row.ambito ?? "mandato_diretto");
          if (a !== "mandato_diretto" && String(row.intermediario ?? "").trim()) return false;
          if (a === "collaborazione" || a === "subagente") return false;
          return (
            !String(row.intermediario ?? "").trim() &&
            companiesMatch(String(row.compagnia ?? ""), card.denominazione)
          );
        }),
      );
      if (diretti.length) return diretti;
    } else if (tipo === "collaborazione") {
      const nome = normalizeLabel(card.denominazione);
      const collab = mapped(
        rows.filter((row) => {
          const a = String(row.ambito ?? "");
          if (a && a !== "collaborazione") return false;
          const intermediario = normalizeLabel(String(row.intermediario ?? ""));
          if (!intermediario) return false;
          return intermediario === nome || intermediario.includes(nome) || nome.includes(intermediario);
        }),
      );
      if (collab.length) return collab;
    } else {
      const sub = mapped(
        rows.filter((row) => {
          const a = String(row.ambito ?? "");
          if (a === "subagente") {
            return (
              String(row.collaboratore_id ?? "") === card.id ||
              normalizeLabel(String(row.collaboratore_nome ?? "")) === normalizeLabel(card.denominazione)
            );
          }
          // Legacy pre-v26: intermediario = nome subagente
          if (!a || a === "mandato_diretto") {
            const intermediario = normalizeLabel(String(row.intermediario ?? ""));
            const nome = normalizeLabel(card.denominazione);
            return Boolean(intermediario) && (intermediario === nome || intermediario.includes(nome));
          }
          return false;
        }),
      );
      if (sub.length) return sub;
    }
  }

  // Fallback legacy: provvigioni_rete / codici_agenzia (soprattutto collaboratore).
  const daSchema = await caricaProvvigioniRete(supabase, tipo, chiaveDocumenti);
  if (daSchema.length > 0) return daSchema;

  if (tipo === "collaboratore") {
    const byRete = await supabase
      .from("codici_agenzia")
      .select("id, compagnia, denominazione, percentuale, percentuale_accessorie, collaboratore_rete_id")
      .eq("collaboratore_rete_id", card.id)
      .not("percentuale", "is", null);
    const byId = byRete.error
      ? await supabase
          .from("codici_agenzia")
          .select("id, compagnia, denominazione, percentuale, percentuale_accessorie, collaboratore_id")
          .eq("collaboratore_id", card.id)
          .not("percentuale", "is", null)
      : byRete;
    const legacy = byId.error
      ? (
          await supabase
            .from("codici_agenzia")
            .select("id, compagnia, denominazione, percentuale, percentuale_accessorie")
            .not("percentuale", "is", null)
        ).data?.filter((row) => {
          const label = normalizeLabel(String(row.denominazione ?? ""));
          const nome = normalizeLabel(card.denominazione);
          return Boolean(label) && (label === nome || label.includes(nome) || nome.includes(label));
        })
      : byId.data;
    return (legacy ?? []).map((row) => ({
      id: String(row.id),
      compagnia: String(row.compagnia ?? "—"),
      prodotto: String(row.denominazione ?? "Codice / prodotto memorizzato"),
      percentuale: formatPct(row.percentuale),
      percentualeAccessorie: formatPct(row.percentuale_accessorie ?? row.percentuale),
      intermediario: card.denominazione,
      ambito: "subagente" as const,
      canaleOrigine: "diretto",
    }));
  }

  void ambito;
  return [];
}

async function caricaProvvigioniRete(
  supabase: Awaited<ReturnType<typeof createServerSupabase>>,
  tipo: SoggettoTipo,
  chiave: string,
) {
  const rows = await supabase
    .from("provvigioni_rete")
    .select("id, compagnia, prodotto, percentuale_nuova, percentuale_rinnovo")
    .eq("soggetto_tipo", tipo)
    .eq("soggetto_chiave", chiave)
    .order("compagnia", { ascending: true });
  if (rows.error) {
    if (/provvigioni_rete|schema cache|does not exist/i.test(rows.error.message)) return [];
    console.error("provvigioni_rete read", rows.error.message);
    return [];
  }
  return (rows.data ?? []).map((row) => ({
    id: String(row.id),
    compagnia: String(row.compagnia),
    prodotto: String(row.prodotto),
    percentuale: formatPct(row.percentuale_nuova),
    percentualeAccessorie: formatPct(row.percentuale_rinnovo),
    intermediario: "",
  }));
}

function mapRegola(row: {
  id: string;
  compagnia: string;
  prodotto: string;
  percentuale: number | string | null;
  percentuale_accessorie: number | string | null;
  intermediario?: string | null;
  sezione_mandato?: string | null;
  ordine_riga?: number | null;
  etichetta_originale?: string | null;
  base_calcolo_mandato?: string | null;
  stato_valore?: string | null;
  valore_testuale?: string | null;
  ricorrente?: boolean | null;
  linea_standard?: string | null;
  da_verificare?: boolean | null;
  pagina?: number | null;
  citazione?: string | null;
  ambito?: string | null;
  canale_origine?: string | null;
  collaboratore_nome?: string | null;
}): ProvvigioneRiga {
  const ambitoRaw = String(row.ambito ?? "").trim();
  const ambito =
    ambitoRaw === "collaborazione" || ambitoRaw === "subagente" || ambitoRaw === "mandato_diretto"
      ? ambitoRaw
      : undefined;
  return {
    id: row.id,
    compagnia: row.compagnia,
    prodotto: String(row.etichetta_originale || row.prodotto || "").trim() || row.prodotto,
    percentuale: formatPct(row.percentuale),
    percentualeAccessorie: formatPct(row.percentuale_accessorie),
    intermediario: row.intermediario ?? "",
    sezioneMandato: String(row.sezione_mandato ?? "").trim() || undefined,
    ordineRiga: row.ordine_riga ?? null,
    baseCalcolo: String(row.base_calcolo_mandato ?? "").trim() || undefined,
    statoValore: String(row.stato_valore ?? "percentuale").trim() || "percentuale",
    valoreTestuale: row.valore_testuale ?? null,
    ricorrente: Boolean(row.ricorrente),
    lineaStandard: row.linea_standard ?? null,
    daVerificare: Boolean(row.da_verificare),
    pagina: row.pagina ?? null,
    citazione: row.citazione ?? null,
    ambito,
    canaleOrigine: row.canale_origine ?? null,
    collaboratoreNome: row.collaboratore_nome ?? null,
  };
}

function formatPct(value: unknown) {
  if (value == null || value === "") return "—";
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return "—";
  return `${n}`.replace(".", ",");
}
