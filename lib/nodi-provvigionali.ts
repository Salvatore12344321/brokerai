import type { LetturaMandatoAlbero } from "@/lib/mandato-albero";
import {
  alberoDaAliquotePiatte,
  classificaProdottiGemini,
  foldNomeProdotto,
  ricalibraAlberoSuTassonomia,
} from "@/lib/mandato-albero";
import {
  isNodoProvvigionaleTipo,
  type NodoMandatoGemini,
  type NodoProvvigionale,
  type NodoProvvigionaleAlbero,
  type NodoProvvigionaleInput,
  type NodoProvvigionaleTipo,
  type VoceMandatoPiatta,
} from "@/lib/nodi-provvigionali-shared";
import { createServerSupabase } from "@/lib/supabase-server";
import type {
  BaseCalcoloNodo,
  CondizioneMatchingNodo,
  StatoValoreNodo,
} from "@/lib/nodi-provvigionali-shared";
import {
  classificaNomeProdotto,
  eLineaDiMacro,
  eMacroAreaStandard,
  getLineaByNomeOrId,
  lineeDiMacroArea,
  MACRO_AREE_SEED,
  MACRO_AREE_STANDARD,
  normalizzaLineaId,
  type ClassificazioneProdotto,
  type LineaStandard,
  type MacroAreaStandard,
} from "@/lib/tassonomia-prodotti";

type Supabase = Awaited<ReturnType<typeof createServerSupabase>>;

type NodoRow = {
  id: string;
  parent_id: string | null;
  mandante_id: string | null;
  compagnia: string;
  nome: string;
  tipo: string;
  perc_nuova: number | null;
  perc_rinnovo: number | null;
  macro_area_standard: string | null;
  linea_standard: string | null;
  condizioni_matching: string | null;
  documento_id: string | null;
  regola_origine_id: string | null;
};

/** Nome display del contenitore L2 (ramo) a partire da id o legacy. */
function nomeDisplayLinea(lineaIdOrNome: string): string {
  return getLineaByNomeOrId(lineaIdOrNome)?.nome ?? lineaIdOrNome;
}

function stessaLineaNodo(
  row: { nome?: string | null; linea_standard?: string | null },
  lineaIdOrNome: string,
): boolean {
  const nome = String(row.nome ?? "");
  const lineaStd = row.linea_standard == null ? null : String(row.linea_standard);
  const target = normalizzaLineaId(lineaIdOrNome) ?? lineaIdOrNome;
  const rowId =
    normalizzaLineaId(lineaStd || nome) ||
    getLineaByNomeOrId(nome)?.id ||
    null;
  if (rowId && rowId === target) return true;
  return fold(nome) === fold(nomeDisplayLinea(lineaIdOrNome)) || fold(nome) === fold(lineaIdOrNome);
}

export type MergeAlberoEsito =
  | {
      ok: true;
      compagnia: string;
      creati: number;
      aggiornati: number;
      invariati: number;
      fonte: LetturaMandatoAlbero["fonte"];
      radiceId: string;
    }
  | { ok: false; error: string };

const SQL_NODI =
  "Esegui supabase_migration_v23_nodi_provvigionali.sql (e v24 metadati) nel SQL Editor di Supabase.";

/** Filtro di sicurezza: intestazioni di sezione senza aliquota non vanno salvate come righe ND. */
function eVoceIntestazioneSezioneSenzaAliquota(v: VoceMandatoPiatta): boolean {
  const haValore =
    v.perc_nuova != null ||
    v.perc_rinnovo != null ||
    v.stato_valore === "riservato_direzione" ||
    v.stato_valore === "formula" ||
    v.stato_valore === "fisso_euro" ||
    /^(n\.?\s*d\.?|nd|n\/d|-{1,3}|—|–)$/i.test(String(v.valore_testuale ?? "").trim()) ||
    /\briservat/i.test(String(v.valore_testuale ?? ""));
  if (haValore) return false;
  const et = fold(v.etichetta_originale);
  const sez = fold(v.sezione_mandato);
  if (et && sez && et === sez) return true;
  const raw = v.etichetta_originale.replace(/\s+/g, " ").trim();
  if (/^\d{1,2}\s+\S/.test(raw) && !/\//.test(raw)) return true;
  return false;
}

/**
 * Salva la tabella mandato come lista piatta (ordine PDF + sezione), senza albero Macro→Linea.
 * Scrive nodi foglia sotto la radice compagnia e sincronizza regole_provvigionali.
 */
export async function salvaVociMandatoTabella(
  supabase: Supabase,
  input: {
    organizzazioneId: string;
    lettura: LetturaMandatoAlbero;
    documentoId?: string | null;
    mandanteId?: string | null;
  },
): Promise<MergeAlberoEsito> {
  const compagnia = input.lettura.compagnia.trim();
  if (!compagnia) return { ok: false, error: "Manca la compagnia nel mandato." };
  const voci =
    input.lettura.voci?.length
      ? [...input.lettura.voci]
          .filter((v) => !eVoceIntestazioneSezioneSenzaAliquota(v))
          .sort((a, b) => a.ordine_riga - b.ordine_riga)
          .map((v, i) => ({ ...v, ordine_riga: i + 1 }))
      : [];
  if (!voci.length && !input.lettura.children.length) {
    return { ok: false, error: "Nessuna voce da importare dalla tabella mandato." };
  }
  if (!voci.length) {
    // Fallback legacy: flatten children into voci.
    let ord = 0;
    const flat: typeof voci = [];
    const walk = (nodes: typeof input.lettura.children, sezione: string) => {
      for (const n of nodes) {
        const kids = n.children ?? [];
        const sezioneN =
          n.sezione_mandato ||
          (n.tipo === "ramo" || n.tipo === "area" ? n.nome : sezione) ||
          sezione;
        if (!kids.length) {
          ord += 1;
          flat.push({
            ordine_riga: n.ordine_riga ?? ord,
            sezione_mandato: sezioneN || n.nome,
            etichetta_originale: n.etichetta_originale || n.nome,
            compagnia,
            perc_nuova: n.perc_nuova ?? null,
            perc_rinnovo: n.perc_rinnovo ?? null,
            ricorrente: Boolean(n.ricorrente),
            base_calcolo: n.base_calcolo || "non_specificato",
            stato_valore: n.stato_valore || "percentuale",
            valore_testuale: n.valore_testuale ?? null,
            linea_standard: n.linea_standard ?? null,
            pagina: n.pagina ?? null,
            citazione: n.citazione ?? null,
            confidenza: n.confidenza ?? null,
            da_verificare: Boolean(n.da_verificare),
          });
        } else walk(kids, sezioneN);
      }
    };
    walk(input.lettura.children, "");
    voci.push(...flat);
  }
  if (!voci.length) return { ok: false, error: "Nessuna voce da importare dalla tabella mandato." };

  const existing = await supabase
    .from("nodi_provvigionali")
    .select("id, parent_id, compagnia, nome, tipo, documento_id")
    .eq("organizzazione_id", input.organizzazioneId);
  if (existing.error) {
    if (/nodi_provvigionali|schema cache|does not exist/i.test(existing.error.message)) {
      return { ok: false, error: SQL_NODI };
    }
    return { ok: false, error: existing.error.message };
  }

  let root = (existing.data ?? []).find(
    (row) => row.tipo === "compagnia" && !row.parent_id && stessaCompagnia(String(row.compagnia || row.nome), compagnia),
  );
  if (!root) {
    const inserted = await supabase
      .from("nodi_provvigionali")
      .insert({
        organizzazione_id: input.organizzazioneId,
        parent_id: null,
        mandante_id: input.mandanteId || null,
        compagnia,
        nome: compagnia,
        tipo: "compagnia",
        documento_id: input.documentoId || null,
      })
      .select("id, parent_id, compagnia, nome, tipo, documento_id")
      .single();
    if (inserted.error || !inserted.data) {
      return { ok: false, error: inserted.error?.message || "Impossibile creare la compagnia." };
    }
    root = inserted.data;
  }

  // Rimuove solo le voci piatte provenienti dallo stesso documento (re-import).
  if (input.documentoId) {
    await supabase
      .from("nodi_provvigionali")
      .delete()
      .eq("organizzazione_id", input.organizzazioneId)
      .eq("documento_id", input.documentoId)
      .eq("tipo", "prodotto");
  }

  let creati = 0;
  const rows = voci.map((v) => ({
    organizzazione_id: input.organizzazioneId,
    parent_id: root!.id,
    mandante_id: input.mandanteId || null,
    compagnia,
    nome: v.etichetta_originale.slice(0, 240),
    tipo: "prodotto" as const,
    perc_nuova: v.perc_nuova,
    perc_rinnovo: v.perc_rinnovo,
    linea_standard: v.linea_standard,
    documento_id: input.documentoId || null,
    etichetta_originale: v.etichetta_originale,
    base_calcolo: v.base_calcolo,
    stato_valore: v.stato_valore,
    valore_testuale: v.valore_testuale,
    ricorrente: v.ricorrente,
    citazione: v.citazione,
    pagina: v.pagina,
    confidenza: v.confidenza,
    da_verificare: v.da_verificare,
    sezione_mandato: v.sezione_mandato,
    ordine_riga: v.ordine_riga,
  }));

  // Insert a chunk alla volta
  for (let i = 0; i < rows.length; i += 40) {
    const chunk = rows.slice(i, i + 40);
    const ins = await supabase.from("nodi_provvigionali").insert(chunk);
    if (ins.error) {
      if (/sezione_mandato|ordine_riga|schema cache/i.test(ins.error.message)) {
        return {
          ok: false,
          error: "Mancano le colonne sezione/ordine: esegui supabase_migration_v25_voci_mandato_tabella.sql.",
        };
      }
      return { ok: false, error: ins.error.message };
    }
    creati += chunk.length;
  }

  const sync = await syncRegoleDaVociPiatte(supabase, {
    organizzazioneId: input.organizzazioneId,
    compagnia,
    voci,
    documentoId: input.documentoId || null,
    contesto: { ambito: "mandato_diretto", intermediario: "" },
  });
  if (!sync.ok) return { ok: false, error: sync.error };

  return {
    ok: true,
    compagnia,
    creati,
    aggiornati: 0,
    invariati: 0,
    fonte: input.lettura.fonte,
    radiceId: String(root.id),
  };
}

/**
 * Merge non distruttivo nell'albero compagnie.
 * Se la lettura ha `voci` (tabella PDF), usa il salvataggio piatto senza Macro→Linea.
 */
export async function mergeAlberoMandato(
  supabase: Supabase,
  input: {
    organizzazioneId: string;
    lettura: LetturaMandatoAlbero;
    documentoId?: string | null;
    mandanteId?: string | null;
  },
): Promise<MergeAlberoEsito> {
  if (input.lettura.voci?.length) {
    return salvaVociMandatoTabella(supabase, input);
  }
  const compagnia = input.lettura.compagnia.trim();
  if (!compagnia) return { ok: false, error: "Manca la compagnia nel mandato." };
  if (!input.lettura.children.length) {
    return { ok: false, error: "Nessun ramo/prodotto da importare nell'albero." };
  }

  // Carica tutto l'org: la compagnia scheda può non coincidere esattamente col nome PDF.
  const existing = await supabase
    .from("nodi_provvigionali")
    .select(
      "id, parent_id, mandante_id, compagnia, nome, tipo, perc_nuova, perc_rinnovo, macro_area_standard, linea_standard, condizioni_matching, documento_id, regola_origine_id",
    )
    .eq("organizzazione_id", input.organizzazioneId);

  if (existing.error) {
    if (/nodi_provvigionali|schema cache|does not exist/i.test(existing.error.message)) {
      return { ok: false, error: SQL_NODI };
    }
    return { ok: false, error: existing.error.message };
  }

  const allRows = (existing.data ?? []) as NodoRow[];
  let creati = 0;
  let aggiornati = 0;
  let invariati = 0;

  let root =
    allRows.find(
      (row) =>
        row.tipo === "compagnia" &&
        !row.parent_id &&
        stessaCompagnia(row.compagnia || row.nome, compagnia),
    ) || null;

  // Lavora solo sul sottoalbero della radice scelta (o vuoto se nuova).
  const underRoot = new Set<string>();
  if (root) {
    underRoot.add(root.id);
    let grew = true;
    while (grew) {
      grew = false;
      for (const row of allRows) {
        if (row.parent_id && underRoot.has(row.parent_id) && !underRoot.has(row.id)) {
          underRoot.add(row.id);
          grew = true;
        }
      }
    }
  }
  const rows = root ? allRows.filter((row) => underRoot.has(row.id)) : [];
  const byParent = new Map<string, NodoRow[]>();
  for (const row of rows) {
    const key = row.parent_id ?? "root";
    const list = byParent.get(key) ?? [];
    list.push(row);
    byParent.set(key, list);
  }

  if (!root) {
    const inserted = await supabase
      .from("nodi_provvigionali")
      .insert({
        organizzazione_id: input.organizzazioneId,
        parent_id: null,
        mandante_id: input.mandanteId || null,
        compagnia,
        nome: compagnia,
        tipo: "compagnia",
        documento_id: input.documentoId || null,
      })
      .select(
        "id, parent_id, mandante_id, compagnia, nome, tipo, perc_nuova, perc_rinnovo, macro_area_standard, linea_standard, condizioni_matching, documento_id, regola_origine_id",
      )
      .single();
    if (inserted.error || !inserted.data) {
      if (inserted.error && /nodi_provvigionali|schema cache|does not exist/i.test(inserted.error.message)) {
        return { ok: false, error: SQL_NODI };
      }
      return { ok: false, error: inserted.error?.message || "Impossibile creare il nodo compagnia." };
    }
    root = inserted.data as NodoRow;
    creati += 1;
    const list = byParent.get("root") ?? [];
    list.push(root);
    byParent.set("root", list);
  } else if (input.mandanteId && !root.mandante_id) {
    await supabase.from("nodi_provvigionali").update({ mandante_id: input.mandanteId }).eq("id", root.id);
    root = { ...root, mandante_id: input.mandanteId };
  }

  async function upsertFiglio(parent: NodoRow, node: NodoMandatoGemini): Promise<NodoRow | null> {
    const siblings = byParent.get(parent.id) ?? [];
    const hit = siblings.find((row) => fold(row.nome) === fold(node.nome));
    if (!hit) {
      const meta = metadatiDaNodoGemini(node);
      const inserted = await supabase
        .from("nodi_provvigionali")
        .insert({
          organizzazione_id: input.organizzazioneId,
          parent_id: parent.id,
          mandante_id: parent.mandante_id || input.mandanteId || null,
          compagnia,
          nome: node.nome,
          tipo: node.tipo,
          perc_nuova: node.perc_nuova ?? null,
          perc_rinnovo: node.perc_rinnovo ?? null,
          macro_area_standard: node.macro_area_standard ?? null,
          linea_standard: node.linea_standard ?? null,
          condizioni_matching: node.condizioni_matching ?? null,
          documento_id: input.documentoId || null,
          ...meta,
        })
        .select(
          "id, parent_id, mandante_id, compagnia, nome, tipo, perc_nuova, perc_rinnovo, macro_area_standard, linea_standard, condizioni_matching, documento_id, regola_origine_id",
        )
        .single();
      if (inserted.error || !inserted.data) {
        console.error("nodi_provvigionali insert", inserted.error?.message);
        return null;
      }
      const created = inserted.data as NodoRow;
      creati += 1;
      const list = byParent.get(parent.id) ?? [];
      list.push(created);
      byParent.set(parent.id, list);
      byParent.set(created.id, byParent.get(created.id) ?? []);
      return created;
    }

    const patch = patchSicuro(hit, node, input.documentoId || null);
    if (!patch) {
      invariati += 1;
      return hit;
    }
    const updated = await supabase
      .from("nodi_provvigionali")
      .update(patch)
      .eq("id", hit.id)
      .select(
        "id, parent_id, mandante_id, compagnia, nome, tipo, perc_nuova, perc_rinnovo, macro_area_standard, linea_standard, condizioni_matching, documento_id, regola_origine_id",
      )
      .single();
    if (updated.error || !updated.data) {
      console.error("nodi_provvigionali update", updated.error?.message);
      invariati += 1;
      return hit;
    }
    aggiornati += 1;
    const next = updated.data as NodoRow;
    const list = byParent.get(parent.id) ?? [];
    byParent.set(
      parent.id,
      list.map((row) => (row.id === next.id ? next : row)),
    );
    return next;
  }

  async function walk(parent: NodoRow, nodes: NodoMandatoGemini[]) {
    for (const node of nodes) {
      const current = await upsertFiglio(parent, node);
      if (!current) continue;
      const kids = node.children ?? [];
      if (kids.length) await walk(current, kids);
    }
  }

  await walk(root, input.lettura.children);

  // Garantisce Macro→Linee fisse e aggancia eventuali foglie ancora fuori posto.
  const seeded = await assicuraStrutturaTassonomiaCompagnia(supabase, input.organizzazioneId, root.id);
  if (seeded.ok) creati += seeded.creati;

  // Allinea anche regole_provvigionali (mandato diretto) per retrocompatibilità UI piatta.
  await syncRegolePiatte(supabase, {
    organizzazioneId: input.organizzazioneId,
    compagnia,
    children: input.lettura.children,
  });

  return {
    ok: true,
    compagnia,
    creati,
    aggiornati,
    invariati,
    fonte: input.lettura.fonte,
    radiceId: root.id,
  };
}

function metadatiDaNodoGemini(node: NodoMandatoGemini): Record<string, unknown> {
  const linea = node.linea_standard ?? null;
  const conf = node.confidenza ?? null;
  const daVerificare =
    node.da_verificare === true ||
    linea === "non_classificato" ||
    (conf != null && conf < 0.75);
  return {
    etichetta_originale: node.etichetta_originale ?? null,
    base_calcolo: node.base_calcolo ?? "non_specificato",
    stato_valore: node.stato_valore ?? "percentuale",
    valore_testuale: node.valore_testuale ?? null,
    ricorrente: node.ricorrente ?? false,
    condizioni: node.condizioni ?? null,
    citazione: node.citazione ?? null,
    pagina: node.pagina ?? null,
    confidenza: conf,
    da_verificare: daVerificare,
    linea_originale_ai: node.linea_originale_ai ?? linea,
  };
}

function patchSicuro(
  existing: NodoRow,
  node: NodoMandatoGemini,
  documentoId: string | null,
): Record<string, unknown> | null {
  const stessoDocumento = Boolean(documentoId && existing.documento_id && existing.documento_id === documentoId);
  const patch: Record<string, unknown> = {};

  const puoSovrascriverePerc = stessoDocumento || existing.perc_nuova == null || existing.documento_id == null;
  if (puoSovrascriverePerc && node.perc_nuova != null && node.perc_nuova !== numberOrNull(existing.perc_nuova)) {
    patch.perc_nuova = node.perc_nuova;
  }
  const puoSovrascrivereRinnovo = stessoDocumento || existing.perc_rinnovo == null || existing.documento_id == null;
  if (
    puoSovrascrivereRinnovo &&
    node.perc_rinnovo != null &&
    node.perc_rinnovo !== numberOrNull(existing.perc_rinnovo)
  ) {
    patch.perc_rinnovo = node.perc_rinnovo;
  }

  if (!existing.macro_area_standard && node.macro_area_standard) {
    patch.macro_area_standard = node.macro_area_standard;
  }
  if (!existing.linea_standard && node.linea_standard) {
    patch.linea_standard = node.linea_standard;
  }
  if (!existing.condizioni_matching && node.condizioni_matching) {
    patch.condizioni_matching = node.condizioni_matching;
  }
  if (documentoId && !existing.documento_id) {
    patch.documento_id = documentoId;
  }
  // Non riduciamo un tipo più specifico a uno più generico.
  if (existing.tipo !== node.tipo && prioritaTipo(node.tipo) >= prioritaTipo(existing.tipo)) {
    patch.tipo = node.tipo;
  }

  // Metadati v24: aggiorna se vuoti o stesso documento.
  const meta = metadatiDaNodoGemini(node);
  if (stessoDocumento || existing.documento_id == null) {
    Object.assign(patch, meta);
  }

  return Object.keys(patch).length ? patch : null;
}

function prioritaTipo(tipo: string) {
  const order = ["compagnia", "area", "ramo", "sottoramo", "prodotto", "variante"];
  const idx = order.indexOf(tipo);
  return idx >= 0 ? idx : 0;
}

function numberOrNull(value: number | null) {
  return value == null ? null : Number(value);
}

function fold(value: string) {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLocaleUpperCase("it-IT")
    .replace(/\s+/g, " ")
    .trim();
}

const STOP_COMPAGNIA = new Set([
  "SPA",
  "SRL",
  "SAS",
  "SAPA",
  "DELL",
  "DELLA",
  "DELLE",
  "DEI",
  "DEG",
  "UFFICIALE",
  "ASSICURATRICE",
  "ASSICURAZIONI",
  "ASSICURAZIONE",
  "AUTOMOBILE",
  "CLUB",
  "ITALIA",
  "COMPAGNIA",
  "SOCIETA",
]);

/** Token distintivi del brand (es. SARA), ignorando forma legale e slogan. */
function tokenBrandCompagnia(value: string): string[] {
  return fold(value)
    .replace(/[^A-Z0-9]+/g, " ")
    .split(" ")
    .map((t) => t.trim())
    .filter((t) => t.length >= 3 && !STOP_COMPAGNIA.has(t));
}

function stessaCompagnia(a: string, b: string) {
  const fa = fold(a);
  const fb = fold(b);
  if (!fa || !fb) return false;
  if (fa === fb || fa.includes(fb) || fb.includes(fa)) return true;
  const ta = tokenBrandCompagnia(a);
  const tb = tokenBrandCompagnia(b);
  if (!ta.length || !tb.length) return false;
  // Almeno un token brand in comune (SARA ↔ SARA ASSICURAZIONI S.P.A. …).
  return ta.some((t) => tb.includes(t));
}

/** True se il nome/id è una linea L2 di qualsiasi macro. */
function eLineaStandardQualunque(nome: string): boolean {
  return getLineaByNomeOrId(nome) != null;
}

/**
 * Foglia “prodotto” da agganciar sotto Macro→Linea:
 * - prodotto / variante / sottoramo
 * - oppure nodo con % che non è un contenitore tassonomia fissa
 * - oppure ramo spurio sotto compagnia (non è una linea standard)
 */
function eFogliaProvvigionale(row: NodoRow, parentTipo: string | null): boolean {
  if (row.tipo === "prodotto" || row.tipo === "variante" || row.tipo === "sottoramo") return true;
  const haPerc = row.perc_nuova != null || row.perc_rinnovo != null;
  if (row.tipo === "ramo") {
    if (parentTipo === "area" && eLineaStandardQualunque(row.nome) && !haPerc) return false;
    if (parentTipo === "compagnia" && eMacroAreaStandard(row.nome)) return false;
    if (haPerc) return true;
    if (parentTipo === "compagnia" && !eLineaStandardQualunque(row.nome) && !eMacroAreaStandard(row.nome)) {
      return true;
    }
  }
  return false;
}

/** Mandato compagnia: intermediario vuoto o null (non aliquote collaboratore). */
function eRegolaMandatoDiretto(intermediario: unknown) {
  return !String(intermediario ?? "").trim();
}

export type ContestoAmbitoRegole = {
  ambito: import("@/lib/anagrafiche-soggetto-shared").AmbitoProvvigioni;
  /** Partner collaborazione: nome intermediario. Mandato diretto: "". */
  intermediario?: string;
  collaboratoreId?: string | null;
  collaboratoreNome?: string | null;
  /** Per subagente: 'diretto' oppure nome partner. */
  canaleOrigine?: string | null;
};

/**
 * Scrive solo regole_provvigionali per collaborazione/subagente (niente nodi/compagnie).
 */
export async function salvaVociRegoleAmbito(
  supabase: Supabase,
  input: {
    organizzazioneId: string;
    compagnia: string;
    voci: import("@/lib/nodi-provvigionali-shared").VoceMandatoPiatta[];
    documentoId: string | null;
    contesto: ContestoAmbitoRegole;
  },
): Promise<{ ok: true; creati: number } | { ok: false; error: string }> {
  const voci = [...(input.voci ?? [])]
    .filter((v) => !eVoceIntestazioneSezioneSenzaAliquota(v))
    .sort((a, b) => a.ordine_riga - b.ordine_riga)
    .map((v, i) => ({ ...v, ordine_riga: i + 1 }));
  if (!voci.length) return { ok: false, error: "Nessuna voce da salvare." };
  const sync = await syncRegoleDaVociPiatte(supabase, {
    organizzazioneId: input.organizzazioneId,
    compagnia: input.compagnia,
    voci,
    documentoId: input.documentoId,
    contesto: input.contesto,
  });
  if (!sync.ok) return sync;
  return { ok: true, creati: voci.length };
}

async function syncRegoleDaVociPiatte(
  supabase: Supabase,
  input: {
    organizzazioneId: string;
    compagnia: string;
    voci: import("@/lib/nodi-provvigionali-shared").VoceMandatoPiatta[];
    documentoId: string | null;
    contesto?: ContestoAmbitoRegole;
  },
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!input.voci.length) return { ok: true };
  const ambito = input.contesto?.ambito ?? "mandato_diretto";
  const intermediario =
    ambito === "collaborazione"
      ? String(input.contesto?.intermediario ?? "").trim()
      : "";
  const collaboratoreId = ambito === "subagente" ? input.contesto?.collaboratoreId || null : null;
  const collaboratoreNome =
    ambito === "subagente" ? String(input.contesto?.collaboratoreNome ?? "").trim() || null : null;
  const canaleOrigine =
    ambito === "subagente" ? String(input.contesto?.canaleOrigine ?? "diretto").trim() || "diretto" : null;

  // Pulizia scoped per (ambito + chiave soggetto + compagnia).
  // MAI cancellare per solo documento_id: in un loop multi-compagnia
  // (collaborazione/subagente) quel delete cancellerebbe le compagnie già salvate.
  const esistenti = await supabase
    .from("regole_provvigionali")
    .select("id, compagnia, intermediario, ambito, collaboratore_id, documento_id")
    .eq("organizzazione_id", input.organizzazioneId)
    .eq("ambito", ambito);
  if (!esistenti.error && esistenti.data?.length) {
    const daEliminare = esistenti.data
      .filter((row) => {
        const matchCompagnia =
  ambito === "mandato_diretto"
    ? stessaCompagnia(String(row.compagnia ?? ""), input.compagnia)
    : fold(String(row.compagnia ?? "")) === fold(input.compagnia);
if (!matchCompagnia) return false;
        if (ambito === "mandato_diretto") return eRegolaMandatoDiretto(row.intermediario);
        if (ambito === "collaborazione") {
          return fold(String(row.intermediario ?? "")) === fold(intermediario);
        }
        return String(row.collaboratore_id ?? "") === String(collaboratoreId ?? "");
      })
      .map((row) => row.id as string);
    if (daEliminare.length) {
      await supabase.from("regole_provvigionali").delete().in("id", daEliminare);
    }
  }

  const rows = input.voci.map((v) => ({
    organizzazione_id: input.organizzazioneId,
    compagnia: input.compagnia,
    ramo_prodotto: v.sezione_mandato || v.etichetta_originale,
    prodotto: v.etichetta_originale.slice(0, 500),
    percentuale: v.perc_nuova,
    percentuale_accessorie: v.perc_rinnovo,
    base_calcolo: v.base_calcolo === "lordo" ? "premio_lordo" : "premio_netto",
    base_calcolo_mandato: v.base_calcolo,
    intermediario,
    sezione_mandato: v.sezione_mandato,
    ordine_riga: v.ordine_riga,
    etichetta_originale: v.etichetta_originale,
    stato_valore: v.stato_valore,
    valore_testuale: v.valore_testuale,
    ricorrente: v.ricorrente,
    pagina: v.pagina,
    citazione: v.citazione,
    confidenza: v.confidenza,
    da_verificare: v.da_verificare,
    linea_standard: v.linea_standard,
    documento_id: input.documentoId,
    ambito,
    collaboratore_id: collaboratoreId,
    collaboratore_nome: collaboratoreNome,
    canale_origine: canaleOrigine,
  }));

  for (let i = 0; i < rows.length; i += 40) {
    const chunk = rows.slice(i, i + 40);
    const up = await supabase.from("regole_provvigionali").insert(chunk);
    if (up.error && /ambito|collaboratore_id|canale_origine|schema cache/i.test(up.error.message)) {
      return {
        ok: false,
        error: "Mancano le colonne ambito (v26): esegui supabase_migration_v26_ambiti_provvigioni.sql.",
      };
    }
    if (up.error && /sezione_mandato|ordine_riga|stato_valore|base_calcolo_mandato|schema cache/i.test(up.error.message)) {
      const plain = chunk.map((r) => ({
        organizzazione_id: r.organizzazione_id,
        compagnia: r.compagnia,
        ramo_prodotto: r.ramo_prodotto,
        prodotto: r.prodotto,
        percentuale: r.percentuale ?? 0,
        percentuale_accessorie: r.percentuale_accessorie ?? r.percentuale ?? 0,
        base_calcolo: r.base_calcolo,
        intermediario: r.intermediario,
      }));
      await supabase.from("regole_provvigionali").insert(plain);
      continue;
    }
    if (up.error) {
      console.error("syncRegoleDaVociPiatte", up.error.message);
      return { ok: false, error: up.error.message };
    }
  }
  return { ok: true };
}

async function syncRegolePiatte(
  supabase: Supabase,
  input: { organizzazioneId: string; compagnia: string; children: NodoMandatoGemini[] },
) {
  const foglie: Array<{ prodotto: string; percNuova: number; percRinnovo: number; ramo: string }> = [];
  function collect(
    nodes: NodoMandatoGemini[],
    ramoCorrente: string,
    percN: number | null,
    percR: number | null,
  ) {
    for (const node of nodes) {
      const ramo =
        node.linea_standard ||
        (node.tipo === "ramo" || node.tipo === "area" ? node.nome : ramoCorrente);
      const n = node.perc_nuova ?? percN;
      const r = node.perc_rinnovo ?? percR;
      const kids = node.children ?? [];
      if (!kids.length && (node.tipo === "prodotto" || node.tipo === "variante" || n != null || r != null)) {
        if (n == null && r == null) continue;
        // Testo lungo della tabella (settori / elenco rischi) per match «ciclomotore» → riga %.
        const etichetta =
          String(node.etichetta_originale || node.citazione || node.nome || "")
            .replace(/\s+/g, " ")
            .trim() || node.nome;
        foglie.push({
          prodotto: etichetta,
          percNuova: n ?? r!,
          percRinnovo: r ?? n!,
          ramo: ramo || node.nome,
        });
      } else {
        collect(kids, ramo, n, r);
      }
    }
  }
  collect(input.children, "", null, null);
  if (!foglie.length) return;

  const rows = foglie.map((voce) => ({
    organizzazione_id: input.organizzazioneId,
    compagnia: input.compagnia,
    ramo_prodotto: voce.ramo,
    prodotto: voce.prodotto,
    percentuale: voce.percNuova,
    percentuale_accessorie: voce.percRinnovo,
    base_calcolo: "premio_netto",
    intermediario: "",
  }));

  await supabase.from("regole_provvigionali").upsert(rows, {
    onConflict: "organizzazione_id,compagnia,prodotto,intermediario",
  });
}

/** True se il documento va nell'albero compagnie e non nella rete collaboratori. */
/**
 * Solo mandante → albero nodi compagnie.
 * Collaborazione/collaboratore usano la tabella Gemini ma salvano solo regole (no false compagnie).
 */
export function documentoVersoAlberoCompagnie(input: {
  soggettoTipo: string;
  tipoDocumento: string;
  tipoRapporto: string;
}) {
  if (input.soggettoTipo === "mandante") return true;
  if (input.tipoRapporto === "mandato_compagnia" && input.soggettoTipo === "mandante") return true;
  return false;
}

/** True se il PDF va letto con pipeline tabella Gemini (tutti e 3 gli ambiti). */
export function documentoVersoTabellaGemini(input: {
  soggettoTipo: string;
  tipoDocumento: string;
}) {
  if (input.tipoDocumento !== "mandato" && input.tipoDocumento !== "schema_provvigioni") return false;
  return (
    input.soggettoTipo === "mandante" ||
    input.soggettoTipo === "collaborazione" ||
    input.soggettoTipo === "collaboratore"
  );
}

export async function caricaAlberoProvvigioni(
  supabase: Supabase,
  organizzazioneId: string,
): Promise<{ ok: true; radici: NodoProvvigionaleAlbero[] } | { ok: false; error: string }> {
  const nodi = await supabase
    .from("nodi_provvigionali")
    .select(
      "id, organizzazione_id, parent_id, mandante_id, compagnia, nome, tipo, perc_nuova, perc_rinnovo, macro_area_standard, linea_standard, condizioni_matching, documento_id, regola_origine_id, creato_il, etichetta_originale, base_calcolo, stato_valore, valore_testuale, ricorrente, condizioni, citazione, pagina, confidenza, da_verificare, classificato_manualmente, linea_originale_ai",
    )
    .eq("organizzazione_id", organizzazioneId)
    .order("nome", { ascending: true });
  if (nodi.error) {
    if (/nodi_provvigionali|schema cache|does not exist/i.test(nodi.error.message)) {
      return { ok: false, error: SQL_NODI };
    }
    return { ok: false, error: nodi.error.message };
  }

  const counts = await supabase
    .from("polizze")
    .select("nodo_provvigionale_id")
    .eq("organizzazione_id", organizzazioneId)
    .not("nodo_provvigionale_id", "is", null);
  const polizzePerNodo = new Map<string, number>();
  if (!counts.error) {
    for (const row of counts.data ?? []) {
      const id = row.nodo_provvigionale_id as string | null;
      if (!id) continue;
      polizzePerNodo.set(id, (polizzePerNodo.get(id) ?? 0) + 1);
    }
  }

  const flat: NodoProvvigionale[] = (nodi.data ?? []).map((row) => mapRow(row));
  const byParent = new Map<string | null, NodoProvvigionale[]>();
  for (const node of flat) {
    const key = node.parentId;
    const list = byParent.get(key) ?? [];
    list.push(node);
    byParent.set(key, list);
  }

  // Stessa semantica di public.nodo_provvigione_risolta(): risale i padri per % NULL.
  function build(
    node: NodoProvvigionale,
    percNuovaPadre: number | null,
    percRinnovoPadre: number | null,
  ): NodoProvvigionaleAlbero {
    const kids = (byParent.get(node.id) ?? []).map((child) => {
      const nuova = node.percNuova ?? percNuovaPadre;
      const rinnovo = node.percRinnovo ?? percRinnovoPadre;
      return build(child, nuova, rinnovo);
    });
    const percNuovaEffettiva = node.percNuova ?? percNuovaPadre;
    const percRinnovoEffettiva = node.percRinnovo ?? percRinnovoPadre;
    return {
      ...node,
      children: kids,
      percNuovaEffettiva,
      percRinnovoEffettiva,
      percNuovaEreditata: node.percNuova == null && percNuovaEffettiva != null,
      percRinnovoEreditata: node.percRinnovo == null && percRinnovoEffettiva != null,
      polizzeCount: polizzePerNodo.get(node.id) ?? 0,
      figliCount: kids.length,
    };
  }

  const radici = (byParent.get(null) ?? [])
    .filter((node) => node.tipo === "compagnia")
    .map((node) => build(node, null, null));
  return { ok: true, radici };
}

/**
 * Garantisce sotto la compagnia le 6 macro-aree standard e le relative linee prodotto
 * (contenitori vuoti ammessi: servono come postazioni fisse per DnD / assegnazione).
 */
export async function assicuraStrutturaTassonomiaCompagnia(
  supabase: Supabase,
  organizzazioneId: string,
  compagniaId: string,
): Promise<{ ok: true; creati: number } | { ok: false; error: string }> {
  const root = await supabase
    .from("nodi_provvigionali")
    .select(
      "id, parent_id, mandante_id, compagnia, nome, tipo, perc_nuova, perc_rinnovo, macro_area_standard, linea_standard, condizioni_matching, documento_id, regola_origine_id",
    )
    .eq("id", compagniaId)
    .eq("organizzazione_id", organizzazioneId)
    .maybeSingle();
  if (root.error || !root.data || root.data.tipo !== "compagnia") {
    return { ok: false, error: "Compagnia non trovata." };
  }

  const siblings = await supabase
    .from("nodi_provvigionali")
    .select(
      "id, parent_id, mandante_id, compagnia, nome, tipo, perc_nuova, perc_rinnovo, macro_area_standard, linea_standard, condizioni_matching, documento_id, regola_origine_id",
    )
    .eq("organizzazione_id", organizzazioneId)
    .eq("compagnia", root.data.compagnia);
  if (siblings.error) return { ok: false, error: siblings.error.message };

  const rows = (siblings.data ?? []) as NodoRow[];
  const byParent = new Map<string, NodoRow[]>();
  for (const row of rows) {
    const key = row.parent_id ?? "root";
    const list = byParent.get(key) ?? [];
    list.push(row);
    byParent.set(key, list);
  }

  let creati = 0;
  async function ensure(
    parent: NodoRow,
    nome: string,
    tipo: "area" | "ramo",
    macro: string,
    linea: string | null,
  ): Promise<NodoRow | null> {
    const hit = (byParent.get(parent.id) ?? []).find((row) => {
      if (fold(row.nome) === fold(nome)) return true;
      if (tipo === "ramo" && linea && stessaLineaNodo(row, linea)) return true;
      return false;
    });
    if (hit) return hit;
    const inserted = await supabase
      .from("nodi_provvigionali")
      .insert({
        organizzazione_id: organizzazioneId,
        parent_id: parent.id,
        mandante_id: parent.mandante_id,
        compagnia: parent.compagnia,
        nome,
        tipo,
        macro_area_standard: macro,
        linea_standard: linea,
      })
      .select(
        "id, parent_id, mandante_id, compagnia, nome, tipo, perc_nuova, perc_rinnovo, macro_area_standard, linea_standard, condizioni_matching, documento_id, regola_origine_id",
      )
      .single();
    if (inserted.error || !inserted.data) {
      // Race / unique: rileggi il fratello omonimo invece di far fallire tutto il reload.
      if (inserted.error && /duplicate|unique/i.test(inserted.error.message)) {
        const again = await supabase
          .from("nodi_provvigionali")
          .select(
            "id, parent_id, mandante_id, compagnia, nome, tipo, perc_nuova, perc_rinnovo, macro_area_standard, linea_standard, condizioni_matching, documento_id, regola_origine_id",
          )
          .eq("parent_id", parent.id)
          .ilike("nome", nome)
          .maybeSingle();
        if (again.data) {
          const existing = again.data as NodoRow;
          const list = byParent.get(parent.id) ?? [];
          if (!list.some((row) => row.id === existing.id)) {
            list.push(existing);
            byParent.set(parent.id, list);
          }
          return existing;
        }
      }
      console.error("assicuraStruttura ensure", inserted.error?.message);
      return null;
    }
    const created = inserted.data as NodoRow;
    creati += 1;
    const list = byParent.get(parent.id) ?? [];
    list.push(created);
    byParent.set(parent.id, list);
    byParent.set(created.id, byParent.get(created.id) ?? []);
    return created;
  }

  const compagnia = root.data as NodoRow;

  async function spostaSuLinea(child: NodoRow, macro: MacroAreaStandard, linea: string) {
    const area = await ensure(compagnia, macro, "area", macro, null);
    if (!area) return;
    const lineaId = normalizzaLineaId(linea) ?? linea;
    const ramo = await ensure(area, nomeDisplayLinea(lineaId), "ramo", macro, lineaId);
    if (!ramo || child.parent_id === ramo.id) return;
    const moved = await supabase
      .from("nodi_provvigionali")
      .update({
        parent_id: ramo.id,
        macro_area_standard: macro,
        linea_standard: lineaId,
        tipo: child.tipo === "variante" ? "variante" : "prodotto",
      })
      .eq("id", child.id)
      .eq("organizzazione_id", organizzazioneId);
    if (moved.error) return;
    const prevKey = child.parent_id ?? "root";
    byParent.set(
      prevKey,
      (byParent.get(prevKey) ?? []).filter((row) => row.id !== child.id),
    );
    const updated = {
      ...child,
      parent_id: ramo.id,
      macro_area_standard: macro,
      linea_standard: lineaId,
      tipo: child.tipo === "variante" ? "variante" : "prodotto",
    };
    const list = byParent.get(ramo.id) ?? [];
    list.push(updated);
    byParent.set(ramo.id, list);
  }

  function risolviLinea(child: NodoRow, macroHint?: string | null): { macro: MacroAreaStandard; linea: string } | null {
    if (child.macro_area_standard && child.linea_standard && eLineaDiMacro(child.macro_area_standard, child.linea_standard)) {
      const id = normalizzaLineaId(child.linea_standard) ?? child.linea_standard;
      return { macro: child.macro_area_standard as MacroAreaStandard, linea: id };
    }
    const classifica = classificaNomeProdotto(
      child.nome,
      child.linea_standard || child.macro_area_standard || macroHint || null,
    );
    if (!classifica) return null;
    return { macro: classifica.macroArea, linea: classifica.linea };
  }

  try {
    for (const macro of MACRO_AREE_SEED) {
      const area = await ensure(compagnia, macro, "area", macro, null);
      if (!area) continue;
      for (const linea of lineeDiMacroArea(macro)) {
        await ensure(area, linea.nome, "ramo", macro, linea.id);
      }

      // Prodotti ancora sotto la macro → linea L2.
      for (const child of [...(byParent.get(area.id) ?? [])]) {
        if (child.tipo === "ramo" || child.tipo === "area" || child.tipo === "compagnia") continue;
        const hit = risolviLinea(child, macro);
        if (!hit || hit.macro !== macro) continue;
        await spostaSuLinea(child, hit.macro, hit.linea);
      }
    }

    // Prodotti/rami spurii ancora direttamente sotto la compagnia.
    for (const child of [...(byParent.get(compagnia.id) ?? [])]) {
      if (child.tipo === "area" || child.tipo === "compagnia") continue;
      if (child.tipo === "ramo" && child.linea_standard && eMacroAreaStandard(child.macro_area_standard || "")) {
        continue;
      }
      const hit = risolviLinea(child);
      if (!hit) continue;
      await spostaSuLinea(child, hit.macro, hit.linea);
    }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Seed tassonomia non riuscito." };
  }

  return { ok: true, creati };
}

export async function caricaAlberoCompagnia(
  supabase: Supabase,
  organizzazioneId: string,
  compagniaId: string,
  opts?: { assicuraTassonomia?: boolean },
): Promise<{ ok: true; radice: NodoProvvigionaleAlbero } | { ok: false; error: string }> {
  if (opts?.assicuraTassonomia !== false) {
    const seeded = await assicuraStrutturaTassonomiaCompagnia(supabase, organizzazioneId, compagniaId);
    if (!seeded.ok) return seeded;
    // Prodotti creati sotto un'altra radice omonima (nome PDF ≠ scheda) → portali qui.
    await riagganciaFoglieACompagnia(supabase, organizzazioneId, compagniaId);
  }

  const albero = await caricaAlberoProvvigioni(supabase, organizzazioneId);
  if (!albero.ok) return albero;
  const radice = albero.radici.find((r) => r.id === compagniaId) ?? null;
  if (!radice) return { ok: false, error: "Compagnia non trovata nell'albero." };
  return { ok: true, radice };
}

/**
 * Sposta sotto questa radice tutte le foglie (prodotti/%) della stessa compagnia
 * che stanno su un altro albero o orfane. Risolve il caso scheda «SARA …» vs PDF «SARA».
 */
export async function riagganciaFoglieACompagnia(
  supabase: Supabase,
  organizzazioneId: string,
  compagniaId: string,
): Promise<{ ok: true; spostati: number } | { ok: false; error: string }> {
  const rootRes = await supabase
    .from("nodi_provvigionali")
    .select(
      "id, parent_id, mandante_id, compagnia, nome, tipo, perc_nuova, perc_rinnovo, macro_area_standard, linea_standard, condizioni_matching, documento_id, regola_origine_id",
    )
    .eq("id", compagniaId)
    .eq("organizzazione_id", organizzazioneId)
    .maybeSingle();
  if (rootRes.error || !rootRes.data || rootRes.data.tipo !== "compagnia") {
    return { ok: false, error: "Compagnia non trovata." };
  }
  const root = rootRes.data as NodoRow;
  const compagniaNome = String(root.compagnia || root.nome || "");

  const seeded = await assicuraStrutturaTassonomiaCompagnia(supabase, organizzazioneId, compagniaId);
  if (!seeded.ok) return seeded;

  const all = await supabase
    .from("nodi_provvigionali")
    .select(
      "id, parent_id, mandante_id, compagnia, nome, tipo, perc_nuova, perc_rinnovo, macro_area_standard, linea_standard, condizioni_matching, documento_id, regola_origine_id",
    )
    .eq("organizzazione_id", organizzazioneId);
  if (all.error) return { ok: false, error: all.error.message };

  const byId = new Map(((all.data ?? []) as NodoRow[]).map((r) => [r.id, r]));
  const byParent = new Map<string, NodoRow[]>();
  function rebuild() {
    byParent.clear();
    for (const row of byId.values()) {
      const key = row.parent_id ?? "root";
      const list = byParent.get(key) ?? [];
      list.push(row);
      byParent.set(key, list);
    }
  }
  rebuild();

  function sottoQuestaRadice(id: string): boolean {
    let cur = byId.get(id);
    let g = 0;
    while (cur && g++ < 40) {
      if (cur.id === root.id) return true;
      cur = cur.parent_id ? byId.get(cur.parent_id) : undefined;
    }
    return false;
  }

  async function ensure(
    parent: NodoRow,
    nome: string,
    tipo: "area" | "ramo",
    macro: string,
    linea: string | null,
  ): Promise<NodoRow> {
    const hit = (byParent.get(parent.id) ?? []).find((r) => {
      if (fold(r.nome) === fold(nome)) return true;
      if (tipo === "ramo" && linea && stessaLineaNodo(r, linea)) return true;
      return false;
    });
    if (hit) return hit;
    const inserted = await supabase
      .from("nodi_provvigionali")
      .insert({
        organizzazione_id: organizzazioneId,
        parent_id: parent.id,
        mandante_id: parent.mandante_id || root.mandante_id,
        compagnia: compagniaNome,
        nome,
        tipo,
        macro_area_standard: macro,
        linea_standard: linea,
      })
      .select(
        "id, parent_id, mandante_id, compagnia, nome, tipo, perc_nuova, perc_rinnovo, macro_area_standard, linea_standard, condizioni_matching, documento_id, regola_origine_id",
      )
      .single();
    if (inserted.error || !inserted.data) {
      if (inserted.error && /duplicate|unique/i.test(inserted.error.message)) {
        const again = await supabase
          .from("nodi_provvigionali")
          .select(
            "id, parent_id, mandante_id, compagnia, nome, tipo, perc_nuova, perc_rinnovo, macro_area_standard, linea_standard, condizioni_matching, documento_id, regola_origine_id",
          )
          .eq("parent_id", parent.id)
          .ilike("nome", nome)
          .maybeSingle();
        if (again.data) {
          const existing = again.data as NodoRow;
          byId.set(existing.id, existing);
          rebuild();
          return existing;
        }
      }
      throw new Error(inserted.error?.message || "Creazione contenitore non riuscita.");
    }
    const created = inserted.data as NodoRow;
    byId.set(created.id, created);
    rebuild();
    return created;
  }

  function radiceDi(id: string): NodoRow | null {
    let cur = byId.get(id);
    let g = 0;
    while (cur && g++ < 40) {
      if (cur.tipo === "compagnia" && !cur.parent_id) return cur;
      cur = cur.parent_id ? byId.get(cur.parent_id) : undefined;
    }
    return null;
  }

  function appartieneAQuestaScheda(row: NodoRow): boolean {
    if (root.mandante_id && row.mandante_id && root.mandante_id === row.mandante_id) return true;
    if (stessaCompagnia(String(row.compagnia || row.nome), compagniaNome)) return true;
    const altre = radiceDi(row.id);
    if (altre && altre.id !== root.id && stessaCompagnia(String(altre.compagnia || altre.nome), compagniaNome)) {
      return true;
    }
    return false;
  }

  const daClassificare: string[] = [];
  const candidati: NodoRow[] = [];
  for (const row of byId.values()) {
    if (row.id === root.id) continue;
    if (!appartieneAQuestaScheda(row)) continue;
    if (row.tipo === "compagnia" || row.tipo === "area") continue;
    const pTipo = row.parent_id ? byId.get(row.parent_id)?.tipo ?? null : null;
    if (row.tipo === "ramo" && pTipo === "area" && eLineaStandardQualunque(row.nome) && row.perc_nuova == null && row.perc_rinnovo == null) {
      continue;
    }
    const isFoglia =
      eFogliaProvvigionale(row, pTipo) ||
      row.tipo === "prodotto" ||
      row.tipo === "variante" ||
      row.tipo === "sottoramo";
    if (!isFoglia) continue;
    if (sottoQuestaRadice(row.id) && pTipo === "ramo") continue;
    candidati.push(row);
    if (!classificaNomeProdotto(row.nome, row.linea_standard || row.macro_area_standard)) {
      daClassificare.push(row.nome);
    }
  }

  const geminiMap = daClassificare.length
    ? await classificaProdottiGemini(daClassificare)
    : new Map<string, ClassificazioneProdotto>();

  const fallbackMacro = MACRO_AREE_SEED[0];
  const fallbackLineaId = lineeDiMacroArea(fallbackMacro)[0]?.id as LineaStandard;

  let spostati = 0;
  for (const child of candidati) {
    const local =
      classificaNomeProdotto(child.nome, child.linea_standard || child.macro_area_standard) ||
      geminiMap.get(foldNomeProdotto(child.nome)) ||
      geminiMap.get(child.nome.toLocaleUpperCase("it-IT")) ||
      (child.macro_area_standard &&
      eMacroAreaStandard(child.macro_area_standard) &&
      child.linea_standard &&
      eLineaDiMacro(child.macro_area_standard, child.linea_standard)
        ? {
            macroArea: child.macro_area_standard as MacroAreaStandard,
            linea: (normalizzaLineaId(child.linea_standard) ?? child.linea_standard) as LineaStandard,
          }
        : null) ||
      // Ultima spiaggia: resta visibile sotto una linea; l'utente può trascinarlo.
      { macroArea: fallbackMacro, linea: fallbackLineaId };

    const area = await ensure(root, local.macroArea, "area", local.macroArea, null);
    const ramo = await ensure(area, nomeDisplayLinea(local.linea), "ramo", local.macroArea, local.linea);
    if (child.parent_id === ramo.id && child.tipo === "prodotto") continue;

    const omonimo = (byParent.get(ramo.id) ?? []).find(
      (r) => r.id !== child.id && fold(r.nome) === fold(child.nome),
    );
    const tipoFoglia = child.tipo === "variante" ? "variante" : "prodotto";
    if (omonimo) {
      // Unisci sul prodotto già sotto questa linea.
      if (omonimo.perc_nuova == null && child.perc_nuova != null) {
        await supabase.from("nodi_provvigionali").update({ perc_nuova: child.perc_nuova }).eq("id", omonimo.id);
      }
      if (omonimo.perc_rinnovo == null && child.perc_rinnovo != null) {
        await supabase.from("nodi_provvigionali").update({ perc_rinnovo: child.perc_rinnovo }).eq("id", omonimo.id);
      }
      if (!sottoQuestaRadice(child.id) || child.parent_id !== ramo.id) {
        await supabase
          .from("nodi_provvigionali")
          .delete()
          .eq("id", child.id)
          .eq("organizzazione_id", organizzazioneId);
        byId.delete(child.id);
        spostati += 1;
        rebuild();
      }
      continue;
    }

    const moved = await supabase
      .from("nodi_provvigionali")
      .update({
        parent_id: ramo.id,
        compagnia: compagniaNome,
        mandante_id: root.mandante_id || child.mandante_id,
        macro_area_standard: local.macroArea,
        linea_standard: local.linea,
        tipo: tipoFoglia,
      })
      .eq("id", child.id)
      .eq("organizzazione_id", organizzazioneId);
    if (!moved.error) {
      byId.set(child.id, {
        ...child,
        parent_id: ramo.id,
        compagnia: compagniaNome,
        macro_area_standard: local.macroArea,
        linea_standard: local.linea,
        tipo: tipoFoglia,
      });
      spostati += 1;
      rebuild();
    }
  }

  return { ok: true, spostati };
}

export async function creaNodoProvvigionale(
  supabase: Supabase,
  organizzazioneId: string,
  input: NodoProvvigionaleInput & { parentId: string },
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const parent = await supabase
    .from("nodi_provvigionali")
    .select("id, compagnia, mandante_id, tipo")
    .eq("id", input.parentId)
    .eq("organizzazione_id", organizzazioneId)
    .maybeSingle();
  if (parent.error || !parent.data) return { ok: false, error: "Nodo padre non trovato." };
  if (!input.nome.trim()) return { ok: false, error: "Indica il nome del sottoramo." };
  if (!isNodoProvvigionaleTipo(input.tipo) || input.tipo === "compagnia") {
    return { ok: false, error: "Tipo nodo non valido." };
  }

  const inserted = await supabase
    .from("nodi_provvigionali")
    .insert({
      organizzazione_id: organizzazioneId,
      parent_id: input.parentId,
      mandante_id: parent.data.mandante_id,
      compagnia: parent.data.compagnia,
      nome: input.nome.trim(),
      tipo: input.tipo,
      perc_nuova: input.percNuova ?? null,
      perc_rinnovo: input.percRinnovo ?? null,
      macro_area_standard: input.macroAreaStandard || null,
      linea_standard: normalizzaLineaId(input.lineaStandard) || input.lineaStandard || null,
      condizioni_matching: input.condizioniMatching || null,
      etichetta_originale: input.etichettaOriginale ?? null,
      base_calcolo: input.baseCalcolo ?? "non_specificato",
      stato_valore: input.statoValore ?? "percentuale",
      valore_testuale: input.valoreTestuale ?? null,
      ricorrente: input.ricorrente ?? false,
      condizioni: input.condizioni ?? null,
      citazione: input.citazione ?? null,
      pagina: input.pagina ?? null,
      confidenza: input.confidenza ?? null,
      da_verificare: input.daVerificare ?? false,
      classificato_manualmente: input.classificatoManualmente ?? false,
      linea_originale_ai: input.lineaOriginaleAi ?? null,
    })
    .select("id")
    .single();
  if (inserted.error || !inserted.data) {
    if (inserted.error && /duplicate|unique/i.test(inserted.error.message)) {
      return { ok: false, error: "Esiste già un ramo con questo nome sotto lo stesso padre." };
    }
    return { ok: false, error: inserted.error?.message || "Creazione non riuscita." };
  }
  return { ok: true, id: inserted.data.id as string };
}

export async function aggiornaNodoProvvigionale(
  supabase: Supabase,
  organizzazioneId: string,
  id: string,
  patch: Partial<{
    nome: string;
    tipo: NodoProvvigionaleTipo;
    percNuova: number | null;
    percRinnovo: number | null;
    macroAreaStandard: string | null;
    lineaStandard: string | null;
    condizioniMatching: string | null;
  }>,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const payload: Record<string, unknown> = {};
  if (patch.nome != null) payload.nome = patch.nome.trim();
  if (patch.tipo != null && patch.tipo !== "compagnia") payload.tipo = patch.tipo;
  if ("percNuova" in patch) payload.perc_nuova = patch.percNuova;
  if ("percRinnovo" in patch) payload.perc_rinnovo = patch.percRinnovo;
  if ("macroAreaStandard" in patch) payload.macro_area_standard = patch.macroAreaStandard || null;
  if ("lineaStandard" in patch) {
    payload.linea_standard = normalizzaLineaId(patch.lineaStandard) || patch.lineaStandard || null;
  }
  if ("condizioniMatching" in patch) payload.condizioni_matching = patch.condizioniMatching || null;
  if (!Object.keys(payload).length) return { ok: true };

  const updated = await supabase
    .from("nodi_provvigionali")
    .update(payload)
    .eq("id", id)
    .eq("organizzazione_id", organizzazioneId);
  if (updated.error) {
    if (/duplicate|unique/i.test(updated.error.message)) {
      return { ok: false, error: "Esiste già un ramo con questo nome sotto lo stesso padre." };
    }
    return { ok: false, error: updated.error.message };
  }
  return { ok: true };
}

export async function spostaNodoProvvigionale(
  supabase: Supabase,
  organizzazioneId: string,
  id: string,
  nuovoParentId: string,
): Promise<{ ok: true; destinazioneId: string } | { ok: false; error: string }> {
  if (id === nuovoParentId) return { ok: false, error: "Il nodo non può essere padre di se stesso." };

  const nodi = await supabase
    .from("nodi_provvigionali")
    .select(
      "id, parent_id, compagnia, nome, tipo, macro_area_standard, linea_standard, linea_originale_ai, da_verificare, classificato_manualmente",
    )
    .eq("organizzazione_id", organizzazioneId);
  if (nodi.error) return { ok: false, error: nodi.error.message };

  const byId = new Map((nodi.data ?? []).map((row) => [String(row.id), row]));
  const node = byId.get(id);
  const parent = byId.get(nuovoParentId);
  if (!node) return { ok: false, error: "Nodo non trovato." };
  if (!parent) return { ok: false, error: "Nuovo padre non trovato." };
  if (node.tipo === "compagnia") return { ok: false, error: "La radice compagnia non si sposta." };
  if (fold(String(node.compagnia ?? "")) !== fold(String(parent.compagnia ?? ""))) {
    return { ok: false, error: "Puoi spostare solo sotto un ramo della stessa compagnia." };
  }

  // Solo prodotti/varianti/sottorami si staccano e si riagganciano (correzione manuale Gemini).
  if (node.tipo === "area" || node.tipo === "ramo") {
    return { ok: false, error: "Le macro-aree e le linee fisse non si spostano. Sposta il singolo prodotto." };
  }

  // Impedisce cicli: il nuovo padre non può essere un discendente.
  let walkPadre: string | null = nuovoParentId;
  while (walkPadre) {
    if (walkPadre === id) return { ok: false, error: "Spostamento non valido: creerebbe un ciclo." };
    walkPadre = (byId.get(walkPadre)?.parent_id as string | null) ?? null;
  }

  // Destinazione: linea (ramo) o macro (area) → se area, materializza/risolve una linea interna.
  let destinazioneId = nuovoParentId;
  let macro: string | null = (parent.macro_area_standard as string | null) || null;
  let linea: string | null = (parent.linea_standard as string | null) || null;

  if (parent.tipo === "area") {
    macro = macro || String(parent.nome);
    const linee = (nodi.data ?? []).filter(
      (row) => String(row.parent_id) === parent.id && row.tipo === "ramo",
    );
    const preferita =
      linee.find((l) => stessaLineaNodo(l, String(node.linea_standard ?? ""))) || linee[0];
    if (preferita) {
      destinazioneId = String(preferita.id);
      linea =
        normalizzaLineaId(String(preferita.linea_standard ?? "")) ||
        normalizzaLineaId(String(preferita.nome ?? "")) ||
        String(preferita.linea_standard ?? preferita.nome);
      macro = (preferita.macro_area_standard as string | null) || macro;
    } else if (eMacroAreaStandard(macro)) {
      // Materializza le linee della macro se l'area non ha ancora rami.
      let compagniaId = String(parent.id);
      let walk: (typeof parent) | undefined = parent;
      while (walk?.parent_id) {
        const p = byId.get(String(walk.parent_id));
        if (!p) break;
        if (p.tipo === "compagnia") {
          compagniaId = String(p.id);
          break;
        }
        walk = p;
      }
      const seeded = await assicuraStrutturaTassonomiaCompagnia(supabase, organizzazioneId, compagniaId);
      if (!seeded.ok) return seeded;
      const reload = await supabase
        .from("nodi_provvigionali")
        .select("id, parent_id, nome, tipo, macro_area_standard, linea_standard")
        .eq("organizzazione_id", organizzazioneId)
        .eq("parent_id", parent.id)
        .eq("tipo", "ramo");
      const first = (reload.data ?? [])[0];
      if (!first) return { ok: false, error: "Nessuna linea disponibile sotto questa macro-area." };
      destinazioneId = String(first.id);
      linea =
        normalizzaLineaId(String(first.linea_standard ?? "")) ||
        normalizzaLineaId(String(first.nome ?? "")) ||
        String(first.linea_standard ?? first.nome);
    }
  } else if (parent.tipo === "ramo") {
    linea =
      normalizzaLineaId(String(parent.linea_standard ?? "")) ||
      normalizzaLineaId(String(parent.nome ?? "")) ||
      String(parent.linea_standard ?? parent.nome);
    if (!macro) {
      const area = parent.parent_id ? byId.get(String(parent.parent_id)) : null;
      macro = (area?.macro_area_standard as string | null) || (area ? String(area.nome) : null);
    }
  } else {
    return { ok: false, error: "Destinazione non valida: scegli una Linea Prodotto (o una Macro-area)." };
  }

  const lineaId = normalizzaLineaId(linea) || linea;
  if (lineaId) linea = lineaId;

  const conflict = (nodi.data ?? []).find(
    (row) =>
      String(row.parent_id) === destinazioneId &&
      String(row.id) !== id &&
      fold(String(row.nome ?? "")) === fold(String(node.nome ?? "")),
  );
  if (conflict) {
    return { ok: false, error: "Sotto la linea di destinazione esiste già un prodotto con lo stesso nome." };
  }

  const vecchiaLinea =
    (node.linea_standard as string | null) ||
    null;
  const lineaOriginaleAi =
    (node.linea_originale_ai as string | null)?.trim() ||
    vecchiaLinea ||
    null;

  const updated = await supabase
    .from("nodi_provvigionali")
    .update({
      parent_id: destinazioneId,
      macro_area_standard: macro,
      linea_standard: linea,
      classificato_manualmente: true,
      da_verificare: false,
      linea_originale_ai: lineaOriginaleAi,
    })
    .eq("id", id)
    .eq("organizzazione_id", organizzazioneId);
  if (updated.error) return { ok: false, error: updated.error.message };

  // Propaga macro/linea ai discendenti (condizioni/varianti restano sotto il prodotto).
  const discendenti: string[] = [];
  const stack = [id];
  while (stack.length) {
    const cur = stack.pop()!;
    for (const row of nodi.data ?? []) {
      if (String(row.parent_id) === cur && String(row.id) !== id) {
        discendenti.push(String(row.id));
        stack.push(String(row.id));
      }
    }
  }
  if (discendenti.length) {
    const prop = await supabase
      .from("nodi_provvigionali")
      .update({
        macro_area_standard: macro,
        linea_standard: linea,
      })
      .in("id", discendenti)
      .eq("organizzazione_id", organizzazioneId);
    if (prop.error) return { ok: false, error: prop.error.message };
  }

  return { ok: true, destinazioneId };
}

/**
 * Riordina foglie piatte sotto Compagnia → Macro-area → Linea,
 * classifica i residui con Gemini e deduplica prodotti omonimi nella stessa compagnia.
 */
export async function autoRaggruppaAlberoPerAree(
  supabase: Supabase,
  organizzazioneId: string,
): Promise<
  | { ok: true; spostati: number; creati: number; eliminati: number; deduplicati: number; message: string }
  | { ok: false; error: string }
> {
  const nodi = await supabase
    .from("nodi_provvigionali")
    .select(
      "id, parent_id, mandante_id, compagnia, nome, tipo, perc_nuova, perc_rinnovo, macro_area_standard, linea_standard, condizioni_matching, documento_id, regola_origine_id",
    )
    .eq("organizzazione_id", organizzazioneId);
  if (nodi.error) {
    if (/nodi_provvigionali|schema cache|does not exist/i.test(nodi.error.message)) {
      return { ok: false, error: SQL_NODI };
    }
    return { ok: false, error: nodi.error.message };
  }

  const byId = new Map(((nodi.data ?? []) as NodoRow[]).map((row) => [row.id, row]));
  const byParent = new Map<string, NodoRow[]>();

  function rebuildParents() {
    byParent.clear();
    for (const row of byId.values()) {
      const key = row.parent_id ?? "root";
      const list = byParent.get(key) ?? [];
      list.push(row);
      byParent.set(key, list);
    }
  }
  rebuildParents();

  function depthOf(id: string): number {
    let d = 0;
    let cur = byId.get(id);
    while (cur?.parent_id) {
      d += 1;
      cur = byId.get(cur.parent_id);
      if (d > 30) break;
    }
    return d;
  }

  function parentTipo(id: string | null): string | null {
    if (!id) return null;
    return byId.get(id)?.tipo ?? null;
  }

  function lookupClassifica(nome: string, geminiMap: Map<string, ClassificazioneProdotto>, hint?: string | null) {
    return (
      classificaNomeProdotto(nome, hint) ||
      geminiMap.get(foldNomeProdotto(nome)) ||
      geminiMap.get(nome.toLocaleUpperCase("it-IT")) ||
      null
    );
  }

  const roots = () => [...byId.values()].filter((row) => row.tipo === "compagnia" && !row.parent_id);
  let spostati = 0;
  let creati = 0;
  let eliminati = 0;
  let deduplicati = 0;

  // Candidati = qualsiasi foglia non ancora sotto una Linea L2 standard come prodotto.
  const daClassificare: string[] = [];
  const candidatiIds: string[] = [];
  for (const row of byId.values()) {
    if (row.tipo === "compagnia" || row.tipo === "area") continue;
    if (!eFogliaProvvigionale(row, parentTipo(row.parent_id))) continue;
    const pTipo = parentTipo(row.parent_id);
    const sottoLineaOk =
      pTipo === "ramo" &&
      (row.tipo === "prodotto" || row.tipo === "variante" || row.tipo === "sottoramo") &&
      row.macro_area_standard &&
      row.linea_standard &&
      eLineaDiMacro(row.macro_area_standard, row.linea_standard);
    if (sottoLineaOk) continue;
    candidatiIds.push(row.id);
    if (!classificaNomeProdotto(row.nome, row.linea_standard || row.macro_area_standard)) {
      daClassificare.push(row.nome);
    }
  }

  const geminiMap = daClassificare.length
    ? await classificaProdottiGemini(daClassificare)
    : new Map<string, ClassificazioneProdotto>();

  async function ensureChild(
    parent: NodoRow,
    nome: string,
    tipo: "area" | "ramo",
    macro: string,
    linea: string | null,
  ): Promise<NodoRow> {
    const siblings = byParent.get(parent.id) ?? [];
    const hit = siblings.find((row) => {
      if (fold(row.nome) === fold(nome)) return true;
      if (tipo === "ramo" && linea && stessaLineaNodo(row, linea)) return true;
      return false;
    });
    if (hit) return hit;
    const inserted = await supabase
      .from("nodi_provvigionali")
      .insert({
        organizzazione_id: organizzazioneId,
        parent_id: parent.id,
        mandante_id: parent.mandante_id,
        compagnia: parent.compagnia,
        nome,
        tipo,
        macro_area_standard: macro,
        linea_standard: linea,
      })
      .select(
        "id, parent_id, mandante_id, compagnia, nome, tipo, perc_nuova, perc_rinnovo, macro_area_standard, linea_standard, condizioni_matching, documento_id, regola_origine_id",
      )
      .single();
    if (inserted.error || !inserted.data) {
      if (inserted.error && /duplicate|unique/i.test(inserted.error.message)) {
        const again = await supabase
          .from("nodi_provvigionali")
          .select(
            "id, parent_id, mandante_id, compagnia, nome, tipo, perc_nuova, perc_rinnovo, macro_area_standard, linea_standard, condizioni_matching, documento_id, regola_origine_id",
          )
          .eq("parent_id", parent.id)
          .ilike("nome", nome)
          .maybeSingle();
        if (again.data) {
          const existing = again.data as NodoRow;
          byId.set(existing.id, existing);
          rebuildParents();
          return existing;
        }
      }
      throw new Error(inserted.error?.message || "Creazione contenitore non riuscita.");
    }
    const created = inserted.data as NodoRow;
    creati += 1;
    byId.set(created.id, created);
    rebuildParents();
    return created;
  }

  async function mergeInto(keep: NodoRow, drop: NodoRow) {
    // Sposta figli del doppione sul nodo mantenuto.
    const kids = [...(byParent.get(drop.id) ?? [])];
    for (const kid of kids) {
      const conflict = (byParent.get(keep.id) ?? []).find(
        (row) => row.id !== kid.id && fold(row.nome) === fold(kid.nome),
      );
      if (conflict) {
        await mergeInto(conflict, kid);
        continue;
      }
      await supabase
        .from("nodi_provvigionali")
        .update({ parent_id: keep.id })
        .eq("id", kid.id)
        .eq("organizzazione_id", organizzazioneId);
      byId.set(kid.id, { ...kid, parent_id: keep.id });
    }

    // Riassegna polizze dal doppione al nodo mantenuto.
    await supabase
      .from("polizze")
      .update({ nodo_provvigionale_id: keep.id })
      .eq("organizzazione_id", organizzazioneId)
      .eq("nodo_provvigionale_id", drop.id);

    // Completa % / tassonomia mancanti sul keep.
    const patch: Record<string, unknown> = {};
    if (keep.perc_nuova == null && drop.perc_nuova != null) patch.perc_nuova = drop.perc_nuova;
    if (keep.perc_rinnovo == null && drop.perc_rinnovo != null) patch.perc_rinnovo = drop.perc_rinnovo;
    if (!keep.macro_area_standard && drop.macro_area_standard) patch.macro_area_standard = drop.macro_area_standard;
    if (!keep.linea_standard && drop.linea_standard) patch.linea_standard = drop.linea_standard;
    if (!keep.condizioni_matching && drop.condizioni_matching) patch.condizioni_matching = drop.condizioni_matching;
    if (Object.keys(patch).length) {
      await supabase.from("nodi_provvigionali").update(patch).eq("id", keep.id);
      byId.set(keep.id, { ...keep, ...patch } as NodoRow);
    }

    const del = await supabase
      .from("nodi_provvigionali")
      .delete()
      .eq("id", drop.id)
      .eq("organizzazione_id", organizzazioneId);
    if (!del.error) {
      byId.delete(drop.id);
      deduplicati += 1;
      rebuildParents();
    }
  }

  function specificita(row: NodoRow): number {
    let score = depthOf(row.id) * 10;
    if (row.linea_standard) score += 5;
    if (row.macro_area_standard) score += 2;
    if (parentTipo(row.parent_id) === "ramo") score += 8;
    if (parentTipo(row.parent_id) === "area") score += 3;
    if (row.tipo === "variante") score += 1;
    return score;
  }

  // 1) Classifica e sposta candidati sotto Macro → Linea.
  for (const id of candidatiIds) {
    const child = byId.get(id);
    if (!child) continue;
    const root =
      roots().find((r) => fold(r.compagnia) === fold(child.compagnia)) ||
      (() => {
        let cur: NodoRow | undefined = child;
        while (cur?.parent_id) cur = byId.get(cur.parent_id);
        return cur?.tipo === "compagnia" ? cur : undefined;
      })();
    if (!root) continue;

    const local = lookupClassifica(child.nome, geminiMap, child.linea_standard || child.macro_area_standard);
    if (!local) continue;

    const area = await ensureChild(root, local.macroArea, "area", local.macroArea, null);
    const ramo = await ensureChild(
      area,
      nomeDisplayLinea(local.linea),
      "ramo",
      local.macroArea,
      local.linea,
    );
    const tipoFoglia: NodoProvvigionaleTipo =
      child.tipo === "variante" ? "variante" : "prodotto";

    // Se sotto il ramo c'è già un omonimo, unisci lì.
    const omonimo = (byParent.get(ramo.id) ?? []).find(
      (row) => row.id !== child.id && fold(row.nome) === fold(child.nome),
    );
    if (omonimo) {
      await mergeInto(omonimo, {
        ...child,
        macro_area_standard: local.macroArea,
        linea_standard: local.linea,
        tipo: tipoFoglia,
      });
      continue;
    }

    if (child.parent_id === ramo.id) {
      await supabase
        .from("nodi_provvigionali")
        .update({
          macro_area_standard: local.macroArea,
          linea_standard: local.linea,
          tipo: tipoFoglia,
        })
        .eq("id", child.id);
      byId.set(child.id, {
        ...child,
        macro_area_standard: local.macroArea,
        linea_standard: local.linea,
        tipo: tipoFoglia,
      });
      spostati += 1;
      continue;
    }

    const moved = await supabase
      .from("nodi_provvigionali")
      .update({
        parent_id: ramo.id,
        macro_area_standard: local.macroArea,
        linea_standard: local.linea,
        tipo: tipoFoglia,
      })
      .eq("id", child.id)
      .eq("organizzazione_id", organizzazioneId);
    if (!moved.error) {
      spostati += 1;
      byId.set(child.id, {
        ...child,
        parent_id: ramo.id,
        macro_area_standard: local.macroArea,
        linea_standard: local.linea,
        tipo: tipoFoglia,
      });
      rebuildParents();
    }
  }

  // 2) Deduplica prodotti omonimi nella stessa compagnia (mantieni il più specifico).
  const gruppi = new Map<string, NodoRow[]>();
  for (const row of byId.values()) {
    if (row.tipo !== "prodotto" && row.tipo !== "variante" && row.tipo !== "sottoramo") continue;
    const key = `${fold(row.compagnia)}::${foldNomeProdotto(row.nome)}`;
    const list = gruppi.get(key) ?? [];
    list.push(row);
    gruppi.set(key, list);
  }
  for (const list of gruppi.values()) {
    if (list.length < 2) continue;
    const ranked = [...list].sort((a, b) => specificita(b) - specificita(a));
    const keep = ranked[0];
    for (const drop of ranked.slice(1)) {
      if (!byId.has(drop.id) || !byId.has(keep.id)) continue;
      await mergeInto(byId.get(keep.id)!, byId.get(drop.id)!);
    }
  }

  // 3) Elimina solo contenitori custom vuoti — mai le macro/linee della tassonomia fissa.
  const counts = await supabase
    .from("polizze")
    .select("nodo_provvigionale_id")
    .eq("organizzazione_id", organizzazioneId)
    .not("nodo_provvigionale_id", "is", null);
  const polizze = new Set<string>();
  if (!counts.error) {
    for (const row of counts.data ?? []) {
      if (row.nodo_provvigionale_id) polizze.add(String(row.nodo_provvigionale_id));
    }
  }

  rebuildParents();
  for (const box of [...byId.values()].filter((row) => row.tipo === "area" || row.tipo === "ramo")) {
    if (eContenitoreTassonomiaFissa(box)) continue;
    const kids = byParent.get(box.id) ?? [];
    if (kids.length > 0 || polizze.has(box.id)) continue;
    const del = await supabase
      .from("nodi_provvigionali")
      .delete()
      .eq("id", box.id)
      .eq("organizzazione_id", organizzazioneId);
    if (!del.error) {
      eliminati += 1;
      byId.delete(box.id);
      rebuildParents();
    }
  }

  // 4) Ripristina Macro → Linee standard sotto ogni compagnia (postazioni fisse per DnD).
  for (const root of roots()) {
    const seeded = await assicuraStrutturaTassonomiaCompagnia(supabase, organizzazioneId, root.id);
    if (seeded.ok) creati += seeded.creati;
  }

  return {
    ok: true,
    spostati,
    creati,
    eliminati,
    deduplicati,
    message: `Auto-raggruppamento: ${spostati} spostati, ${creati} contenitori, ${deduplicati} duplicati uniti, ${eliminati} vuoti eliminati.`,
  };
}

/** Macro-area o linea prodotto della tassonomia standard: non va mai eliminata se vuota. */
function eContenitoreTassonomiaFissa(row: NodoRow): boolean {
  if (row.tipo === "area") {
    return eMacroAreaStandard(row.macro_area_standard || row.nome);
  }
  if (row.tipo === "ramo") {
    const linea = row.linea_standard || row.nome;
    const hit = getLineaByNomeOrId(linea) || getLineaByNomeOrId(row.nome);
    if (!hit) return false;
    if (row.macro_area_standard && hit.macro !== row.macro_area_standard) {
      // Macro discordante ma linea riconosciuta: resta contenitore fisso.
    }
    return true;
  }
  return false;
}

/**
 * Cancella l'intero albero di una compagnia (tutti i nodi con quella compagnia),
 * stacca le polizze e rimuove le regole piatte omonime.
 */
export async function eliminaAlberoCompagnia(
  supabase: Supabase,
  organizzazioneId: string,
  compagniaPattern: string,
): Promise<{ ok: true; eliminati: number; message: string } | { ok: false; error: string }> {
  const pattern = compagniaPattern.trim();
  if (!pattern) return { ok: false, error: "Indica la compagnia da eliminare." };

  const nodi = await supabase
    .from("nodi_provvigionali")
    .select("id, compagnia, nome, tipo")
    .eq("organizzazione_id", organizzazioneId)
    .ilike("compagnia", `%${pattern}%`);
  if (nodi.error) {
    if (/nodi_provvigionali|schema cache|does not exist/i.test(nodi.error.message)) {
      return { ok: false, error: SQL_NODI };
    }
    return { ok: false, error: nodi.error.message };
  }

  const ids = (nodi.data ?? []).map((row) => String(row.id));
  if (!ids.length) {
    return { ok: true, eliminati: 0, message: `Nessun nodo trovato per «${pattern}».` };
  }

  // Stacca polizze collegate.
  await supabase
    .from("polizze")
    .update({ nodo_provvigionale_id: null })
    .eq("organizzazione_id", organizzazioneId)
    .in("nodo_provvigionale_id", ids);

  const deleted = await supabase
    .from("nodi_provvigionali")
    .delete()
    .eq("organizzazione_id", organizzazioneId)
    .in("id", ids);
  if (deleted.error) return { ok: false, error: deleted.error.message };

  // Solo mandato diretto: non toccare collaborazioni/subagenti.
  let delRegole = supabase
    .from("regole_provvigionali")
    .delete()
    .eq("organizzazione_id", organizzazioneId)
    .ilike("compagnia", `%${pattern}%`)
    .eq("intermediario", "");
  // Se colonna ambito presente (v26), restringi ulteriormente.
  delRegole = delRegole.eq("ambito", "mandato_diretto");
  await delRegole;

  return {
    ok: true,
    eliminati: ids.length,
    message: `Eliminati ${ids.length} nodi per «${pattern}» (solo mandato diretto).`,
  };
}

/** Elimina regole di un ambito specifico (test errati / ri-import pulito). */
export async function eliminaRegoleAmbito(
  supabase: Supabase,
  organizzazioneId: string,
  input: {
    ambito: import("@/lib/anagrafiche-soggetto-shared").AmbitoProvvigioni;
    compagnia?: string | null;
    intermediario?: string | null;
    collaboratoreId?: string | null;
    ancheNodiCompagnia?: boolean;
  },
): Promise<{ ok: true; eliminati: number; message: string } | { ok: false; error: string }> {
  let q = supabase
    .from("regole_provvigionali")
    .delete({ count: "exact" })
    .eq("organizzazione_id", organizzazioneId)
    .eq("ambito", input.ambito);
  if (input.compagnia?.trim()) q = q.ilike("compagnia", input.compagnia.trim());
  if (input.ambito === "collaborazione" && input.intermediario?.trim()) {
    q = q.eq("intermediario", input.intermediario.trim());
  }
  if (input.ambito === "subagente" && input.collaboratoreId?.trim()) {
    q = q.eq("collaboratore_id", input.collaboratoreId.trim());
  }
  if (input.ambito === "mandato_diretto") {
    q = q.eq("intermediario", "");
  }
  const deleted = await q;
  if (deleted.error) {
    if (/ambito|schema cache/i.test(deleted.error.message)) {
      return { ok: false, error: "Esegui supabase_migration_v26_ambiti_provvigioni.sql." };
    }
    return { ok: false, error: deleted.error.message };
  }
  const n = deleted.count ?? 0;

  if (input.ancheNodiCompagnia && input.ambito === "mandato_diretto" && input.compagnia?.trim()) {
    await eliminaAlberoCompagnia(supabase, organizzazioneId, input.compagnia.trim());
  }

  return {
    ok: true,
    eliminati: n,
    message: n ? `Rimosse ${n} voci (${input.ambito}).` : "Nessuna voce da rimuovere.",
  };
}

/**
 * Importa prodotti+aliquote dalle regole piatte della compagnia, li aggancia
 * sotto Macro → Linea e riallinea le % sui nodi prodotto.
 */
export async function collegaProdottiCompagnia(
  supabase: Supabase,
  organizzazioneId: string,
  compagniaId: string,
): Promise<{ ok: true; creati: number; aggiornati: number; conAliquota: number; message: string } | { ok: false; error: string }> {
  const root = await supabase
    .from("nodi_provvigionali")
    .select("id, compagnia, nome, tipo, mandante_id")
    .eq("id", compagniaId)
    .eq("organizzazione_id", organizzazioneId)
    .maybeSingle();
  if (root.error || !root.data || root.data.tipo !== "compagnia") {
    return { ok: false, error: "Compagnia non trovata." };
  }

  const compagniaNome = String(root.data.compagnia || root.data.nome || "").trim();
  let creati = 0;
  let aggiornati = 0;

  const regole = await supabase
    .from("regole_provvigionali")
    .select("compagnia, prodotto, ramo_prodotto, percentuale, percentuale_accessorie, intermediario")
    .eq("organizzazione_id", organizzazioneId);
  if (regole.error) {
    return { ok: false, error: regole.error.message };
  }

  const aliquote: Array<{
    prodotto: string;
    percentualeNuova: number;
    percentualeRinnovo: number;
    ramo?: string;
  }> = [];
  for (const row of regole.data ?? []) {
    if (!eRegolaMandatoDiretto(row.intermediario)) continue;
    if (!stessaCompagnia(String(row.compagnia ?? ""), compagniaNome)) continue;
    const prodotto = String(row.prodotto ?? "").trim();
    if (!prodotto) continue;
    const n = Number(row.percentuale);
    const r = Number(row.percentuale_accessorie);
    if (!Number.isFinite(n) && !Number.isFinite(r)) continue;
    aliquote.push({
      prodotto,
      percentualeNuova: Number.isFinite(n) ? n : 0,
      percentualeRinnovo: Number.isFinite(r) ? r : Number.isFinite(n) ? n : 0,
      ramo: String(row.ramo_prodotto ?? "").trim() || undefined,
    });
  }

  if (aliquote.length) {
    const grezzo = alberoDaAliquotePiatte(compagniaNome, aliquote);
    const lettura = {
      ...grezzo,
      children: await ricalibraAlberoSuTassonomia(grezzo.children),
    };
    const merged = await mergeAlberoMandato(supabase, {
      organizzazioneId,
      lettura,
      mandanteId: (root.data.mandante_id as string | null) || null,
    });
    if (!merged.ok) return merged;
    creati += merged.creati;
    aggiornati += merged.aggiornati;
  }

  const seeded = await assicuraStrutturaTassonomiaCompagnia(supabase, organizzazioneId, compagniaId);
  if (!seeded.ok) return seeded;
  creati += seeded.creati;

  // Riallinea % da regole su prodotti già presenti (anche se merge non ha sovrascritto).
  const sync = await sincronizzaPercDaRegole(supabase, organizzazioneId, compagniaNome, aliquote);
  aggiornati += sync.aggiornati;

  const raggruppa = await autoRaggruppaAlberoPerAree(supabase, organizzazioneId);
  if (raggruppa.ok) {
    creati += raggruppa.creati;
    aggiornati += raggruppa.spostati;
  }

  const riagganciati = await riagganciaFoglieACompagnia(supabase, organizzazioneId, compagniaId);
  if (riagganciati.ok) aggiornati += riagganciati.spostati;

  // Conta solo foglie SOTTO questa radice (non altre compagnie omonime).
  const albero = await caricaAlberoProvvigioni(supabase, organizzazioneId);
  let foglie = 0;
  let sottoLinea = 0;
  let conAliquota = 0;
  if (albero.ok) {
    const radice = albero.radici.find((r) => r.id === compagniaId);
    if (radice) {
      const flat = (function walk(n: NodoProvvigionaleAlbero): NodoProvvigionaleAlbero[] {
        return [n, ...n.children.flatMap(walk)];
      })(radice);
      const prodotti = flat.filter(
        (n) => n.tipo === "prodotto" || n.tipo === "variante" || n.tipo === "sottoramo",
      );
      foglie = prodotti.length;
      sottoLinea = prodotti.filter((n) => {
        const p = flat.find((x) => x.id === n.parentId);
        return p?.tipo === "ramo";
      }).length;
      conAliquota = prodotti.filter((n) => n.percNuova != null || n.percRinnovo != null).length;
    }
  }

  return {
    ok: true,
    creati,
    aggiornati,
    conAliquota,
    message: aliquote.length
      ? `Regole ${aliquote.length} → prodotti sotto questa compagnia ${foglie} (sotto linea ${sottoLinea}, con % ${conAliquota})${riagganciati.ok && riagganciati.spostati ? `, riagganciati ${riagganciati.spostati}` : ""}. +${creati} creati, ${aggiornati} aggiornati.`
      : `Nessuna regola mandato per «${compagniaNome}». Prodotti sotto questa compagnia: ${foglie}.`,
  };
}

async function sincronizzaPercDaRegole(
  supabase: Supabase,
  organizzazioneId: string,
  compagniaNome: string,
  aliquote: Array<{ prodotto: string; percentualeNuova: number; percentualeRinnovo: number }>,
): Promise<{ aggiornati: number }> {
  if (!aliquote.length) return { aggiornati: 0 };
  const byNome = new Map<string, { n: number; r: number }>();
  for (const a of aliquote) {
    byNome.set(foldNomeProdotto(a.prodotto), {
      n: a.percentualeNuova,
      r: a.percentualeRinnovo,
    });
  }

  const nodi = await supabase
    .from("nodi_provvigionali")
    .select("id, nome, perc_nuova, perc_rinnovo, tipo")
    .eq("organizzazione_id", organizzazioneId)
    .ilike("compagnia", compagniaNome)
    .in("tipo", ["prodotto", "variante", "sottoramo"]);
  if (nodi.error || !nodi.data?.length) return { aggiornati: 0 };

  let aggiornati = 0;
  for (const row of nodi.data) {
    const hit = byNome.get(foldNomeProdotto(String(row.nome)));
    if (!hit) continue;
    if (Number(row.perc_nuova) === hit.n && Number(row.perc_rinnovo) === hit.r) continue;
    const updated = await supabase
      .from("nodi_provvigionali")
      .update({ perc_nuova: hit.n, perc_rinnovo: hit.r })
      .eq("id", row.id)
      .eq("organizzazione_id", organizzazioneId);
    if (!updated.error) aggiornati += 1;
  }
  return { aggiornati };
}

/** Crea (se manca) la radice compagnia e le 6 macro-aree, restituisce l'id radice. */
export async function assicuraRadiceCompagnia(
  supabase: Supabase,
  organizzazioneId: string,
  input: { nome: string; mandanteId?: string | null },
): Promise<{ ok: true; id: string; creati: number } | { ok: false; error: string }> {
  const nome = input.nome.trim();
  if (!nome) return { ok: false, error: "Manca il nome compagnia." };

  const existing = await supabase
    .from("nodi_provvigionali")
    .select("id")
    .eq("organizzazione_id", organizzazioneId)
    .eq("tipo", "compagnia")
    .is("parent_id", null)
    .ilike("nome", nome)
    .maybeSingle();
  if (existing.error && /nodi_provvigionali|schema cache|does not exist/i.test(existing.error.message)) {
    return { ok: false, error: SQL_NODI };
  }

  let id = existing.data?.id as string | undefined;
  let creati = 0;
  if (!id) {
    const inserted = await supabase
      .from("nodi_provvigionali")
      .insert({
        organizzazione_id: organizzazioneId,
        parent_id: null,
        mandante_id: input.mandanteId || null,
        compagnia: nome,
        nome,
        tipo: "compagnia",
      })
      .select("id")
      .single();
    if (inserted.error || !inserted.data) {
      return { ok: false, error: inserted.error?.message || "Creazione compagnia non riuscita." };
    }
    id = String(inserted.data.id);
    creati += 1;
  } else if (input.mandanteId) {
    await supabase
      .from("nodi_provvigionali")
      .update({ mandante_id: input.mandanteId })
      .eq("id", id)
      .is("mandante_id", null);
  }

  const seeded = await assicuraStrutturaTassonomiaCompagnia(supabase, organizzazioneId, id);
  if (!seeded.ok) return seeded;
  return { ok: true, id, creati: creati + seeded.creati };
}

export async function eliminaNodoProvvigionale(
  supabase: Supabase,
  organizzazioneId: string,
  id: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const node = await supabase
    .from("nodi_provvigionali")
    .select("id, tipo")
    .eq("id", id)
    .eq("organizzazione_id", organizzazioneId)
    .maybeSingle();
  if (node.error || !node.data) return { ok: false, error: "Nodo non trovato." };
  if (node.data.tipo === "compagnia") {
    return { ok: false, error: "La radice compagnia non si elimina da qui." };
  }

  const figli = await supabase
    .from("nodi_provvigionali")
    .select("id", { count: "exact", head: true })
    .eq("parent_id", id);
  if ((figli.count ?? 0) > 0) {
    return { ok: false, error: "Il nodo ha sottorami: spostali o eliminali prima." };
  }

  const polizze = await supabase
    .from("polizze")
    .select("id", { count: "exact", head: true })
    .eq("nodo_provvigionale_id", id);
  if ((polizze.count ?? 0) > 0) {
    return { ok: false, error: `Ci sono ${polizze.count} polizze collegate: riassegnale prima.` };
  }

  const deleted = await supabase
    .from("nodi_provvigionali")
    .delete()
    .eq("id", id)
    .eq("organizzazione_id", organizzazioneId);
  if (deleted.error) return { ok: false, error: deleted.error.message };
  return { ok: true };
}

function mapCondizioni(value: unknown): CondizioneMatchingNodo | CondizioneMatchingNodo[] | null {
  if (value == null) return null;
  if (typeof value === "string") {
    try {
      return mapCondizioni(JSON.parse(value));
    } catch {
      return { testo: value };
    }
  }
  if (Array.isArray(value) || (typeof value === "object" && value !== null)) {
    return value as CondizioneMatchingNodo | CondizioneMatchingNodo[];
  }
  return null;
}

function mapRow(row: Record<string, unknown>): NodoProvvigionale {
  const tipoRaw = String(row.tipo ?? "prodotto");
  const tipo: NodoProvvigionaleTipo = isNodoProvvigionaleTipo(tipoRaw) ? tipoRaw : "prodotto";
  const macroRaw = row.macro_area_standard == null ? null : String(row.macro_area_standard);
  const baseRaw = row.base_calcolo == null ? "non_specificato" : String(row.base_calcolo);
  const statoRaw = row.stato_valore == null ? "percentuale" : String(row.stato_valore);
  const baseCalcolo: BaseCalcoloNodo =
    baseRaw === "imponibile" || baseRaw === "lordo" || baseRaw === "non_specificato"
      ? baseRaw
      : "non_specificato";
  const statoValore: StatoValoreNodo =
    statoRaw === "percentuale" ||
    statoRaw === "fisso_euro" ||
    statoRaw === "formula" ||
    statoRaw === "riservato_direzione" ||
    statoRaw === "non_disponibile"
      ? statoRaw
      : "percentuale";
  return {
    id: String(row.id),
    organizzazioneId: String(row.organizzazione_id),
    parentId: (row.parent_id as string | null) ?? null,
    mandanteId: (row.mandante_id as string | null) ?? null,
    compagnia: String(row.compagnia ?? ""),
    nome: String(row.nome ?? ""),
    tipo,
    percNuova: row.perc_nuova == null ? null : Number(row.perc_nuova),
    percRinnovo: row.perc_rinnovo == null ? null : Number(row.perc_rinnovo),
    macroAreaStandard: macroRaw && eMacroAreaStandard(macroRaw) ? macroRaw : macroRaw ? "" : null,
    lineaStandard: (row.linea_standard as string | null) ?? null,
    condizioniMatching: (row.condizioni_matching as string | null) ?? null,
    documentoId: (row.documento_id as string | null) ?? null,
    regolaOrigineId: (row.regola_origine_id as string | null) ?? null,
    creatoIl: String(row.creato_il ?? ""),
    etichettaOriginale: (row.etichetta_originale as string | null) ?? null,
    baseCalcolo,
    statoValore,
    valoreTestuale: (row.valore_testuale as string | null) ?? null,
    ricorrente: Boolean(row.ricorrente ?? false),
    condizioni: mapCondizioni(row.condizioni),
    citazione: (row.citazione as string | null) ?? null,
    pagina: row.pagina == null ? null : Number(row.pagina),
    confidenza: row.confidenza == null ? null : Number(row.confidenza),
    daVerificare: Boolean(row.da_verificare ?? false),
    classificatoManualmente: Boolean(row.classificato_manualmente ?? false),
    lineaOriginaleAi: (row.linea_originale_ai as string | null) ?? null,
    sezioneMandato: (row.sezione_mandato as string | null) ?? null,
    ordineRiga: row.ordine_riga == null ? null : Number(row.ordine_riga),
  };
}
