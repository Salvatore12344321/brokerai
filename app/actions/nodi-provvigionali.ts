"use server";

import { revalidatePath } from "next/cache";
import type { AmbitoProvvigioni, ProvvigioneRiga } from "@/lib/anagrafiche-soggetto-shared";
import {
  alberoDaAliquotePiatte,
  estraiMandatoCompleto,
  leggiMandatoAlbero,
  ricalibraAlberoSuTassonomia,
} from "@/lib/mandato-albero";
import {
  aggiornaNodoProvvigionale,
  assicuraRadiceCompagnia,
  autoRaggruppaAlberoPerAree,
  caricaAlberoCompagnia,
  caricaAlberoProvvigioni,
  collegaProdottiCompagnia,
  creaNodoProvvigionale,
  eliminaAlberoCompagnia,
  eliminaNodoProvvigionale,
  eliminaRegoleAmbito,
  mergeAlberoMandato,
  salvaVociRegoleAmbito,
  spostaNodoProvvigionale,
} from "@/lib/nodi-provvigionali";
import type {
  NodoMandatoGemini,
  NodoProvvigionaleAlbero,
  NodoProvvigionaleTipo,
} from "@/lib/nodi-provvigionali-shared";
import { vetrinaPubblica } from "@/lib/vetrina";
import { createServerSupabase } from "@/lib/supabase-server";

export type NodiActionResult =
  | { ok: true; message: string; creati?: number; aggiornati?: number }
  | { ok: false; error: string };

export type AlberoLoadResult =
  | { ok: true; radici: NodoProvvigionaleAlbero[] }
  | { ok: false; error: string };

export type AlberoCompagniaResult =
  | { ok: true; radice: NodoProvvigionaleAlbero }
  | { ok: false; error: string };

async function currentOrg() {
  const supabase = await createServerSupabase();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) return { ok: false as const, error: "Accedi all'agenzia." };
  const profilo = await supabase.from("profili_utenti").select("organizzazione_id").eq("id", userId).maybeSingle();
  const organizzazioneId = profilo.data?.organizzazione_id;
  if (!organizzazioneId) return { ok: false as const, error: "Organizzazione non trovata." };
  return { ok: true as const, supabase, organizzazioneId };
}

/**
 * Ri-elabora un PDF mandato/schema già archiviato e fa merge sull'albero
 * senza cancellare nodi personalizzati.
 */
export async function rielaboraMandatoDocumento(documentoId: string): Promise<NodiActionResult> {
  if (vetrinaPubblica) return { ok: false, error: "In questa vetrina non si inseriscono documenti." };
  const agency = await currentOrg();
  if (!agency.ok) return agency;

  const doc = await agency.supabase
    .from("documenti_rete")
    .select("id, storage_path, tipo, soggetto_tipo, soggetto_chiave, nome_file")
    .eq("id", documentoId)
    .maybeSingle();
  if (doc.error || !doc.data?.storage_path) {
    return { ok: false, error: "Documento non trovato." };
  }
  const soggettoTipo = String(doc.data.soggetto_tipo ?? "");
  if (
    soggettoTipo !== "mandante" &&
    soggettoTipo !== "collaborazione" &&
    soggettoTipo !== "collaboratore" &&
    doc.data.tipo !== "mandato" &&
    doc.data.tipo !== "schema_provvigioni"
  ) {
    return { ok: false, error: "Questo documento non contiene uno schema provvigionale." };
  }

  const downloaded = await agency.supabase.storage.from("documenti").download(doc.data.storage_path);
  if (downloaded.error || !downloaded.data) {
    return { ok: false, error: "Non riesco a scaricare il PDF dallo storage." };
  }

  const buffer = Buffer.from(await downloaded.data.arrayBuffer());
  const correzioniRows = await agency.supabase
    .from("nodi_provvigionali")
    .select("nome, etichetta_originale, linea_standard")
    .eq("organizzazione_id", agency.organizzazioneId)
    .eq("classificato_manualmente", true)
    .not("linea_standard", "is", null)
    .limit(80);
  const correzioniManual = (correzioniRows.data ?? [])
    .map((row) => ({
      etichetta: String(row.etichetta_originale || row.nome || "").trim(),
      linea_id: String(row.linea_standard ?? "").trim(),
    }))
    .filter((row) => row.etichetta && row.linea_id);

  // Collaborazione / subagente: solo regole, nessuna nuova compagnia.
  if (soggettoTipo === "collaborazione" || soggettoTipo === "collaboratore") {
    const ambito: AmbitoProvvigioni = soggettoTipo === "collaborazione" ? "collaborazione" : "subagente";
    const chiave = String(doc.data.soggetto_chiave ?? "").trim();
    let soggettoNome = "";
    if (chiave.includes("|")) {
      soggettoNome = chiave.split("|").slice(1).join("|").trim();
    } else if (soggettoTipo === "collaborazione") {
      const m = await agency.supabase
        .from("mandanti")
        .select("denominazione")
        .eq("id", chiave)
        .maybeSingle();
      soggettoNome = String(m.data?.denominazione ?? "").trim();
    } else {
      const c = await agency.supabase
        .from("collaboratori_rete")
        .select("denominazione")
        .eq("id", chiave)
        .maybeSingle();
      soggettoNome = String(c.data?.denominazione ?? "").trim();
    }
    if (!soggettoNome && ambito === "collaborazione") {
      const prev = await agency.supabase
        .from("regole_provvigionali")
        .select("intermediario")
        .eq("organizzazione_id", agency.organizzazioneId)
        .eq("documento_id", doc.data.id)
        .neq("intermediario", "")
        .limit(1)
        .maybeSingle();
      soggettoNome = String(prev.data?.intermediario ?? "").trim();
    }
    if (ambito === "collaborazione" && !soggettoNome) {
      return {
        ok: false,
        error: "Impossibile risalire al nome del partner per questo documento. Ricaricalo dalla scheda.",
      };
    }
    if (ambito === "collaborazione") {
      await agency.supabase
        .from("regole_provvigionali")
        .delete()
        .eq("organizzazione_id", agency.organizzazioneId)
        .eq("ambito", "collaborazione")
        .eq("documento_id", doc.data.id)
        .eq("intermediario", "");
    }
    const estrazione = await estraiMandatoCompleto(new Uint8Array(buffer), {
      modalita: "multi_compagnia",
      correzioniManual,
    });
    let creati = 0;
    const nomi: string[] = [];
    for (const albero of estrazione.alberi) {
      const compagnia = String(albero.compagnia || "").trim();
      if (!compagnia || !albero.voci?.length) continue;
      const saved = await salvaVociRegoleAmbito(agency.supabase, {
        organizzazioneId: agency.organizzazioneId,
        compagnia,
        voci: albero.voci,
        documentoId: doc.data.id,
        contesto: {
          ambito,
          intermediario: ambito === "collaborazione" ? soggettoNome : "",
          collaboratoreId: ambito === "subagente" ? String(doc.data.soggetto_chiave) : null,
          collaboratoreNome: ambito === "subagente" ? soggettoNome : null,
          canaleOrigine: ambito === "subagente" ? "diretto" : null,
        },
      });
      if (!saved.ok) return { ok: false, error: saved.error };
      creati += saved.creati;
      nomi.push(compagnia);
    }
    if (!creati) {
      return {
        ok: false,
        error:
          estrazione.errore ||
          `Rielaborazione fallita su «${doc.data.nome_file}»: nessuna voce. I dati precedenti NON sono stati sovrascritti.`,
      };
    }
    revalidatePath("/anagrafiche");
    revalidatePath("/provvigioni");
    return {
      ok: true,
      creati,
      message: `Tabella ${ambito} aggiornata da «${doc.data.nome_file}»: ${creati} voci su ${nomi.join(", ")}.`,
    };
  }

  let compagniaFocus: string | null = null;
  if (doc.data.soggetto_tipo === "mandante" && doc.data.soggetto_chiave) {
    const chiave = String(doc.data.soggetto_chiave);
    if (chiave.includes("|")) {
      compagniaFocus = chiave.split("|").slice(1).join("|").trim() || null;
    } else {
      const mandante = await agency.supabase
        .from("mandanti")
        .select("denominazione")
        .eq("id", chiave)
        .maybeSingle();
      compagniaFocus = String(mandante.data?.denominazione ?? "").trim() || null;
    }
  }

  const lettura = await leggiMandatoAlbero(new Uint8Array(buffer), {
    modalita: "singola_compagnia",
    compagniaFocus: null,
    correzioniManual,
  });
  const nEstratte = lettura.voci?.length || 0;
  const nFoglie = conteggioFoglie(lettura.children);
  if (!nEstratte && !nFoglie) {
    return {
      ok: false,
      error:
        lettura.errore ||
        `Rielaborazione fallita su «${doc.data.nome_file}»: Gemini non ha estratto voci. I dati precedenti NON sono stati sovrascritti. Riprova tra un minuto.`,
    };
  }
  const destinazione = compagniaFocus || lettura.compagnia;
  const mandanteId = await resolveMandanteId(
    agency.supabase,
    agency.organizzazioneId,
    destinazione,
    doc.data.soggetto_chiave,
  );

  const merged = await mergeAlberoMandato(agency.supabase, {
    organizzazioneId: agency.organizzazioneId,
    lettura: { ...lettura, compagnia: destinazione },
    documentoId: doc.data.id,
    mandanteId,
  });
  if (!merged.ok) {
    return {
      ok: false,
      error: `Rielaborazione fallita: ${merged.error}. I dati precedenti potrebbero non essere aggiornati.`,
    };
  }
  if (merged.creati <= 0 && nEstratte <= 0) {
    return {
      ok: false,
      error: `Rielaborazione senza voci salvate per «${doc.data.nome_file}». Controlla il PDF o riprova.`,
    };
  }

  revalidatePath("/anagrafiche");
  revalidatePath("/provvigioni");
  const nVoci = nEstratte || merged.creati;
  return {
    ok: true,
    creati: merged.creati,
    aggiornati: merged.aggiornati,
    message: `Tabella mandato diretto aggiornata per ${merged.compagnia} da «${doc.data.nome_file}» (${merged.fonte}): ${nVoci} voci.`,
  };
}

function conteggioFoglie(nodes: NodoMandatoGemini[] | undefined | null): number {
  let n = 0;
  for (const node of nodes ?? []) {
    const kids = node.children ?? [];
    if (!kids.length) n += 1;
    else n += conteggioFoglie(kids);
  }
  return n;
}

/**
 * Normalizza in albero tutte le regole piatte di mandato diretto già in DB
 * e, se presenti, i PDF mandato/schema sulle schede mandante.
 */
export async function rielaboraMandatiEsistenti(): Promise<NodiActionResult> {
  const agency = await currentOrg();
  if (!agency.ok) return agency;

  let creati = 0;
  let aggiornati = 0;
  const note: string[] = [];

  let regoleUsate = 0;
  let pdfElaborati = 0;

  // 1) Regole piatte → albero minimo
  const regole = await agency.supabase
    .from("regole_provvigionali")
    .select("compagnia, prodotto, ramo_prodotto, percentuale, percentuale_accessorie, intermediario");
  if (!regole.error && regole.data?.length) {
    const byCompagnia = new Map<string, Array<{ prodotto: string; percentualeNuova: number; percentualeRinnovo: number; ramo?: string }>>();
    for (const row of regole.data) {
      if (String(row.intermediario ?? "").trim()) continue; // solo mandato diretto
      const compagnia = String(row.compagnia ?? "").trim();
      const prodotto = String(row.prodotto ?? "").trim();
      if (!compagnia || !prodotto) continue;
      const n = Number(row.percentuale);
      const r = Number(row.percentuale_accessorie);
      if (!Number.isFinite(n) && !Number.isFinite(r)) continue;
      const list = byCompagnia.get(compagnia) ?? [];
      list.push({
        prodotto,
        percentualeNuova: Number.isFinite(n) ? n : r,
        percentualeRinnovo: Number.isFinite(r) ? r : n,
        ramo: String(row.ramo_prodotto ?? "").trim() || undefined,
      });
      byCompagnia.set(compagnia, list);
      regoleUsate += 1;
    }
    for (const [compagnia, aliquote] of byCompagnia) {
      const grezzo = alberoDaAliquotePiatte(compagnia, aliquote);
      const lettura = {
        ...grezzo,
        children: await ricalibraAlberoSuTassonomia(grezzo.children),
      };
      const mandanteId = await resolveMandanteId(agency.supabase, agency.organizzazioneId, compagnia, null);
      const merged = await mergeAlberoMandato(agency.supabase, {
        organizzazioneId: agency.organizzazioneId,
        lettura,
        mandanteId,
      });
      if (merged.ok) {
        creati += merged.creati;
        aggiornati += merged.aggiornati;
      } else {
        note.push(merged.error);
      }
    }
  }

  // 2) PDF mandato/schema già caricati sulle schede mandante
  const docs = await agency.supabase
    .from("documenti_rete")
    .select("id")
    .eq("soggetto_tipo", "mandante")
    .in("tipo", ["mandato", "schema_provvigioni"]);
  if (!docs.error) {
    for (const row of docs.data ?? []) {
      const one = await rielaboraMandatoDocumento(row.id as string);
      if (one.ok) {
        creati += one.creati ?? 0;
        aggiornati += one.aggiornati ?? 0;
        pdfElaborati += 1;
      } else {
        note.push(one.error);
      }
    }
  }

  // Dopo il merge da regole/PDF, raggruppa foglie piatte sotto Macro-area → Linea.
  const raggruppa = await autoRaggruppaAlberoPerAree(agency.supabase, agency.organizzazioneId);
  let raggruppaNote = "";
  if (raggruppa.ok) {
    creati += raggruppa.creati;
    aggiornati += raggruppa.spostati;
    raggruppaNote = ` ${raggruppa.message}`;
  } else {
    note.push(raggruppa.error);
  }

  const prodotti = await agency.supabase
    .from("nodi_provvigionali")
    .select("id, tipo, perc_nuova, perc_rinnovo", { count: "exact" })
    .eq("organizzazione_id", agency.organizzazioneId)
    .in("tipo", ["prodotto", "variante", "sottoramo"]);
  const nProdotti = prodotti.count ?? prodotti.data?.length ?? 0;
  const nConPerc = (prodotti.data ?? []).filter((p) => p.perc_nuova != null || p.perc_rinnovo != null).length;

  revalidatePath("/anagrafiche");
  revalidatePath("/provvigioni");
  const extra = note.length ? ` Avvisi: ${note.slice(0, 3).join(" · ")}` : "";
  const fonte =
    ` Fonti: ${regoleUsate} regole mandato, ${pdfElaborati} PDF. Prodotti in albero: ${nProdotti} (${nConPerc} con %).`;
  return {
    ok: true,
    creati,
    aggiornati,
    message: `Normalizzazione completata: +${creati} nodi, ${aggiornati} aggiornati.${raggruppaNote}${fonte}${extra}`,
  };
}

export async function caricaAlberoProvvigioniAction(): Promise<AlberoLoadResult> {
  const agency = await currentOrg();
  if (!agency.ok) return agency;
  return caricaAlberoProvvigioni(agency.supabase, agency.organizzazioneId);
}

export async function caricaAlberoCompagniaAction(
  compagniaId: string,
  opts?: { assicuraTassonomia?: boolean },
): Promise<AlberoCompagniaResult> {
  const agency = await currentOrg();
  if (!agency.ok) return agency;
  try {
    return await caricaAlberoCompagnia(agency.supabase, agency.organizzazioneId, compagniaId, {
      assicuraTassonomia: opts?.assicuraTassonomia !== false,
    });
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Caricamento albero non riuscito.",
    };
  }
}

export type StatsNodoPeriodo = { polizze: number; premi: number };

/** Statistiche polizze/premi per nodo (dirette) nel periodo; il client aggrega sui discendenti. */
export async function statsPolizzePeriodoAction(input: {
  compagnia: string;
  from: string;
  to: string;
}): Promise<{ ok: true; byNodo: Record<string, StatsNodoPeriodo> } | { ok: false; error: string }> {
  const agency = await currentOrg();
  if (!agency.ok) return agency;
  const from = input.from.trim();
  const to = input.to.trim();
  if (!from || !to) return { ok: false, error: "Indica il periodo." };

  const rows = await agency.supabase
    .from("polizze")
    .select("nodo_provvigionale_id, premio_lordo, premio_netto, data_incasso, decorrenza, compagnia")
    .ilike("compagnia", input.compagnia.trim())
    .not("nodo_provvigionale_id", "is", null);

  if (rows.error) {
    // Finché le polizze non sono collegate ai nodi, mostriamo zeri senza bloccare la mappa.
    if (/nodo_provvigionale_id|schema cache|does not exist/i.test(rows.error.message)) {
      return { ok: true, byNodo: {} };
    }
    return { ok: false, error: rows.error.message };
  }

  return { ok: true, byNodo: aggregaStatsPeriodo(rows.data ?? [], from, to) };
}

function aggregaStatsPeriodo(
  rows: Array<{
    nodo_provvigionale_id?: string | null;
    premio_lordo?: number | null;
    premio_netto?: number | null;
    data_incasso?: string | null;
    decorrenza?: string | null;
  }>,
  from: string,
  to: string,
) {
  const byNodo: Record<string, StatsNodoPeriodo> = {};
  for (const row of rows) {
    const id = row.nodo_provvigionale_id ? String(row.nodo_provvigionale_id) : "";
    if (!id) continue;
    const giorno = (row.data_incasso || row.decorrenza || "").slice(0, 10);
    if (!giorno || giorno < from || giorno > to) continue;
    const premio = Number(row.premio_lordo ?? row.premio_netto ?? 0);
    const cur = byNodo[id] ?? { polizze: 0, premi: 0 };
    cur.polizze += 1;
    cur.premi += Number.isFinite(premio) ? premio : 0;
    byNodo[id] = cur;
  }
  return byNodo;
}

/** Assicura radice + tassonomia e restituisce l'id per aprire /provvigioni/[id] dalla scheda. */
export async function apriAlberoDaSchedaCompagnia(input: {
  denominazione: string;
  mandanteId?: string | null;
}): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const agency = await currentOrg();
  if (!agency.ok) return agency;
  const created = await assicuraRadiceCompagnia(agency.supabase, agency.organizzazioneId, {
    nome: input.denominazione,
    mandanteId: input.mandanteId,
  });
  if (!created.ok) return created;
  revalidatePath("/provvigioni");
  return { ok: true, id: created.id };
}

/** Tabella piatta del mandato per una compagnia (ordine PDF). */
export async function caricaTabellaMandatoCompagniaAction(
  compagniaId: string,
): Promise<
  | {
      ok: true;
      compagnia: string;
      /** Nome file PDF da cui provengono le righe (se tracciato). */
      fonteDocumento: string | null;
      righe: Array<{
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
      }>;
    }
  | { ok: false; error: string }
> {
  const agency = await currentOrg();
  if (!agency.ok) return agency;
  const { supabase, organizzazioneId } = agency;

  const root = await supabase
    .from("nodi_provvigionali")
    .select("id, compagnia, nome, tipo")
    .eq("id", compagniaId)
    .eq("organizzazione_id", organizzazioneId)
    .maybeSingle();
  if (root.error || !root.data || root.data.tipo !== "compagnia") {
    return { ok: false, error: "Compagnia non trovata." };
  }
  const compagnia = String(root.data.compagnia || root.data.nome || "").trim();

  const regole = await supabase
    .from("regole_provvigionali")
    .select(
      "id, compagnia, prodotto, percentuale, percentuale_accessorie, sezione_mandato, ordine_riga, etichetta_originale, base_calcolo_mandato, stato_valore, valore_testuale, ricorrente, linea_standard, da_verificare, pagina, citazione, intermediario, documento_id, ambito, canale_origine",
    )
    .eq("organizzazione_id", organizzazioneId)
    .order("ordine_riga", { ascending: true, nullsFirst: false });

  const formatPct = (value: unknown) => {
    if (value == null || value === "") return "—";
    const n = typeof value === "number" ? value : Number(value);
    if (!Number.isFinite(n)) return "—";
    return `${n}`.replace(".", ",");
  };

  const fold = (v: string) =>
    v
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLocaleLowerCase("it-IT");
  const target = fold(compagnia);

  async function nomeDocumentoDaIds(ids: Array<string | null | undefined>): Promise<string | null> {
    const counts = new Map<string, number>();
    for (const id of ids) {
      if (!id) continue;
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    let best: string | null = null;
    let bestN = 0;
    for (const [id, n] of counts) {
      if (n > bestN) {
        best = id;
        bestN = n;
      }
    }
    if (!best) return null;
    const doc = await supabase
      .from("documenti_rete")
      .select("nome_file")
      .eq("id", best)
      .maybeSingle();
    return String(doc.data?.nome_file ?? "").trim() || null;
  }

  if (!regole.error && regole.data) {
    const filtered = regole.data.filter((row) => {
      const ambito = String((row as { ambito?: string }).ambito ?? "mandato_diretto");
      if (ambito !== "mandato_diretto") return false;
      if (String(row.intermediario ?? "").trim()) return false;
      const c = fold(String(row.compagnia ?? ""));
      return c === target || c.includes(target) || target.includes(c);
    });
    const fonteDocumento = await nomeDocumentoDaIds(filtered.map((r) => r.documento_id as string | null));
    const righe = filtered
      .map((row) => ({
        id: String(row.id),
        compagnia: String(row.compagnia ?? compagnia),
        prodotto: String(row.etichetta_originale || row.prodotto || "").trim(),
        percentuale: formatPct(row.percentuale),
        percentualeAccessorie: formatPct(row.percentuale_accessorie),
        intermediario: "",
        sezioneMandato: String(row.sezione_mandato ?? "").trim() || undefined,
        ordineRiga: row.ordine_riga ?? null,
        baseCalcolo: String(row.base_calcolo_mandato ?? "").trim() || undefined,
        statoValore: String(row.stato_valore ?? "percentuale"),
        valoreTestuale: row.valore_testuale ?? null,
        ricorrente: Boolean(row.ricorrente),
        lineaStandard: row.linea_standard ?? null,
        daVerificare: Boolean(row.da_verificare),
        pagina: row.pagina ?? null,
        citazione: row.citazione ?? null,
        ambito: "mandato_diretto" as const,
      }))
      .sort((a, b) => (a.ordineRiga ?? 99999) - (b.ordineRiga ?? 99999));
    return { ok: true, compagnia, fonteDocumento, righe };
  }

  // Fallback: nodi foglia sotto la radice
  const nodi = await supabase
    .from("nodi_provvigionali")
    .select(
      "id, compagnia, nome, etichetta_originale, perc_nuova, perc_rinnovo, sezione_mandato, ordine_riga, base_calcolo, stato_valore, valore_testuale, ricorrente, linea_standard, da_verificare, pagina, citazione, tipo, parent_id, documento_id",
    )
    .eq("organizzazione_id", organizzazioneId)
    .eq("parent_id", compagniaId)
    .order("ordine_riga", { ascending: true, nullsFirst: false });
  if (nodi.error) return { ok: false, error: nodi.error.message };

  const foglie = (nodi.data ?? []).filter((row) => row.tipo === "prodotto" || row.tipo === "variante");
  const fonteDocumento = await nomeDocumentoDaIds(foglie.map((r) => r.documento_id as string | null));

  return {
    ok: true,
    compagnia,
    fonteDocumento,
    righe: foglie.map((row) => ({
      id: String(row.id),
      compagnia,
      prodotto: String(row.etichetta_originale || row.nome || "").trim(),
      percentuale: formatPct(row.perc_nuova),
      percentualeAccessorie: formatPct(row.perc_rinnovo),
      intermediario: "",
      sezioneMandato: String(row.sezione_mandato ?? "").trim() || undefined,
      ordineRiga: row.ordine_riga ?? null,
      baseCalcolo: String(row.base_calcolo ?? "").trim() || undefined,
      statoValore: String(row.stato_valore ?? "percentuale"),
      valoreTestuale: row.valore_testuale ?? null,
      ricorrente: Boolean(row.ricorrente),
      lineaStandard: row.linea_standard ?? null,
      daVerificare: Boolean(row.da_verificare),
      pagina: row.pagina ?? null,
      citazione: row.citazione ?? null,
    })),
  };
}

export async function eliminaAlberiCompagnieAction(patterns: string[]): Promise<NodiActionResult> {
  const agency = await currentOrg();
  if (!agency.ok) return agency;
  let eliminati = 0;
  const note: string[] = [];
  for (const pattern of patterns) {
    const one = await eliminaAlberoCompagnia(agency.supabase, agency.organizzazioneId, pattern);
    if (!one.ok) note.push(one.error);
    else {
      eliminati += one.eliminati;
      if (one.eliminati) note.push(one.message);
    }
  }
  revalidatePath("/provvigioni");
  revalidatePath("/anagrafiche");
  return {
    ok: true,
    aggiornati: eliminati,
    message: note.length ? note.join(" ") : "Niente da eliminare.",
  };
}

export async function creaSottoramoAction(input: {
  parentId: string;
  nome: string;
  tipo: NodoProvvigionaleTipo;
  percNuova?: number | null;
  percRinnovo?: number | null;
  macroAreaStandard?: string | null;
  lineaStandard?: string | null;
  condizioniMatching?: string | null;
}): Promise<NodiActionResult> {
  const agency = await currentOrg();
  if (!agency.ok) return agency;
  const created = await creaNodoProvvigionale(agency.supabase, agency.organizzazioneId, {
    parentId: input.parentId,
    compagnia: "",
    nome: input.nome,
    tipo: input.tipo,
    percNuova: input.percNuova,
    percRinnovo: input.percRinnovo,
    macroAreaStandard: input.macroAreaStandard,
    lineaStandard: input.lineaStandard,
    condizioniMatching: input.condizioniMatching,
  });
  if (!created.ok) return created;
  revalidatePath("/provvigioni");
  return { ok: true, message: "Sottoramo creato." };
}

export async function aggiornaNodoAction(input: {
  id: string;
  nome?: string;
  tipo?: NodoProvvigionaleTipo;
  percNuova?: number | null;
  percRinnovo?: number | null;
  macroAreaStandard?: string | null;
  lineaStandard?: string | null;
  condizioniMatching?: string | null;
}): Promise<NodiActionResult> {
  const agency = await currentOrg();
  if (!agency.ok) return agency;
  const { id, ...patch } = input;
  const updated = await aggiornaNodoProvvigionale(agency.supabase, agency.organizzazioneId, id, patch);
  if (!updated.ok) return updated;
  revalidatePath("/provvigioni");
  return { ok: true, message: "Nodo aggiornato." };
}

/**
 * Cambia la categoria (linea_standard) di una riga tabella mandato (regola piatta)
 * e allinea il nodo prodotto omonimo se presente.
 */
export async function aggiornaCategoriaRegolaAction(input: {
  regolaId: string;
  lineaStandard: string;
}): Promise<NodiActionResult> {
  const agency = await currentOrg();
  if (!agency.ok) return agency;
  const { supabase, organizzazioneId } = agency;
  const linea = String(input.lineaStandard ?? "").trim();
  if (!linea) return { ok: false, error: "Seleziona una categoria." };

  const regola = await supabase
    .from("regole_provvigionali")
    .select("id, compagnia, prodotto, etichetta_originale")
    .eq("id", input.regolaId)
    .eq("organizzazione_id", organizzazioneId)
    .maybeSingle();
  if (regola.error || !regola.data) {
    return { ok: false, error: regola.error?.message || "Voce non trovata." };
  }

  const upRegola = await supabase
    .from("regole_provvigionali")
    .update({
      linea_standard: linea,
      da_verificare: false,
    })
    .eq("id", input.regolaId)
    .eq("organizzazione_id", organizzazioneId);
  if (upRegola.error) {
    return { ok: false, error: upRegola.error.message };
  }

  const etichetta = String(regola.data.etichetta_originale || regola.data.prodotto || "").trim();
  const compagnia = String(regola.data.compagnia ?? "").trim();
  if (etichetta && compagnia) {
    const patchNodo = {
      linea_standard: linea,
      classificato_manualmente: true,
      da_verificare: false,
    };
    await supabase
      .from("nodi_provvigionali")
      .update(patchNodo)
      .eq("organizzazione_id", organizzazioneId)
      .eq("compagnia", compagnia)
      .eq("tipo", "prodotto")
      .eq("etichetta_originale", etichetta);
    await supabase
      .from("nodi_provvigionali")
      .update(patchNodo)
      .eq("organizzazione_id", organizzazioneId)
      .eq("compagnia", compagnia)
      .eq("tipo", "prodotto")
      .eq("nome", etichetta);
  }

  revalidatePath("/provvigioni");
  revalidatePath("/anagrafiche");
  return { ok: true, message: "Categoria aggiornata." };
}

export async function eliminaNodoAction(id: string): Promise<NodiActionResult> {
  const agency = await currentOrg();
  if (!agency.ok) return agency;
  const deleted = await eliminaNodoProvvigionale(agency.supabase, agency.organizzazioneId, id);
  if (!deleted.ok) return deleted;
  revalidatePath("/provvigioni");
  return { ok: true, message: "Nodo eliminato." };
}

export async function spostaNodoAction(
  id: string,
  nuovoParentId: string,
): Promise<NodiActionResult & { destinazioneId?: string }> {
  const agency = await currentOrg();
  if (!agency.ok) return agency;
  const moved = await spostaNodoProvvigionale(agency.supabase, agency.organizzazioneId, id, nuovoParentId);
  if (!moved.ok) return moved;
  revalidatePath("/provvigioni");
  return { ok: true, message: "Nodo spostato.", destinazioneId: moved.destinazioneId };
}

export async function autoRaggruppaAlberoAction(): Promise<NodiActionResult> {
  const agency = await currentOrg();
  if (!agency.ok) return agency;
  const result = await autoRaggruppaAlberoPerAree(agency.supabase, agency.organizzazioneId);
  if (!result.ok) return result;
  revalidatePath("/provvigioni");
  return {
    ok: true,
    creati: result.creati,
    aggiornati: result.spostati + result.deduplicati,
    message: result.message,
  };
}

/** Importa prodotti e % dalle regole/mandato e li aggancia sotto le linee della compagnia. */
export async function collegaProdottiCompagniaAction(compagniaId: string): Promise<NodiActionResult> {
  const agency = await currentOrg();
  if (!agency.ok) return agency;
  const result = await collegaProdottiCompagnia(agency.supabase, agency.organizzazioneId, compagniaId);
  if (!result.ok) return result;
  revalidatePath("/provvigioni");
  return {
    ok: true,
    creati: result.creati,
    aggiornati: result.aggiornati,
    message: result.message,
  };
}

/** Elenco compagnie (mandanti) per import schema/tabella dalla home. */
export async function elencoMandantiImportAction(): Promise<
  | { ok: true; mandanti: Array<{ id: string; denominazione: string; chiaveDocumenti: string }> }
  | { ok: false; error: string }
> {
  const agency = await currentOrg();
  if (!agency.ok) return agency;
  const rows = await agency.supabase
    .from("mandanti")
    .select("id, denominazione")
    .eq("organizzazione_id", agency.organizzazioneId)
    .eq("tipo", "compagnia")
    .order("denominazione", { ascending: true });
  if (rows.error) return { ok: false, error: rows.error.message };
  return {
    ok: true,
    mandanti: (rows.data ?? []).map((row) => {
      const denominazione = String(row.denominazione ?? "").trim();
      return {
        id: String(row.id),
        denominazione,
        chiaveDocumenti: `compagnia|${denominazione.toUpperCase()}`,
      };
    }),
  };
}

async function resolveMandanteId(
  supabase: Awaited<ReturnType<typeof createServerSupabase>>,
  organizzazioneId: string,
  compagnia: string,
  soggettoChiave: string | null,
) {
  // Chiave scheda mandante: "compagnia|NOME" (non è l'uuid di mandanti.id).
  const daChiave = soggettoChiave?.includes("|") ? soggettoChiave.split("|").slice(1).join("|").trim() : "";
  const nome = (daChiave || compagnia).trim();
  if (!nome) return null;
  const found = await supabase
    .from("mandanti")
    .select("id")
    .eq("organizzazione_id", organizzazioneId)
    .eq("tipo", "compagnia")
    .ilike("denominazione", nome)
    .maybeSingle();
  return (found.data?.id as string | undefined) ?? null;
}

export type HubProvvigioni = {
  mandati: Array<{ id: string; nome: string; nVoci: number }>;
  collaborazioni: Array<{
    partner: string;
    compagnie: Array<{ nome: string; nVoci: number }>;
  }>;
  subagenti: Array<{
    id: string;
    nome: string;
    compagnie: Array<{ nome: string; canale: string; nVoci: number }>;
  }>;
};

function foldHub(v: string) {
  return v
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase("it-IT")
    .replace(/\s+/g, " ")
    .trim();
}

function mapRigaRegola(row: Record<string, unknown>, fallbackCompagnia = ""): ProvvigioneRiga {
  const formatPct = (value: unknown) => {
    if (value == null || value === "") return "—";
    const n = typeof value === "number" ? value : Number(value);
    if (!Number.isFinite(n)) return "—";
    return `${n}`.replace(".", ",");
  };
  const ambitoRaw = String(row.ambito ?? "").trim();
  const ambito =
    ambitoRaw === "collaborazione" || ambitoRaw === "subagente" || ambitoRaw === "mandato_diretto"
      ? ambitoRaw
      : undefined;
  return {
    id: String(row.id),
    compagnia: String(row.compagnia ?? fallbackCompagnia),
    prodotto: String(row.etichetta_originale || row.prodotto || "").trim() || String(row.prodotto ?? ""),
    percentuale: formatPct(row.percentuale),
    percentualeAccessorie: formatPct(row.percentuale_accessorie),
    intermediario: String(row.intermediario ?? ""),
    sezioneMandato: String(row.sezione_mandato ?? "").trim() || undefined,
    ordineRiga: (row.ordine_riga as number | null) ?? null,
    baseCalcolo: String(row.base_calcolo_mandato ?? "").trim() || undefined,
    statoValore: String(row.stato_valore ?? "percentuale"),
    valoreTestuale: (row.valore_testuale as string | null) ?? null,
    ricorrente: Boolean(row.ricorrente),
    lineaStandard: (row.linea_standard as string | null) ?? null,
    daVerificare: Boolean(row.da_verificare),
    pagina: (row.pagina as number | null) ?? null,
    citazione: (row.citazione as string | null) ?? null,
    ambito,
    canaleOrigine: (row.canale_origine as string | null) ?? null,
    collaboratoreNome: (row.collaboratore_nome as string | null) ?? null,
  };
}

/** Hub /provvigioni: 3 ambiti senza mescolare mandati e collaborazioni. */
export async function caricaHubProvvigioniAction(): Promise<
  { ok: true; hub: HubProvvigioni } | { ok: false; error: string }
> {
  const agency = await currentOrg();
  if (!agency.ok) return agency;
  const { supabase, organizzazioneId } = agency;

  const albero = await caricaAlberoProvvigioni(supabase, organizzazioneId);
  const mandatiBase =
    albero.ok
      ? albero.radici.map((c) => ({ id: c.id, nome: c.nome, nVoci: 0 }))
      : [];

  const regole = await supabase
    .from("regole_provvigionali")
    .select(
      "id, compagnia, intermediario, ambito, collaboratore_id, collaboratore_nome, canale_origine",
    )
    .eq("organizzazione_id", organizzazioneId);

  if (regole.error && /ambito|schema cache/i.test(regole.error.message)) {
    return { ok: false, error: "Esegui supabase_migration_v26_ambiti_provvigioni.sql nel SQL Editor." };
  }

  const rows = regole.data ?? [];
  const countMandato = new Map<string, number>();
  const collabMap = new Map<string, Map<string, number>>();
  const subMap = new Map<string, { nome: string; compagnie: Map<string, { canale: string; n: number }> }>();

  for (const row of rows) {
    const ambito = String(row.ambito ?? "mandato_diretto");
    const compagnia = String(row.compagnia ?? "").trim();
    if (!compagnia) continue;
    if (ambito === "mandato_diretto" || (!String(row.intermediario ?? "").trim() && ambito !== "collaborazione" && ambito !== "subagente")) {
      if (ambito === "collaborazione" || ambito === "subagente") continue;
      if (String(row.intermediario ?? "").trim()) continue;
      countMandato.set(compagnia, (countMandato.get(compagnia) ?? 0) + 1);
      continue;
    }
    if (ambito === "collaborazione") {
      const partner = String(row.intermediario ?? "").trim();
      if (!partner) continue;
      const m = collabMap.get(partner) ?? new Map();
      m.set(compagnia, (m.get(compagnia) ?? 0) + 1);
      collabMap.set(partner, m);
      continue;
    }
    if (ambito === "subagente") {
      const id = String(row.collaboratore_id ?? row.collaboratore_nome ?? "").trim();
      const nome = String(row.collaboratore_nome ?? id).trim();
      if (!id) continue;
      const entry = subMap.get(id) ?? { nome, compagnie: new Map() };
      const canale = String(row.canale_origine ?? "diretto").trim() || "diretto";
      const prev = entry.compagnie.get(compagnia) ?? { canale, n: 0 };
      entry.compagnie.set(compagnia, { canale: prev.canale || canale, n: prev.n + 1 });
      subMap.set(id, entry);
    }
  }

  const mandati = mandatiBase.map((m) => {
    let n = 0;
    for (const [nome, count] of countMandato) {
      if (foldHub(nome) === foldHub(m.nome) || foldHub(nome).includes(foldHub(m.nome)) || foldHub(m.nome).includes(foldHub(nome))) {
        n += count;
      }
    }
    return { ...m, nVoci: n };
  });
  // Compagnie solo in regole senza nodo (rari): le aggiungiamo come link testuali non cliccabili via id.
  for (const [nome, n] of countMandato) {
    if (mandati.some((m) => foldHub(m.nome) === foldHub(nome))) continue;
    mandati.push({ id: `regola:${encodeURIComponent(nome)}`, nome, nVoci: n });
  }

  const collaborazioni = [...collabMap.entries()]
    .map(([partner, compagnie]) => ({
      partner,
      compagnie: [...compagnie.entries()].map(([nome, nVoci]) => ({ nome, nVoci })),
    }))
    .sort((a, b) => a.partner.localeCompare(b.partner, "it"));

  const subagenti = [...subMap.entries()]
    .map(([id, v]) => ({
      id,
      nome: v.nome,
      compagnie: [...v.compagnie.entries()].map(([nome, meta]) => ({
        nome,
        canale: meta.canale,
        nVoci: meta.n,
      })),
    }))
    .sort((a, b) => a.nome.localeCompare(b.nome, "it"));

  return { ok: true, hub: { mandati, collaborazioni, subagenti } };
}

export async function caricaTabellaAmbitoAction(input: {
  ambito: AmbitoProvvigioni;
  compagnia: string;
  intermediario?: string;
  collaboratoreId?: string;
}): Promise<
  | { ok: true; compagnia: string; fonteDocumento: string | null; righe: ProvvigioneRiga[] }
  | { ok: false; error: string }
> {
  const agency = await currentOrg();
  if (!agency.ok) return agency;
  const { supabase, organizzazioneId } = agency;
  const compagnia = input.compagnia.trim();
  if (!compagnia) return { ok: false, error: "Compagnia mancante." };

  const regole = await supabase
    .from("regole_provvigionali")
    .select(
      "id, compagnia, prodotto, percentuale, percentuale_accessorie, intermediario, sezione_mandato, ordine_riga, etichetta_originale, base_calcolo_mandato, stato_valore, valore_testuale, ricorrente, linea_standard, da_verificare, pagina, citazione, ambito, canale_origine, collaboratore_id, collaboratore_nome, documento_id",
    )
    .eq("organizzazione_id", organizzazioneId)
    .eq("ambito", input.ambito)
    .order("ordine_riga", { ascending: true, nullsFirst: false });

  if (regole.error) {
    if (/ambito|schema cache/i.test(regole.error.message)) {
      return { ok: false, error: "Esegui supabase_migration_v26_ambiti_provvigioni.sql." };
    }
    return { ok: false, error: regole.error.message };
  }

  const target = foldHub(compagnia);
  const filtered = (regole.data ?? []).filter((row) => {
    const c = foldHub(String(row.compagnia ?? ""));
    if (!(c === target || c.includes(target) || target.includes(c))) return false;
    if (input.ambito === "collaborazione") {
      return foldHub(String(row.intermediario ?? "")) === foldHub(String(input.intermediario ?? ""));
    }
    if (input.ambito === "subagente") {
      return String(row.collaboratore_id ?? "") === String(input.collaboratoreId ?? "");
    }
    return !String(row.intermediario ?? "").trim();
  });

  const docIds = filtered.map((r) => r.documento_id as string | null);
  let fonteDocumento: string | null = null;
  const counts = new Map<string, number>();
  for (const id of docIds) {
    if (!id) continue;
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  let best: string | null = null;
  let bestN = 0;
  for (const [id, n] of counts) {
    if (n > bestN) {
      best = id;
      bestN = n;
    }
  }
  if (best) {
    const doc = await supabase.from("documenti_rete").select("nome_file").eq("id", best).maybeSingle();
    fonteDocumento = String(doc.data?.nome_file ?? "").trim() || null;
  }

  const righe = filtered
    .map((row) => mapRigaRegola(row as Record<string, unknown>, compagnia))
    .sort((a, b) => (a.ordineRiga ?? 99999) - (b.ordineRiga ?? 99999));

  return { ok: true, compagnia, fonteDocumento, righe };
}

export async function eliminaRegoleAmbitoAction(input: {
  ambito: AmbitoProvvigioni;
  compagnia?: string;
  intermediario?: string;
  collaboratoreId?: string;
  ancheNodiCompagnia?: boolean;
}): Promise<NodiActionResult> {
  const agency = await currentOrg();
  if (!agency.ok) return agency;
  const result = await eliminaRegoleAmbito(agency.supabase, agency.organizzazioneId, input);
  if (!result.ok) return result;
  revalidatePath("/provvigioni");
  revalidatePath("/anagrafiche");
  return { ok: true, aggiornati: result.eliminati, message: result.message };
}
