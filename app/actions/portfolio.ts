"use server";

import { revalidatePath } from "next/cache";
import {
  CANALI_MONTE,
  classifyTaxId,
  decodeUnipolNumber,
  officialBranchLabel,
  isSedeDiretta,
  isAutoBranch,
  MODALITA_PAGAMENTO,
  MODALITA_PRIMA_RATA,
  normalizeLabel,
  parseItalianNumber,
  paymentLabel,
  policyStatus,
  clienteDaContraente,
  eEtichettaRuoloContraente,
  pulisciContraente,
} from "@/lib/policy";
import { addressFromStoredPdf } from "@/lib/address-ocr";
import { editionIn, splitPdf, type PdfPart } from "@/lib/pdf-parts";
import { ensureProductLibrary, identityOf, productFiles, withIdentityName, writePdf } from "@/lib/product-library";
import { applySharedContract, contractSharedFields, findContinuingPolicy } from "@/lib/policy-attach";
import { calcolaProvvigioniEuro } from "@/lib/calcolo-provvigione";
import {
  chiaveMatchProvvigione,
  matchVoceTabella,
  vociDaRegolePiatte,
} from "@/lib/match-provvigione-tabella";
import type { BaseCalcoloProvvigione } from "@/lib/calcolo-provvigione";
import { companiesMatch, findMatchingSet, productsMatch, type SetMatch } from "@/lib/set-informativi";
import { createServerSupabase } from "@/lib/supabase-server";
import { extractText } from "unpdf";

export type AcquisitionMemory = {
  ramo: string | null;
  codiceRamo: string | null;
  aliquotaRca: number | null;
  aliquotaAccessorie: number | null;
  /** Base tabella mandato (netto/lordo) per il calcolo €. */
  baseCalcolo: BaseCalcoloProvvigione | null;
};

export type AgencyCodeHit = {
  known: boolean;
  canale: string | null;
  collaboratoreId: string | null;
  collaboratoreReteId: string | null;
  denominazione: string | null;
  luogoIncasso: string | null;
};

export type AgencyCodes = {
  agenzia: AgencyCodeHit | null;
  subagenzia: AgencyCodeHit | null;
  fornitoriNoti: string[];
  nominativiNoti: string[];
  legami: Array<{
    codice: string;
    collaboratoreId: string | null;
    collaboratoreReteId: string | null;
    denominazione: string | null;
    luogoIncasso: string | null;
    percentuale: number | null;
    percentualeAccessorie: number | null;
  }>;
};

export type ProducerOption = {
  id: string;
  label: string;
  kind?: "profilo" | "rete";
  nominativo?: string;
};

export type SaveResult =
  | { ok: true; message: string }
  | { ok: false; error: string; code?: "auth" | "studio" | "duplicate_open" | "duplicate_paid" };

const emptyMemory: AcquisitionMemory = {
  ramo: null,
  codiceRamo: null,
  aliquotaRca: null,
  aliquotaAccessorie: null,
  baseCalcolo: null,
};

type CommissionRule = {
  id?: string;
  compagnia: string;
  prodotto: string | null;
  ramo_prodotto: string | null;
  percentuale: number;
  percentuale_accessorie: number;
  intermediario: string;
  ambito?: string | null;
  base_calcolo?: string | null;
  base_calcolo_mandato?: string | null;
};

function baseDaRegola(rule: Pick<CommissionRule, "base_calcolo" | "base_calcolo_mandato"> | null | undefined): BaseCalcoloProvvigione | null {
  if (!rule) return null;
  const mandato = String(rule.base_calcolo_mandato ?? "").trim().toLowerCase();
  if (mandato === "lordo") return "premio_lordo";
  if (mandato === "imponibile" || mandato === "netto") return "premio_netto";
  const plain = String(rule.base_calcolo ?? "").trim().toLowerCase();
  if (plain === "premio_lordo" || plain === "lordo") return "premio_lordo";
  if (plain === "premio_netto" || plain === "netto" || plain === "imponibile") return "premio_netto";
  return null;
}

function eRegolaMandatoDiretto(row: CommissionRule) {
  const ambito = String(row.ambito ?? "").trim();
  if (ambito === "collaborazione" || ambito === "subagente") return false;
  return !String(row.intermediario ?? "").trim();
}

type RamoMemoryRow = { prodotto: string; ramo: string | null; codice_ramo?: string | null };

let commissionHasIntermediary: boolean | null = null;
let memoriaHasCodiceRamo: boolean | null = null;

function memoryFromTables(
  compagnia: string,
  prodotto: string,
  regole: CommissionRule[],
  rami: RamoMemoryRow[],
  opts?: { tipoVeicolo?: string; ramoHint?: string },
): AcquisitionMemory {
  const chiave = chiaveMatchProvvigione({
    prodotto,
    tipoVeicolo: opts?.tipoVeicolo,
    ramo: opts?.ramoHint,
  });
  if (!chiave.trim() && !prodotto.trim()) return emptyMemory;
  const ramo = rami.find(
    (item) =>
      productsMatch(item.prodotto, prodotto) ||
      productsMatch(item.prodotto, chiave) ||
      normalizeLabel(item.prodotto) === normalizeLabel(prodotto) ||
      normalizeLabel(item.prodotto) === normalizeLabel(chiave),
  );
  const dellaCompagnia = regole.filter(
    (item) => eRegolaMandatoDiretto(item) && companiesMatch(item.compagnia, compagnia),
  );
  // 1) Match esatto su tipo veicolo / prodotto.
  const rule = dellaCompagnia.find((item) => {
    const etichetta = item.prodotto || item.ramo_prodotto || "";
    return (
      productsMatch(etichetta, chiave) ||
      productsMatch(etichetta, prodotto) ||
      normalizeLabel(etichetta) === normalizeLabel(chiave) ||
      normalizeLabel(etichetta) === normalizeLabel(prodotto)
    );
  });
  if (rule) {
    return {
      ramo: ramo?.ramo ?? null,
      codiceRamo: ramo && typeof ramo.codice_ramo === "string" ? ramo.codice_ramo : null,
      aliquotaRca: Number(rule.percentuale),
      aliquotaAccessorie: Number(rule.percentuale_accessorie),
      baseCalcolo: baseDaRegola(rule),
    };
  }
  // 2) Match tabella: «Autovettura» / «ciclomotore» ↔ riga settori tariffa.
  const hit =
    matchVoceTabella(chiave, vociDaRegolePiatte(dellaCompagnia)) ||
    (chiave !== prodotto ? matchVoceTabella(prodotto, vociDaRegolePiatte(dellaCompagnia)) : null);
  if (hit) {
    const n = hit.voce.percNuova;
    const r = hit.voce.percRinnovo;
    const matched = dellaCompagnia.find((item) => {
      const etichetta = [item.prodotto, item.ramo_prodotto].filter(Boolean).join(" · ");
      return etichetta === hit.voce.etichetta;
    });
    return {
      ramo: ramo?.ramo ?? null,
      codiceRamo: ramo && typeof ramo.codice_ramo === "string" ? ramo.codice_ramo : null,
      aliquotaRca: n ?? r,
      aliquotaAccessorie: r ?? n,
      baseCalcolo: baseDaRegola(matched),
    };
  }
  return {
    ramo: ramo?.ramo ?? null,
    codiceRamo: ramo && typeof ramo.codice_ramo === "string" ? ramo.codice_ramo : null,
    aliquotaRca: null,
    aliquotaAccessorie: null,
    baseCalcolo: null,
  };
}

async function loadMemoriaRami(supabase: Awaited<ReturnType<typeof createServerSupabase>>) {
  if (memoriaHasCodiceRamo === false) {
    const plain = await supabase.from("memoria_rami").select("prodotto, ramo");
    return (plain.data ?? []) as RamoMemoryRow[];
  }
  const withCode = await supabase.from("memoria_rami").select("prodotto, ramo, codice_ramo");
  if (withCode.error && /codice_ramo/i.test(withCode.error.message)) {
    memoriaHasCodiceRamo = false;
    const plain = await supabase.from("memoria_rami").select("prodotto, ramo");
    return (plain.data ?? []) as RamoMemoryRow[];
  }
  memoriaHasCodiceRamo = true;
  return (withCode.data ?? []) as RamoMemoryRow[];
}

export async function findAcquisitionMemory(
  compagnia: string,
  prodotto: string,
  opts?: { tipoVeicolo?: string; ramo?: string },
): Promise<AcquisitionMemory> {
  const bundle = await findAcquisitionMemories(compagnia, [prodotto], opts);
  return bundle.get(prodotto.trim()) ?? emptyMemory;
}

export async function findAcquisitionMemories(
  compagnia: string,
  prodotti: string[],
  opts?: { tipoVeicolo?: string; ramo?: string },
) {
  const map = new Map<string, AcquisitionMemory>();
  const unici = [...new Set(prodotti.map((item) => item.trim()).filter(Boolean))];
  for (const prodotto of unici) map.set(prodotto, emptyMemory);
  if (!unici.length) return map;
  try {
    const supabase = await createServerSupabase();
    const { data: claims } = await supabase.auth.getClaims();
    if (!claims?.claims?.sub) return map;
    const [regole, rami, vociNodi] = await Promise.all([
      loadCommissionRules(supabase),
      loadMemoriaRami(supabase),
      loadVociTabellaDaNodi(supabase, compagnia),
    ]);
    for (const prodotto of unici) {
      const base = memoryFromTables(compagnia, prodotto, regole.rows, rami, {
        tipoVeicolo: opts?.tipoVeicolo,
        ramoHint: opts?.ramo,
      });
      if (base.aliquotaRca != null) {
        map.set(prodotto, base);
        continue;
      }
      // Fallback: etichette lunghe salvate sui nodi (testo settori tariffa).
      const chiave = chiaveMatchProvvigione({
        prodotto,
        tipoVeicolo: opts?.tipoVeicolo,
        ramo: opts?.ramo,
      });
      const hit =
        matchVoceTabella(chiave, vociNodi) ||
        (chiave !== prodotto ? matchVoceTabella(prodotto, vociNodi) : null);
      if (hit) {
        const n = hit.voce.percNuova;
        const r = hit.voce.percRinnovo;
        map.set(prodotto, {
          ...base,
          aliquotaRca: n ?? r,
          aliquotaAccessorie: r ?? n,
        });
      } else {
        map.set(prodotto, base);
      }
    }
    return map;
  } catch {
    return map;
  }
}

async function loadVociTabellaDaNodi(
  supabase: Awaited<ReturnType<typeof createServerSupabase>>,
  compagnia: string,
) {
  if (!compagnia.trim()) return [];
  const rows = await supabase
    .from("nodi_provvigionali")
    .select("id, compagnia, nome, etichetta_originale, citazione, perc_nuova, perc_rinnovo, tipo")
    .not("perc_nuova", "is", null);
  if (rows.error) return [];
  const fold = (v: string) =>
    v
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLocaleLowerCase("it-IT");
  const target = fold(compagnia);
  return (rows.data ?? [])
    .filter((row) => {
      const c = fold(String(row.compagnia ?? ""));
      return c === target || c.includes(target) || target.includes(c);
    })
    .map((row) => {
      const etichetta =
        String(row.etichetta_originale || row.citazione || row.nome || "")
          .replace(/\s+/g, " ")
          .trim() || String(row.nome ?? "");
      const n = row.perc_nuova == null ? null : Number(row.perc_nuova);
      const r = row.perc_rinnovo == null ? null : Number(row.perc_rinnovo);
      return {
        etichetta,
        percNuova: Number.isFinite(n as number) ? (n as number) : null,
        percRinnovo: Number.isFinite(r as number) ? (r as number) : null,
        nodoId: String(row.id),
      };
    });
}

async function loadCommissionRules(supabase: Awaited<ReturnType<typeof createServerSupabase>>) {
  const selectFull =
    "id, compagnia, prodotto, ramo_prodotto, percentuale, percentuale_accessorie, intermediario, ambito, base_calcolo, base_calcolo_mandato";
  const selectMid =
    "id, compagnia, prodotto, ramo_prodotto, percentuale, percentuale_accessorie, intermediario, base_calcolo";
  const selectPlain = "id, compagnia, prodotto, ramo_prodotto, percentuale, percentuale_accessorie";

  if (commissionHasIntermediary === false) {
    const plain = await supabase.from("regole_provvigionali").select(selectPlain);
    return {
      rows: ((plain.data ?? []) as Array<Omit<CommissionRule, "intermediario">>).map((row) => ({
        ...row,
        intermediario: "",
      })),
      hasIntermediary: false,
    };
  }
  const rich = await supabase.from("regole_provvigionali").select(selectFull);
  if (rich.error && /ambito|base_calcolo_mandato|schema cache/i.test(rich.error.message)) {
    const mid = await supabase.from("regole_provvigionali").select(selectMid);
    if (!mid.error) {
      commissionHasIntermediary = true;
      return { rows: (mid.data ?? []) as CommissionRule[], hasIntermediary: true };
    }
  }
  if (rich.error && /intermediario/i.test(rich.error.message)) {
    commissionHasIntermediary = false;
    const plain = await supabase.from("regole_provvigionali").select(selectPlain);
    return {
      rows: ((plain.data ?? []) as Array<Omit<CommissionRule, "intermediario">>).map((row) => ({
        ...row,
        intermediario: "",
      })),
      hasIntermediary: false,
    };
  }
  commissionHasIntermediary = !rich.error;
  return { rows: (rich.data ?? []) as CommissionRule[], hasIntermediary: !rich.error };
}

function sameCommission(item: CommissionRule, compagnia: string, prodotto: string, intermediario: string) {
  return (
    companiesMatch(item.compagnia, compagnia) &&
    (productsMatch(item.prodotto || item.ramo_prodotto || "", prodotto) ||
      normalizeLabel(item.prodotto || item.ramo_prodotto || "") === normalizeLabel(prodotto)) &&
    normalizeLabel(item.intermediario || "") === normalizeLabel(intermediario)
  );
}

export async function findCollaborationRate(compagnia: string, prodotto: string, intermediario: string) {
  const name = intermediario.trim();
  if (!compagnia.trim() || !prodotto.trim() || !name) return null;
  try {
    const supabase = await createServerSupabase();
    const { data: claims } = await supabase.auth.getClaims();
    if (!claims?.claims?.sub) return null;
    const regole = await loadCommissionRules(supabase);
    if (!regole.hasIntermediary) return null;
    const rule = regole.rows.find((item) => sameCommission(item, compagnia, prodotto, name));
    if (!rule) return null;
    return { aliquotaRca: Number(rule.percentuale), aliquotaAccessorie: Number(rule.percentuale_accessorie) };
  } catch {
    return null;
  }
}

export async function rememberRamo(prodotto: string, ramo: string, codiceRamo = ""): Promise<SaveResult> {
  const supabase = await createServerSupabase();
  const context = await studioContext(supabase);
  if (!context.ok) return context;
  const saved = await upsertRamo(supabase, context.organizzazioneId, prodotto, ramo, codiceRamo);
  return saved.ok ? { ok: true, message: "Ramo predefinito aggiornato." } : saved;
}

export async function lookupAgencyCodes(
  compagnia: string,
  codiceAgenzia: string,
  codiceSubagenzia: string,
): Promise<AgencyCodes> {
  const empty = { agenzia: null, subagenzia: null, fornitoriNoti: [], nominativiNoti: [], legami: [] };
  const company = compagnia.trim();
  if (!company) return empty;
  try {
    const supabase = await createServerSupabase();
    const rich = await supabase
      .from("codici_agenzia")
      .select("codice, tipo, canale_monte, collaboratore_id, collaboratore_rete_id, denominazione, compagnia, luogo_incasso, percentuale, percentuale_accessorie");
    const plain = rich.error
      ? await supabase.from("codici_agenzia").select("codice, tipo, canale_monte, collaboratore_id, denominazione, compagnia, luogo_incasso")
      : rich;
    const basic = plain.error
      ? await supabase.from("codici_agenzia").select("codice, tipo, canale_monte, collaboratore_id, denominazione, compagnia")
      : plain;
    if (basic.error) return empty;
    const all = basic.data ?? [];
    const rows = all.filter((row) => normalizeLabel(row.compagnia) === normalizeLabel(company));
    const rete = await supabase.from("collaboratori_rete").select("denominazione");
    const reteNames = rete.error
      ? []
      : (rete.data ?? []).map((row) => row.denominazione?.trim() ?? "").filter((name) => name.length > 1);
    return {
      agenzia: matchCode(rows, "agenzia", codiceAgenzia),
      subagenzia: matchCode(rows, "subagenzia", codiceSubagenzia),
      fornitoriNoti: distinctNames(all, "agenzia"),
      nominativiNoti: [...new Set([...distinctNames(all, "subagenzia"), ...reteNames])].sort((left, right) =>
        left.localeCompare(right, "it"),
      ),
      legami: rows
        .filter((row) => row.tipo === "subagenzia" && row.codice)
        .map((row) => ({
          codice: row.codice,
          collaboratoreId: row.collaboratore_id,
          collaboratoreReteId:
            (row as { collaboratore_rete_id?: string | null }).collaboratore_rete_id ?? null,
          denominazione: row.denominazione,
          luogoIncasso: (row as { luogo_incasso?: string | null }).luogo_incasso ?? null,
          percentuale:
            typeof (row as unknown as { percentuale?: unknown }).percentuale === "number"
              ? (row as unknown as { percentuale: number }).percentuale
              : null,
          percentualeAccessorie:
            typeof (row as unknown as { percentuale_accessorie?: unknown }).percentuale_accessorie === "number"
              ? (row as unknown as { percentuale_accessorie: number }).percentuale_accessorie
              : null,
        })),
    };
  } catch {
    return empty;
  }
}

export async function associateAgencyCode(input: {
  compagnia: string;
  codice: string;
  tipo: "agenzia" | "subagenzia";
  canale?: string;
  collaboratoreId?: string;
  collaboratoreReteId?: string;
  denominazione?: string;
  luogoIncasso?: string;
  percentuale?: number | null;
  percentualeAccessorie?: number | null;
}): Promise<SaveResult> {
  const supabase = await createServerSupabase();
  const context = await studioContext(supabase);
  if (!context.ok) return context;
  const compagnia = input.compagnia.trim();
  const codice = input.codice.toUpperCase().replace(/[^0-9A-Z]/g, "");
  const denominazione = input.denominazione?.trim() ?? "";
  const canale = input.canale?.trim() ?? "";
  const collaboratoreId = input.collaboratoreId?.trim() ?? "";
  if (!compagnia || !codice) return { ok: false, error: "Indica compagnia e codice." };
  if (input.tipo === "agenzia") {
    if (!CANALI_MONTE.some((item) => item.value === canale)) {
      return { ok: false, error: "Scegli il canale a cui associare il codice agenzia." };
    }
  } else if (!collaboratoreId && !input.collaboratoreReteId && denominazione.length < 2) {
    return { ok: false, error: "Scegli un collaboratore oppure indica il nominativo." };
  }

  const existing = await supabase
    .from("codici_agenzia")
    .select("id, compagnia, tipo, codice")
    .eq("tipo", input.tipo)
    .eq("codice", codice);
  const current = (existing.data ?? []).find((row) => normalizeLabel(row.compagnia) === normalizeLabel(compagnia));
  const payload = {
    organizzazione_id: context.organizzazioneId,
    compagnia,
    codice,
    tipo: input.tipo,
    canale_monte: input.tipo === "agenzia" ? canale : null,
    collaboratore_id: input.tipo === "subagenzia" && collaboratoreId ? collaboratoreId : null,
    collaboratore_rete_id: input.tipo === "subagenzia" && input.collaboratoreReteId ? input.collaboratoreReteId : null,
    denominazione: denominazione || null,
    luogo_incasso: input.tipo === "subagenzia" && input.luogoIncasso ? input.luogoIncasso : null,
    ...(input.tipo === "subagenzia" && typeof input.percentuale === "number"
      ? { percentuale: input.percentuale, percentuale_accessorie: input.percentualeAccessorie ?? input.percentuale }
      : {}),
  };
  let write = current
    ? await supabase.from("codici_agenzia").update(payload).eq("id", current.id)
    : await supabase.from("codici_agenzia").insert(payload);
  if (write.error && /percentuale/i.test(write.error.message)) {
    const { percentuale, percentuale_accessorie, ...senzaPercentuale } = payload as typeof payload & {
      percentuale?: number;
      percentuale_accessorie?: number;
    };
    void percentuale;
    void percentuale_accessorie;
    write = current
      ? await supabase.from("codici_agenzia").update(senzaPercentuale).eq("id", current.id)
      : await supabase.from("codici_agenzia").insert(senzaPercentuale);
  }
  if (write.error && /luogo_incasso/i.test(write.error.message)) {
    const { luogo_incasso, ...withoutLuogo } = payload;
    void luogo_incasso;
    const retry = current
      ? await supabase.from("codici_agenzia").update(withoutLuogo).eq("id", current.id)
      : await supabase.from("codici_agenzia").insert(withoutLuogo);
    if (!retry.error) return { ok: true, message: "Codice associato." };
    if (/collaboratore_rete_id/i.test(retry.error.message)) {
      const { collaboratore_rete_id, ...withoutRete } = withoutLuogo;
      void collaboratore_rete_id;
      const again = current
        ? await supabase.from("codici_agenzia").update(withoutRete).eq("id", current.id)
        : await supabase.from("codici_agenzia").insert(withoutRete);
      if (again.error) return { ok: false, error: schemaError(again.error.message) };
      return { ok: true, message: "Codice associato." };
    }
    return { ok: false, error: schemaError(retry.error.message) };
  }
  if (write.error && /collaboratore_rete_id/i.test(write.error.message)) {
    const { collaboratore_rete_id, ...withoutRete } = payload;
    void collaboratore_rete_id;
    const retry = current
      ? await supabase.from("codici_agenzia").update(withoutRete).eq("id", current.id)
      : await supabase.from("codici_agenzia").insert(withoutRete);
    if (retry.error) return { ok: false, error: schemaError(retry.error.message) };
    return { ok: true, message: "Codice associato." };
  }
  if (write.error) return { ok: false, error: schemaError(write.error.message) };
  return { ok: true, message: "Codice associato." };
}

export async function listProduttori(): Promise<ProducerOption[]> {
  try {
    const supabase = await createServerSupabase();
    const { data: claims } = await supabase.auth.getClaims();
    const userId = claims?.claims?.sub;
    if (!userId) return [];
    const { data } = await supabase
      .from("profili_utenti")
      .select("id, nome, cognome, email, ruolo")
      .in("ruolo", ["subagente", "collaboratore", "segnalatore"])
      .neq("id", userId);
    const profiles = (data ?? []).map((profile) => ({
      id: profile.id,
      label: producerLabel(profile),
      kind: "profilo" as const,
      nominativo: producerLabel(profile),
    }));
    const rete = await supabase.from("collaboratori_rete").select("id, nome, cognome, denominazione, rui");
    const imported = rete.error
      ? []
      : (rete.data ?? []).map((person) => {
          const nominativo =
            person.denominazione?.trim() || [person.nome, person.cognome].filter(Boolean).join(" ").trim();
          return {
            id: `rete:${person.id}`,
            label: person.rui ? `${nominativo} · ${person.rui}` : nominativo,
            kind: "rete" as const,
            nominativo,
          };
        });
    return [...profiles, ...imported];
  } catch {
    return [];
  }
}

async function clienteGiaPresente(
  supabase: Awaited<ReturnType<typeof createServerSupabase>>,
  tax: { partitaIva: string | null; codiceFiscale: string | null },
  person: { nome: string; cognome: string | null },
) {
  if (tax.partitaIva) {
    const found = await supabase.from("clienti").select("id").eq("partita_iva", tax.partitaIva).limit(1).maybeSingle();
    if (found.data?.id) return found.data.id;
  }
  if (tax.codiceFiscale) {
    const found = await supabase.from("clienti").select("id").eq("codice_fiscale", tax.codiceFiscale).limit(1).maybeSingle();
    if (found.data?.id) return found.data.id;
  }
  const nome = person.nome.trim();
  const cognome = person.cognome?.trim() || "";
  if (!nome) return null;
  const diretto = cognome
    ? await supabase.from("clienti").select("id").ilike("nome", nome).ilike("cognome", cognome).limit(1).maybeSingle()
    : await supabase.from("clienti").select("id").ilike("nome", nome).is("cognome", null).limit(1).maybeSingle();
  return diretto.data?.id ?? null;
}

export async function savePortfolio(formData: FormData): Promise<SaveResult> {
  await completeFromFirstPolicy(formData);
  const parsed = readPortfolio(formData);
  if (!parsed.ok) return parsed;

  const supabase = await createServerSupabase();
  const context = await studioContext(supabase);
  if (!context.ok) return context;
  const organizzazioneId = context.organizzazioneId;
  const userId = context.userId;
  const policy = parsed.value;
  const tax = classifyTaxId(policy.codiceFiscale);
  const contraentePulito = pulisciContraente(policy.contraente);
  if (!contraentePulito || eEtichettaRuoloContraente(policy.contraente)) {
    return {
      ok: false,
      error: "Il contraente non è un nominativo: togli «Proprietario» o «Locatario» e indica nome e cognome o ragione sociale.",
    };
  }
  const person = clienteDaContraente(contraentePulito, tax.partitaIva);

  const clienteIdTrovato = await clienteGiaPresente(supabase, tax, person);
  let clienteId = clienteIdTrovato;
  let createdClient = false;
  let address = "";
  if (clienteId) {
    const current = await supabase
      .from("clienti")
      .select("indirizzo, nome, cognome")
      .eq("id", clienteId)
      .maybeSingle();
    if (!current.error && !current.data?.indirizzo?.trim()) address = await addressFromForm(formData);
    const nominativoAttuale = [current.data?.cognome, current.data?.nome].filter(Boolean).join(" ");
    if (current.data && eEtichettaRuoloContraente(nominativoAttuale) && person.nome) {
      await supabase
        .from("clienti")
        .update({ nome: person.nome, cognome: person.cognome })
        .eq("id", clienteId);
    }
  } else {
    address = await addressFromForm(formData);
  }

  if (!clienteId) {
    const inserted = await supabase
      .from("clienti")
      .insert({
        organizzazione_id: organizzazioneId,
        nome: person.nome,
        cognome: person.cognome,
        codice_fiscale: tax.codiceFiscale,
        partita_iva: tax.partitaIva,
        indirizzo: address || null,
      })
      .select("id")
      .single();

    if (inserted.error || !inserted.data) {
      return { ok: false, error: inserted.error?.message ?? "Impossibile registrare il cliente." };
    }
    clienteId = inserted.data.id;
    createdClient = true;
  } else if (address) {
    await supabase.from("clienti").update({ indirizzo: address }).eq("id", clienteId);
  }

  if (!policy.confermaDuplicato) {
    const duplicate = await findDuplicateQuietanza(supabase, policy.numeroPolizza, policy.decorrenza, policy.prossimaScadenza);
    if (duplicate) return duplicate;
  }

  if (policy.collaboratoreId) {
    const { data: collaboratore } = await supabase
      .from("profili_utenti")
      .select("id, ruolo")
      .eq("id", policy.collaboratoreId)
      .maybeSingle();
    if (!collaboratore || !RUOLI_COLLABORATORE.has(collaboratore.ruolo) || collaboratore.id === userId) {
      return { ok: false, error: "Il collaboratore selezionato non appartiene all'agenzia." };
    }
  }

  const matchKey = chiaveMatchProvvigione({
    prodotto: policy.prodotto,
    tipoVeicolo: policy.tipoVeicolo,
    ramo: policy.ramo,
  });
  const memoriaCalcolo = await findAcquisitionMemory(policy.compagnia, policy.prodotto, {
    tipoVeicolo: policy.tipoVeicolo,
    ramo: policy.ramo,
  });
  const calcolo = calcolaProvvigioniEuro({
    auto: policy.auto,
    premioNetto: policy.premioNetto,
    premioNettoRca: policy.premioNettoRca,
    premioNettoAccessorie: policy.premioNettoAccessorie,
    premioLordo: policy.premioLordo,
    base: memoriaCalcolo.baseCalcolo ?? "premio_netto",
    aliquotaAgenzia: policy.aliquotaRca,
    aliquotaAgenziaAccessorie: policy.auto ? policy.aliquotaAccessorie : policy.aliquotaRca,
    aliquotaCollaboratore: policy.aliquotaCollaboratore,
    aliquotaCollaboratoreAccessorie: policy.aliquotaCollaboratoreAccessorie,
  });
  const nodoId = await risolviNodoProvvigionale(
    supabase,
    organizzazioneId,
    policy.compagnia,
    matchKey || policy.prodotto,
  );

  const policyRow: Record<string, unknown> = {
    organizzazione_id: organizzazioneId,
    numero_polizza: policy.numeroPolizza,
    compagnia: policy.compagnia,
    ramo: policy.ramo,
    codice_ramo: policy.codiceRamo || null,
    prodotto: policy.prodotto,
    targa: policy.auto ? policy.targa || null : null,
    contraente_id: clienteId,
    mandatario_id: userId,
    collaboratore_id: policy.sedeDiretta ? null : policy.collaboratoreId || null,
    canale_monte: policy.canale || null,
    stato_incasso: policy.incassata ? "incassata" : "da_incassare",
    modalita_pagamento: policy.incassata ? policy.modalita : null,
    modalita_prima_rata: policy.incassata && policy.modalita === "rateale" ? policy.modalitaPrimaRata : null,
    importo_prima_rata: policy.incassata && policy.modalita === "rateale" ? policy.importoPrimaRata : null,
    importo_cassa: cashAmount(policy),
    codice_agenzia: policy.codiceAgenzia || null,
    codice_subagenzia: policy.codiceSubagenzia || null,
    produttore_esterno: policy.sedeDiretta ? null : policy.produttoreEsterno || null,
    fornitore_monte: policy.fornitoreMonte || null,
    note: policy.note || null,
    luogo_incasso: policy.luogoIncasso || null,
    data_incasso: policy.incassata ? policy.dataIncasso : null,
    frazionamento: policy.frazionamento,
    decorrenza: policy.decorrenza,
    prossima_scadenza_rata: policy.prossimaScadenza,
    scadenza: policy.scadenza,
    premio_netto: policy.premioNetto,
    premio_netto_rca: policy.auto ? policy.premioNettoRca : policy.premioNetto,
    premio_netto_accessorie: policy.auto ? policy.premioNettoAccessorie : 0,
    imposte: policy.imposte,
    contributo_ssn: policy.auto ? policy.contributoSsn : 0,
    premio_lordo: policy.premioLordo,
    stato: policyStatus(policy.decorrenza, policy.scadenza),
    aliquota_agenzia: policy.aliquotaRca,
    aliquota_agenzia_accessorie: policy.auto ? policy.aliquotaAccessorie : policy.aliquotaRca,
    provvigione_agenzia: calcolo.provvigioneAgenzia,
    provvigione_collaboratore: calcolo.provvigioneCollaboratore,
    base_calcolo_provvigione: calcolo.base,
  };
  if (nodoId) policyRow.nodo_provvigionale_id = nodoId;
  if (policy.aliquotaCollaboratore !== null) {
    policyRow.aliquota_collaboratore = policy.aliquotaCollaboratore;
    policyRow.aliquota_collaboratore_accessorie = policy.aliquotaCollaboratoreAccessorie;
  }
  let insertedPolicy = await supabase.from("polizze").insert(policyRow).select("id").single();
  let rateWarning = false;
  for (let attempt = 0; attempt < 6 && insertedPolicy.error; attempt += 1) {
    const message = insertedPolicy.error.message ?? "";
    const missing = message.match(/column ["']?([a-z0-9_]+)["']?/i)?.[1];
    if (!missing || !(missing in policyRow)) {
      if (/aliquota_collaboratore/i.test(message)) {
        rateWarning = true;
        delete policyRow.aliquota_collaboratore;
        delete policyRow.aliquota_collaboratore_accessorie;
        insertedPolicy = await supabase.from("polizze").insert(policyRow).select("id").single();
        continue;
      }
      break;
    }
    if (
      /provvigione_|aliquota_agenzia|base_calcolo_provvigione|nodo_provvigionale/i.test(missing)
    ) {
      rateWarning = true;
    }
    delete policyRow[missing];
    insertedPolicy = await supabase.from("polizze").insert(policyRow).select("id").single();
  }

  if (insertedPolicy.error || !insertedPolicy.data) {
    if (createdClient) {
      await supabase.from("clienti").delete().eq("id", clienteId);
    }
    const duplicate = insertedPolicy.error?.code === "23505";
    return {
      ok: false,
      error: duplicate
        ? "Esiste già una polizza con questo numero per la stessa compagnia. Per salvare un'altra quietanza esegui supabase_migration_v4.sql."
        : schemaError(insertedPolicy.error?.message ?? "Impossibile registrare la polizza."),
    };
  }

  await conservaLettura(supabase, organizzazioneId, insertedPolicy.data.id, formData);

  const ramoMemory = policy.ramo.trim()
    ? await upsertRamo(supabase, organizzazioneId, policy.prodotto, policy.ramo, policy.codiceRamo)
    : { ok: true as const };
  const regole = await loadCommissionRules(supabase);
  const collaborazione = Boolean(policy.canale && policy.canale !== "mandato_diretto");
  const intermediario = collaborazione ? policy.fornitoreMonte.trim() : "";
  const rule = regole.rows.find((item) => sameCommission(item, policy.compagnia, policy.prodotto, intermediario));

  let ruleWarning = !ramoMemory.ok;
  if (collaborazione && !regole.hasIntermediary) {
    ruleWarning = true;
  } else if (!rule) {
    const ruleInsert = await supabase.from("regole_provvigionali").insert({
      organizzazione_id: organizzazioneId,
      compagnia: policy.compagnia,
      ramo_prodotto: policy.prodotto,
      prodotto: policy.prodotto,
      percentuale: policy.aliquotaRca,
      percentuale_accessorie: policy.auto ? policy.aliquotaAccessorie : policy.aliquotaRca,
      base_calcolo: "premio_netto",
      ...(regole.hasIntermediary ? { intermediario } : {}),
    });
    ruleWarning = ruleWarning || Boolean(ruleInsert.error);
  } else if (
    Math.abs(Number(rule.percentuale) - policy.aliquotaRca) > 0.0001 ||
    Math.abs(Number(rule.percentuale_accessorie) - (policy.auto ? policy.aliquotaAccessorie : policy.aliquotaRca)) > 0.0001
  ) {
    await supabase
      .from("regole_provvigionali")
      .update({
        percentuale: policy.aliquotaRca,
        percentuale_accessorie: policy.auto ? policy.aliquotaAccessorie : policy.aliquotaRca,
        prodotto: policy.prodotto,
      })
      .eq("id", rule.id);
  }

  const ruoloDocumento = String(formData.get("ruoloDocumento") ?? "");
  const sources = sourceFiles(formData);
  const parts: PdfPart[] = [];
  for (const source of sources) {
    if (!isPdf(source)) continue;
    const bytes = new Uint8Array(await source.arrayBuffer());
    const split = await splitPdf(bytes, source.name);
    const main = source === formData.get("file");
    for (const part of split) {
      if (part.whole && (part.role === "documento" || part.role === "libretto")) continue;
      if (part.role === "altro" && part.whole && main) {
        const quietanza = ruoloDocumento === "quietanza";
        parts.push({ ...part, role: quietanza ? "quietanza" : "schema", name: quietanza ? "Quietanza.pdf" : "Contratto di polizza.pdf" });
      } else {
        parts.push(part);
      }
    }
  }
  const schema = largest(parts.filter((part) => part.role === "schema"));
  const quietanze = parts.filter((part) => part.role === "quietanza");
  const stored = await productFiles(parts);
  const hasLibraryFile = Boolean(stored.setBytes?.byteLength || stored.contrattoBytes?.byteLength);
  let library: { id: string; message: string } | null = null;
  if (hasLibraryFile) {
    const identity = await identityOf(stored.setBytes ?? stored.contrattoBytes ?? new Uint8Array());
    const named = identity.compagnia || identity.prodotto || identity.validoDa ? withIdentityName(stored, identity) : stored;
    const edition = await editionOf(parts, stored.contrattoBytes?.byteLength ? stored.contrattoBytes : stored.setBytes ?? new Uint8Array());
    const prodottoSet = identity.prodottoDip || identity.prodotto;
    if (prodottoSet) {
      await supabase.from("polizze").update({ prodotto: prodottoSet }).eq("id", insertedPolicy.data.id);
    }
    const saved = await ensureProductLibrary(supabase, {
      organizzazioneId,
      compagnia: identity.compagnia || policy.compagnia,
      prodotto: prodottoSet || policy.prodotto,
      codice: identity.codice || policy.codiceModelloCga || edition.codice,
      validoDa: identity.validoDa || edition.validoDa || policy.decorrenzaOriginaria,
      edizione: identity.edizione,
      setBytes: named.setBytes,
      setName: named.setName,
      contrattoBytes: named.contrattoBytes,
      contrattoName: named.contrattoName,
    });
    library = saved && saved.id ? { id: saved.id, message: `${saved.message} Collegato a questa polizza.` } : saved;
  }
  let archived = false;
  let storagePath = "";
  if (schema) {
    storagePath = await storeBytes(supabase, organizzazioneId, clienteId, insertedPolicy.data.id, schema.bytes, "Contratto di polizza.pdf", "contratto", `${organizzazioneId}/${insertedPolicy.data.id}/Contratto di polizza.pdf`);
    archived = Boolean(storagePath);
  }
  let quietanzaPath = "";
  for (const piece of quietanze) {
    const path = await storeBytes(
      supabase,
      organizzazioneId,
      clienteId,
      insertedPolicy.data.id,
      piece.bytes,
      "Quietanza.pdf",
      "quietanza",
      `${organizzazioneId}/${insertedPolicy.data.id}/${crypto.randomUUID()}/Quietanza.pdf`,
    );
    if (path) {
      quietanzaPath = path;
      archived = true;
    }
  }
  for (const piece of parts) {
    if (piece.role !== "documento" && piece.role !== "libretto" && piece.role !== "altro") continue;
    if (piece.role === "altro" && (piece === schema || piece.name === "Schema.pdf" || piece.name === "Contratto di polizza.pdf" || piece.name === "Quietanza.pdf")) continue;
    const name = piece.role === "documento" ? "Documento.pdf" : piece.role === "libretto" ? "Libretto.pdf" : piece.name;
    const tipo = piece.role === "documento" ? "identita" : piece.role === "libretto" ? "libretto" : "altro";
    const saved = await storeBytes(
      supabase,
      organizzazioneId,
      clienteId,
      insertedPolicy.data.id,
      piece.bytes,
      name,
      tipo,
      `${organizzazioneId}/${insertedPolicy.data.id}/${crypto.randomUUID()}/${name}`,
    );
    archived = archived || Boolean(saved);
  }

  const matched = await findMatchingSet(supabase, {
    compagnia: policy.compagnia,
    prodotto: policy.prodotto,
    decorrenza: policy.decorrenza,
    decorrenzaOriginaria: policy.decorrenzaOriginaria,
    numeroPolizza: policy.numeroPolizza,
    codiceModelloCga: policy.codiceModelloCga,
  });
  const links: Record<string, unknown> = {};
  if (quietanzaPath) links.quietanza_url = quietanzaPath;
  if (storagePath) links.scheda_polizza_url = storagePath;
  const continuation = await findContinuingPolicy({
    compagnia: policy.compagnia,
    numeroPolizza: policy.numeroPolizza,
    decorrenza: policy.decorrenza,
    scadenza: policy.scadenza,
    prossimaScadenza: policy.prossimaScadenza,
    frazionamento: policy.frazionamento,
  });
  let continuationNote = "";
  if (continuation) {
    links.polizza_precedente_id = continuation.id;
    if (continuation.via === "intervallo") {
      continuationNote = " Questa quietanza è collegata alla precedente: stessa compagnia, stesso numero, stesso frazionamento e scadenza sulla stessa cadenza. Restano i dati di questa quietanza; il periodo mancante non viene ricostruito.";
    } else if (!storagePath && continuation.contractPath) {
      links.scheda_polizza_url = continuation.contractPath;
      continuationNote = " Questa polizza prosegue la precedente: le ho attribuito il contratto già caricato su quel periodo.";
    } else {
      continuationNote = " Questa polizza prosegue la precedente, la cui scadenza coincide con questo inizio copertura.";
    }
  }
  const chosenSet =
    matched.status === "linked" && matched.via === "continuita"
      ? matched.id
      : library?.id || (matched.status === "linked" ? matched.id : "");
  if (chosenSet) {
    links.set_informativo_id = chosenSet;
    if (matched.status === "linked" && matched.codice) links.codice_modello_cga = matched.codice;
    else if (policy.codiceModelloCga) links.codice_modello_cga = policy.codiceModelloCga;
  }
  const linkedSet = Object.keys(links).length ? await updatePolicyLinks(supabase, insertedPolicy.data.id, links) : { ok: true as const };
  const libraryNote = library?.message
    ? ` ${library.message}${matched.status === "linked" && matched.via === "continuita" ? " Questa polizza tiene le condizioni già collegate al suo numero." : ""}`
    : "";
  const fascicoloNote = libraryNote
    ? libraryNote
    : matched.status === "missing" || (matched.status === "linked" && !linkedSet.ok)
      ? " Per il codice modello CGA esegui supabase_migration_v7_cga.sql nel SQL Editor di Supabase."
      : matched.status === "linked"
        ? ` ${fascicoloMessage(matched)}`
        : " Nessun Set Informativo master associato a questa edizione. Puoi collegarlo o caricarlo successivamente.";

  const linkedPlate = policy.targa ? await linkPolicyVehicle(supabase, insertedPolicy.data.id, policy.targa) : "";
  await rememberCodeMap(policy);
  revalidatePath("/");
  revalidatePath("/polizze");
  revalidatePath("/libreria");
  revalidatePath("/statistiche");
  const vehicleNote = linkedPlate ? ` Veicolo ${linkedPlate} collegato.` : "";
  const rateNote = rateWarning
    ? " Per memorizzare aliquote/euro e il nodo rete esegui supabase_migration_v17_provvigione_subagente.sql e supabase_migration_v27_provvigioni_euro.sql."
    : "";
  const euroMonte = calcolo.provvigioneAgenzia.toLocaleString("it-IT", { style: "currency", currency: "EUR" });
  const euroValle =
    calcolo.provvigioneCollaboratore > 0
      ? ` Provvigione valle ${calcolo.provvigioneCollaboratore.toLocaleString("it-IT", { style: "currency", currency: "EUR" })}.`
      : "";
  const provNote = ` Provvigione monte ${euroMonte}.${euroValle}`;
  const message = ruleWarning
    ? `Polizza e cliente salvati. L'aliquota non è stata memorizzata.${provNote}${vehicleNote}${fascicoloNote}${continuationNote}${rateNote}`
    : archived
      ? `Polizza e cliente salvati nel portafoglio.${provNote}${vehicleNote}${fascicoloNote}${continuationNote}${rateNote}`
      : `Polizza e cliente salvati. Il PDF non è stato archiviato nello storage.${provNote}${vehicleNote}${fascicoloNote}${continuationNote}${rateNote}`;
  return { ok: true, message };
}

function sourceFiles(formData: FormData) {
  const files: File[] = [];
  const seen = new Set<string>();
  const add = (value: FormDataEntryValue | null) => {
    if (!(value instanceof File) || value.size <= 0) return;
    const key = `${value.name}:${value.size}:${value.lastModified}`;
    if (seen.has(key)) return;
    seen.add(key);
    files.push(value);
  };
  add(formData.get("file"));
  add(formData.get("fileCondizioni"));
  add(formData.get("fileQuietanza"));
  formData.getAll("sorgente").forEach(add);
  return files;
}

function isPdf(file: File) {
  return file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
}

async function addressFromForm(formData: FormData) {
  for (const file of sourceFiles(formData)) {
    if (!isPdf(file)) continue;
    const address = await addressFromStoredPdf(new Uint8Array(await file.arrayBuffer()));
    if (address) return address;
  }
  return "";
}

async function editionOf(parts: PdfPart[], bytes: Uint8Array) {
  const known = {
    codice: parts.find((part) => part.codice)?.codice ?? "",
    validoDa: parts.find((part) => part.validoDa)?.validoDa ?? "",
  };
  if ((known.codice && known.validoDa) || !bytes.byteLength) return known;
  try {
    const read = await extractText(Uint8Array.from(bytes), { mergePages: true });
    const text = typeof read.text === "string" ? read.text : "";
    const edition = editionIn(text);
    return { codice: known.codice || edition.codice, validoDa: known.validoDa || edition.validoDa };
  } catch {
    return known;
  }
}

function largest(parts: PdfPart[]) {
  return parts.reduce<PdfPart | null>((best, part) => (!best || part.bytes.byteLength > best.bytes.byteLength ? part : best), null);
}

async function storeBytes(
  supabase: ServerClient,
  organizzazioneId: string,
  clienteId: string,
  policyId: string,
  bytes: Uint8Array,
  name: string,
  tipo: string,
  storagePath: string,
) {
  const written = await writePdf(supabase, storagePath, bytes);
  if (!written) return "";
  const inserted = await supabase.from("documenti").insert({
    organizzazione_id: organizzazioneId,
    cliente_id: clienteId,
    polizza_id: policyId,
    tipo,
    nome_file: name,
    storage_path: storagePath,
    mime_type: "application/pdf",
    dimensione_byte: bytes.byteLength,
  });
  if (inserted.error) {
    console.error("documenti polizza", inserted.error.message);
    return /duplicate|already exists|storage_path/i.test(inserted.error.message) ? storagePath : "";
  }
  return storagePath;
}

async function conservaLettura(
  supabase: Awaited<ReturnType<typeof createServerSupabase>>,
  organizzazioneId: string,
  polizzaId: string,
  formData: FormData,
) {
  const letto = letturaJson(formData.get("letto"));
  const registrato = letturaJson(formData.get("registrato"));
  if (!letto || !registrato) return;
  const inserted = await supabase.from("letture_polizza").insert({
    organizzazione_id: organizzazioneId,
    polizza_id: polizzaId,
    letto,
    registrato,
  });
  if (inserted.error && !/letture_polizza|schema cache|relation/i.test(inserted.error.message)) {
    console.error("lettura polizza", inserted.error.message);
  }
}

function letturaJson(value: FormDataEntryValue | null) {
  if (typeof value !== "string" || value.length < 2 || value.length > 20000) return null;
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const source = parsed as Record<string, unknown>;
    const kept: Record<string, string> = {};
    for (const key of [
      "compagnia",
      "prodotto",
      "ramo",
      "targa",
      "numeroPolizza",
      "contraente",
      "codiceFiscale",
      "frazionamento",
      "decorrenza",
      "prossimaScadenza",
      "scadenza",
      "premioNetto",
      "premioNettoRca",
      "premioNettoAccessorie",
      "imposte",
      "contributoSsn",
      "premioLordo",
      "decorrenzaOriginaria",
      "codiceModelloCga",
      "note",
    ]) {
      const field = source[key];
      kept[key] = typeof field === "string" ? field.slice(0, 240) : field == null ? "" : String(field).slice(0, 240);
    }
    return kept;
  } catch {
    return null;
  }
}

async function updatePolicyLinks(
  supabase: ServerClient,
  policyId: string,
  payload: Record<string, unknown>,
) {
  const current = { ...payload };
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const result = await supabase.from("polizze").update(current).eq("id", policyId);
    if (!result.error) return { ok: true as const };
    const missing = result.error.message.match(/column "?([a-z0-9_]+)"?/i)?.[1];
    if (!missing || !(missing in current)) return { ok: false as const };
    delete current[missing];
    if (Object.keys(current).length === 0) return { ok: false as const };
  }
  return { ok: false as const };
}

function fascicoloMessage(matched: Extract<SetMatch, { status: "linked" }>) {
  if (matched.codiceDiverso) {
    return `Il simplo richiama il modello ${matched.codiceDiverso}. Resta il fascicolo scelto: ${matched.titolo}. Da Cambia fascicolo puoi sostituirlo.`;
  }
  if (matched.codiceAssente) {
    return `Il simplo richiama il modello ${matched.codiceAssente}, che non è in libreria. Resta il fascicolo già associato: ${matched.titolo}.`;
  }
  if (matched.via === "continuita") return `Fascicolo Master confermato per continuità contrattuale: ${matched.titolo}.`;
  if (matched.via === "codice") return `Fascicolo Master collegato per il modello ${matched.codice}: ${matched.titolo}.`;
  return `Fascicolo Master collegato in base alla decorrenza originaria: ${matched.titolo}.`;
}

async function linkPolicyVehicle(supabase: ServerClient, policyId: string, targa: string) {
  const plate = targa.replace(/[^a-z0-9]/gi, "").toUpperCase();
  if (!plate) return "";
  const listed = await supabase.from("veicoli").select("id, targa");
  if (listed.error) return "";
  const found = (listed.data ?? []).find((row) => row.targa.replace(/[^a-z0-9]/gi, "").toUpperCase() === plate);
  if (!found) return "";
  const updated = await supabase.from("polizze").update({ veicolo_id: found.id }).eq("id", policyId);
  return updated.error ? "" : plate;
}

const FRAZIONAMENTI = new Set(["annuale", "semestrale", "quadrimestrale", "trimestrale", "mensile"]);
const CANALI = new Set(["mandato_diretto", "altra_agenzia", "altro_broker", "altro"]);
const MODALITA = new Set<string>(MODALITA_PAGAMENTO.map((item) => item.value));
const PRIMA_RATA = new Set<string>(MODALITA_PRIMA_RATA.map((item) => item.value));
const LUOGHI = new Set(["mandante", "agenzia", "collaboratore"]);
const RUOLI_COLLABORATORE = new Set(["subagente", "collaboratore", "segnalatore"]);

function readPortfolio(formData: FormData): { ok: true; value: PortfolioInput } | { ok: false; error: string } {
  const diretto = formData.get("incassoDiretto") === "1";
  const required: Array<[string, string]> = [
    ["compagnia", "Compagnia"],
    ["numeroPolizza", "Numero Polizza"],
    ["contraente", "Contraente"],
    ["codiceFiscale", "C.F./P.IVA"],
    ["frazionamento", "Frazionamento"],
    ["decorrenza", "Decorrenza"],
    ["prossimaScadenza", "Prossima Scadenza Rata"],
    ["scadenza", "Scadenza Annuale"],
  ];
  if (!diretto) required.splice(1, 0, ["prodotto", "Prodotto"]);

  const text = Object.fromEntries(required.map(([key]) => [key, String(formData.get(key) ?? "").trim()]));
  text.ramo = String(formData.get("ramo") ?? "").trim();
  text.prodotto = String(formData.get("prodotto") ?? "").trim();
  for (const [key, label] of required) {
    if (!text[key]) return { ok: false, error: `Compila ${label} prima di salvare.` };
  }
  if (eEtichettaRuoloContraente(text.contraente)) {
    return {
      ok: false,
      error: "Il contraente non è un nominativo: togli «Proprietario» o «Locatario» e indica nome e cognome o ragione sociale.",
    };
  }
  text.contraente = pulisciContraente(text.contraente);
  if (!FRAZIONAMENTI.has(text.frazionamento)) {
    return { ok: false, error: "Scegli un frazionamento dell'elenco." };
  }

  const dates = ["decorrenza", "prossimaScadenza", "scadenza"] as const;
  if (dates.some((key) => !/^\d{4}-\d{2}-\d{2}$/.test(text[key]))) {
    return { ok: false, error: "Decorrenza, prossima rata e scadenza annuale devono essere date valide." };
  }
  if (text.prossimaScadenza < text.decorrenza || text.prossimaScadenza > text.scadenza) {
    return { ok: false, error: "La prossima rata deve cadere tra la decorrenza e la scadenza annuale." };
  }
  if (text.scadenza < text.decorrenza) {
    return { ok: false, error: "La scadenza annuale non può precedere la decorrenza." };
  }

  const canale = String(formData.get("canale") ?? "").trim();
  if (canale && !CANALI.has(canale)) return { ok: false, error: "Il canale a monte non è riconosciuto." };
  if (canale && canale !== "mandato_diretto" && !String(formData.get("fornitoreMonte") ?? "").trim()) {
    return { ok: false, error: "Cerca l'intermediario con il codice RUI." };
  }

  const auto = isAutoBranch(text.ramo);
  const premioNetto = readMoney(formData.get(auto ? "premioNettoRca" : "premioNetto"));
  const premioNettoRca = auto ? readMoney(formData.get("premioNettoRca")) : (premioNetto ?? 0);
  const premioNettoAccessorie = auto ? readMoney(formData.get("premioNettoAccessorie")) : 0;
  const imposte = readMoney(formData.get("imposte"));
  const contributoSsn = auto ? readMoney(formData.get("contributoSsn")) : 0;
  const premioLordo = readMoney(formData.get("premioLordo"));
  const aliquotaRca = parseItalianNumber(String(formData.get(auto ? "aliquotaRca" : "aliquota") ?? ""));
  const aliquotaAccessorie = auto ? parseItalianNumber(String(formData.get("aliquotaAccessorie") ?? "")) : aliquotaRca;
  const amounts = [premioNetto, premioNettoRca, premioNettoAccessorie, imposte, contributoSsn, premioLordo];
  const rates = [aliquotaRca, aliquotaAccessorie];

  const aliquotaMancante = !String(formData.get(auto ? "aliquotaRca" : "aliquota") ?? "").trim();
  const accessoriaMancante = auto && !String(formData.get("aliquotaAccessorie") ?? "").trim();
  if (aliquotaMancante || accessoriaMancante) {
    return { ok: false, error: "Indica l'aliquota provvigionale." };
  }
  if (amounts.some((amount) => amount === null) || rates.some((rate) => rate === null)) {
    return { ok: false, error: "Importi e aliquote devono essere numeri." };
  }
  if (amounts.some((amount) => amount !== null && amount < 0)) {
    return { ok: false, error: "Gli importi non possono essere negativi." };
  }
  if (!premioLordo) {
    return { ok: false, error: "Indica il premio lordo totale." };
  }
  if (rates.some((rate) => rate !== null && (rate < 0 || rate > 100))) {
    return { ok: false, error: "Le aliquote devono essere comprese tra 0 e 100." };
  }

  const incassata = formData.get("incassata") === "1";
  const rateizzata = formData.get("rateizzata") === "si";
  const dataIncasso = String(formData.get("dataIncasso") ?? "").trim();
  const modalitaScelta = String(formData.get("modalita") ?? "").trim();
  const modalitaPrimaScelta = String(formData.get("modalitaPrimaRata") ?? "").trim();
  const primaDiretta = (rateizzata && modalitaPrimaScelta === "pagamento_diretto") || (!rateizzata && modalitaScelta === "pagamento_diretto");
  const modalita = rateizzata && incassata ? (primaDiretta ? "pagamento_diretto" : "rateale") : modalitaScelta;
  const modalitaPrimaRata = modalita === "rateale" ? modalitaPrimaScelta : "";
  const importoPrimaRata = readMoney(formData.get("importoPrimaRata"));
  if (rateizzata && incassata) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dataIncasso)) return { ok: false, error: "Indica la data di incasso della prima rata." };
    if (!PRIMA_RATA.has(modalitaPrimaRata)) return { ok: false, error: "Scegli la modalità della prima rata, oppure Altro." };
    if (!primaDiretta && (importoPrimaRata === null || importoPrimaRata <= 0)) {
      return { ok: false, error: "Indica l'importo della prima rata pagata in agenzia." };
    }
  } else if (incassata) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dataIncasso)) return { ok: false, error: "Indica la data di incasso." };
    if (!MODALITA.has(modalita)) return { ok: false, error: "Scegli la modalità di pagamento, oppure Altro." };
  }
  if (!rateizzata && incassata && modalita === "rateale") {
    if (!PRIMA_RATA.has(modalitaPrimaRata)) return { ok: false, error: "Scegli la modalità della prima rata, oppure Altro." };
    if (!primaDiretta && (importoPrimaRata === null || importoPrimaRata <= 0)) {
      return { ok: false, error: "Indica l'importo della prima rata che entra in cassa." };
    }
  }

  const codiceLetto = String(formData.get("codiceSubagenzia") ?? "").replace(/[^0-9A-Za-z]/g, "");
  const sedeDiretta = isSedeDiretta(codiceLetto);
  const diCollaboratore = !sedeDiretta && formData.get("diCollaboratore") === "1";
  const collaboratoreId = diCollaboratore ? String(formData.get("collaboratoreId") ?? "").trim() : "";
  const collaboratoreReteId = diCollaboratore ? String(formData.get("collaboratoreReteId") ?? "").trim() : "";
  const codiceSubagenzia = diCollaboratore || sedeDiretta ? codiceLetto : "";
  const luogoLetto = String(formData.get("luogoIncasso") ?? "").trim();
  const luogoIncasso = diCollaboratore ? luogoLetto : "";
  const nominativo = diCollaboratore ? String(formData.get("produttoreEsterno") ?? "").trim() : "";
  const aliquotaCollaboratore = parseItalianNumber(String(formData.get("aliquotaCollaboratore") ?? ""));
  const aliquotaCollaboratoreAccessorie = auto
    ? parseItalianNumber(String(formData.get("aliquotaCollaboratoreAccessorie") ?? ""))
    : aliquotaCollaboratore;
  if (diCollaboratore) {
    if (!codiceSubagenzia) {
      return { ok: false, error: "Indica il codice subagenzia." };
    }
    if (!collaboratoreId && !collaboratoreReteId) {
      return { ok: false, error: "Scegli il subagente dal menu." };
    }
    if (!LUOGHI.has(luogoIncasso)) {
      return { ok: false, error: "Indica se il premio del subagente è stato pagato al mandante, in agenzia o al collaboratore." };
    }
    if (
      !String(formData.get("aliquotaCollaboratore") ?? "").trim() ||
      aliquotaCollaboratore === null ||
      (auto && (aliquotaCollaboratoreAccessorie === null || !String(formData.get("aliquotaCollaboratoreAccessorie") ?? "").trim()))
    ) {
      return { ok: false, error: "Indica la provvigione del subagente." };
    }
    if (
      aliquotaCollaboratore < 0 ||
      aliquotaCollaboratore > 100 ||
      (aliquotaCollaboratoreAccessorie !== null && (aliquotaCollaboratoreAccessorie < 0 || aliquotaCollaboratoreAccessorie > 100))
    ) {
      return { ok: false, error: "La provvigione del subagente deve essere compresa tra 0 e 100." };
    }
  }
  if (luogoIncasso && !LUOGHI.has(luogoIncasso)) {
    return { ok: false, error: "Scegli al mandante, in agenzia o al collaboratore." };
  }

  const nettoTotale = auto
    ? roundMoney((premioNettoRca as number) + (premioNettoAccessorie as number))
    : (premioNetto as number);
  const decoded = decodeUnipolNumber(text.compagnia, text.numeroPolizza);
  const note = decoded?.note || String(formData.get("note") ?? "").trim();

  return {
    ok: true,
    value: {
      compagnia: text.compagnia,
      ramo: decoded?.ramo || text.ramo,
      prodotto: decoded?.prodotto || text.prodotto,
      tipoVeicolo: String(formData.get("tipoVeicolo") ?? "").trim(),
      auto,
      targa: String(formData.get("targa") ?? "").trim().toUpperCase(),
      numeroPolizza: decoded?.numeroPolizza ?? text.numeroPolizza,
      contraente: text.contraente,
      codiceFiscale: text.codiceFiscale,
      frazionamento: text.frazionamento,
      decorrenza: text.decorrenza,
      prossimaScadenza: text.prossimaScadenza,
      scadenza: text.scadenza,
      codiceRamo: officialBranchLabel(String(formData.get("codiceRamo") ?? "")),
      codiceAgenzia: String(formData.get("codiceAgenzia") ?? "").replace(/[^0-9A-Za-z]/g, ""),
      codiceSubagenzia,
      codiceModelloCga: String(formData.get("codiceModelloCga") ?? "").toUpperCase().replace(/[^0-9A-Z_]/g, ""),
      decorrenzaOriginaria: /^\d{4}-\d{2}-\d{2}$/.test(String(formData.get("decorrenzaOriginaria") ?? ""))
        ? String(formData.get("decorrenzaOriginaria"))
        : "",
      produttoreEsterno: nominativo,
      fornitoreMonte: String(formData.get("fornitoreMonte") ?? "").trim(),
      note,
      sedeDiretta,
      confermaDuplicato: formData.get("confermaDuplicato") === "1",
      canale,
      incassata,
      dataIncasso,
      modalita,
      modalitaPrimaRata: incassata && modalita === "rateale" ? modalitaPrimaRata : "",
      importoPrimaRata: incassata && modalita === "rateale" ? (importoPrimaRata as number) : 0,
      importoQuietanza: readMoney(formData.get("importoQuietanza")) ?? 0,
      collaboratoreId,
      collaboratoreReteId,
      luogoIncasso,
      premioNetto: nettoTotale,
      premioNettoRca: premioNettoRca as number,
      premioNettoAccessorie: premioNettoAccessorie as number,
      imposte: imposte as number,
      contributoSsn: contributoSsn as number,
      premioLordo: premioLordo as number,
      aliquotaRca: aliquotaRca as number,
      aliquotaAccessorie: aliquotaAccessorie as number,
      aliquotaCollaboratore: diCollaboratore ? (aliquotaCollaboratore as number) : null,
      aliquotaCollaboratoreAccessorie: diCollaboratore
        ? ((auto ? aliquotaCollaboratoreAccessorie : aliquotaCollaboratore) as number)
        : null,
    },
  };
}

type PortfolioInput = {
  compagnia: string;
  ramo: string;
  codiceRamo: string;
  prodotto: string;
  tipoVeicolo: string;
  auto: boolean;
  targa: string;
  numeroPolizza: string;
  contraente: string;
  codiceFiscale: string;
  frazionamento: string;
  decorrenza: string;
  prossimaScadenza: string;
  scadenza: string;
  codiceAgenzia: string;
  codiceSubagenzia: string;
  codiceModelloCga: string;
  decorrenzaOriginaria: string;
  produttoreEsterno: string;
  fornitoreMonte: string;
  note: string;
  sedeDiretta: boolean;
  confermaDuplicato: boolean;
  canale: string;
  incassata: boolean;
  dataIncasso: string;
  modalita: string;
  modalitaPrimaRata: string;
  importoPrimaRata: number;
  importoQuietanza: number;
  collaboratoreId: string;
  collaboratoreReteId: string;
  luogoIncasso: string;
  premioNetto: number;
  premioNettoRca: number;
  premioNettoAccessorie: number;
  imposte: number;
  contributoSsn: number;
  premioLordo: number;
  aliquotaRca: number;
  aliquotaAccessorie: number;
  aliquotaCollaboratore: number | null;
  aliquotaCollaboratoreAccessorie: number | null;
};

type ServerClient = Awaited<ReturnType<typeof createServerSupabase>>;

/** Abbina polizza → foglia albero nodi (compagnia + prodotto/etichetta). */
async function risolviNodoProvvigionale(
  supabase: ServerClient,
  organizzazioneId: string,
  compagnia: string,
  prodotto: string,
): Promise<string | null> {
  if (!compagnia.trim() || !prodotto.trim()) return null;
  const listed = await supabase
    .from("nodi_provvigionali")
    .select("id, compagnia, nome, tipo, etichetta_originale, perc_nuova, perc_rinnovo")
    .eq("organizzazione_id", organizzazioneId)
    .in("tipo", ["prodotto", "variante", "ramo", "sottoramo"]);
  if (listed.error) return null;
  const dellaCompagnia = (listed.data ?? []).filter((row) => companiesMatch(String(row.compagnia ?? ""), compagnia));
  if (!dellaCompagnia.length) return null;
  const exact = dellaCompagnia.find((row) => {
    const nome = String(row.nome ?? "");
    const etichetta = String(row.etichetta_originale ?? "");
    return (
      productsMatch(nome, prodotto) ||
      productsMatch(etichetta, prodotto) ||
      normalizeLabel(nome) === normalizeLabel(prodotto) ||
      normalizeLabel(etichetta) === normalizeLabel(prodotto)
    );
  });
  if (exact?.id) return String(exact.id);
  const hit = matchVoceTabella(
    prodotto,
    dellaCompagnia.map((row) => {
      const n = row.perc_nuova == null ? null : Number(row.perc_nuova);
      const r = row.perc_rinnovo == null ? null : Number(row.perc_rinnovo);
      return {
        etichetta: [row.etichetta_originale, row.nome].filter(Boolean).join(" · "),
        percNuova: Number.isFinite(n as number) ? (n as number) : null,
        percRinnovo: Number.isFinite(r as number) ? (r as number) : null,
        nodoId: String(row.id),
      };
    }),
  );
  return hit?.voce.nodoId ?? null;
}

async function studioContext(supabase: ServerClient) {
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (!userId) {
    return { ok: false as const, code: "auth" as const, error: "Accedi all'agenzia per salvare la polizza nel portafoglio." };
  }
  const { data: profilo } = await supabase
    .from("profili_utenti")
    .select("organizzazione_id")
    .eq("id", userId)
    .maybeSingle();
  if (!profilo?.organizzazione_id) {
    return { ok: false as const, code: "studio" as const, error: "Crea l'agenzia prima di salvare la prima polizza." };
  }
  return { ok: true as const, organizzazioneId: profilo.organizzazione_id, userId };
}

async function upsertRamo(
  supabase: ServerClient,
  organizzazioneId: string,
  prodotto: string,
  ramo: string,
  codiceRamo = "",
): Promise<SaveResult> {
  const { data, error } = await supabase.from("memoria_rami").select("id, prodotto");
  if (error) return { ok: false, error: schemaError(error.message) };
  const current = (data ?? []).find((item) => normalizeLabel(item.prodotto) === normalizeLabel(prodotto));
  const payload = { ramo, prodotto, codice_ramo: codiceRamo || null };
  const write = current
    ? await supabase.from("memoria_rami").update(payload).eq("id", current.id)
    : await supabase.from("memoria_rami").insert({ organizzazione_id: organizzazioneId, ...payload });
  if (write.error && /codice_ramo/i.test(write.error.message)) {
    const fallback = current
      ? await supabase.from("memoria_rami").update({ ramo, prodotto }).eq("id", current.id)
      : await supabase.from("memoria_rami").insert({ organizzazione_id: organizzazioneId, prodotto, ramo });
    if (fallback.error) return { ok: false, error: schemaError(fallback.error.message) };
    return { ok: true, message: "Ramo memorizzato." };
  }
  if (write.error) return { ok: false, error: schemaError(write.error.message) };
  return { ok: true, message: "Ramo memorizzato." };
}

async function completeFromFirstPolicy(formData: FormData) {
  const compagnia = String(formData.get("compagnia") ?? "").trim();
  const numero = String(formData.get("numeroPolizza") ?? "").trim();
  const precedente = await contractSharedFields(compagnia, numero).catch(() => null);
  const diretto = formData.get("incassoDiretto") === "1";
  const draft = {
    compagnia,
    prodotto: String(formData.get("prodotto") ?? ""),
    ramo: String(formData.get("ramo") ?? ""),
    codiceRamo: String(formData.get("codiceRamo") ?? ""),
    decorrenzaOriginaria: String(formData.get("decorrenzaOriginaria") ?? ""),
    contraente: String(formData.get("contraente") ?? ""),
    codiceFiscale: String(formData.get("codiceFiscale") ?? ""),
  };
  if (precedente && !diretto) {
    applySharedContract(draft, precedente);
    formData.set("prodotto", draft.prodotto);
    formData.set("ramo", draft.ramo);
    formData.set("codiceRamo", draft.codiceRamo);
    formData.set("decorrenzaOriginaria", draft.decorrenzaOriginaria);
  } else if (precedente) {
    if (!draft.contraente.trim() && precedente.contraente) formData.set("contraente", precedente.contraente);
    if (!draft.codiceFiscale.trim() && precedente.codiceFiscale) formData.set("codiceFiscale", precedente.codiceFiscale);
  }
  if (precedente && !diretto) {
    formData.set("contraente", draft.contraente);
    formData.set("codiceFiscale", draft.codiceFiscale);
  }
  const canaleMemoria = String(formData.get("canale") ?? "").trim();
  const collaborazione = Boolean(canaleMemoria && canaleMemoria !== "mandato_diretto");
  const memory = collaborazione
    ? await findCollaborationRate(compagnia, String(formData.get("prodotto") ?? ""), String(formData.get("fornitoreMonte") ?? ""))
    : await findAcquisitionMemory(compagnia, String(formData.get("prodotto") ?? ""), {
        tipoVeicolo: String(formData.get("tipoVeicolo") ?? ""),
        ramo: String(formData.get("ramo") ?? ""),
      });
  const aliquotaMemoria = memory && "aliquotaRca" in memory ? memory.aliquotaRca : null;
  const accessoriaMemoria = memory && "aliquotaAccessorie" in memory ? memory.aliquotaAccessorie : null;
  if (aliquotaMemoria !== null && !String(formData.get("aliquota") ?? "").trim()) {
    formData.set("aliquota", String(aliquotaMemoria));
  }
  if (aliquotaMemoria !== null && !String(formData.get("aliquotaRca") ?? "").trim()) {
    formData.set("aliquotaRca", String(aliquotaMemoria));
  }
  if (accessoriaMemoria !== null && !String(formData.get("aliquotaAccessorie") ?? "").trim()) {
    formData.set("aliquotaAccessorie", String(accessoriaMemoria));
  }
}

async function findDuplicateQuietanza(
  supabase: ServerClient,
  numeroPolizza: string,
  decorrenza: string,
  prossimaScadenza: string,
): Promise<SaveResult | null> {
  const rich = await supabase
    .from("polizze")
    .select("stato_incasso, data_incasso, modalita_pagamento, modalita_prima_rata")
    .eq("numero_polizza", numeroPolizza)
    .eq("decorrenza", decorrenza)
    .eq("prossima_scadenza_rata", prossimaScadenza);
  const plain = rich.error
    ? await supabase
        .from("polizze")
        .select("stato_incasso, data_incasso, modalita_pagamento")
        .eq("numero_polizza", numeroPolizza)
        .eq("decorrenza", decorrenza)
        .eq("prossima_scadenza_rata", prossimaScadenza)
    : rich;
  if (plain.error || !plain.data?.length) return null;
  const paid = plain.data.find((row) => row.stato_incasso === "incassata");
  if (paid) {
    const prima = "modalita_prima_rata" in paid ? String(paid.modalita_prima_rata ?? "") : "";
    return {
      ok: false,
      code: "duplicate_paid",
      error: `ATTENZIONE CRITICA: Questa quietanza risulta GIÀ INCASSATA in data ${formatDay(paid.data_incasso)} con modalità ${paymentLabel(String(paid.modalita_pagamento ?? ""), prima)}. Vuoi davvero registrarla di nuovo?`,
    };
  }
  return {
    ok: false,
    code: "duplicate_open",
    error: "Quietanza già registrata. Sicuro di volerla reinserire?",
  };
}

function cashAmount(policy: PortfolioInput) {
  if (!policy.incassata) return 0;
  if (!policy.modalita) return policy.importoQuietanza > 0 ? policy.importoQuietanza : policy.premioLordo;
  // Importo da pagare dell'estratto conto. Con pagamento diretto è zero:
  // il premio resta nel prospetto e la provvigione è comunque dovuta all'intermediario.
  if (policy.modalita === "pagamento_diretto" || policy.modalitaPrimaRata === "pagamento_diretto") return 0;
  if (policy.modalita === "rateale") return policy.importoPrimaRata;
  if (policy.importoQuietanza > 0 && policy.importoQuietanza < policy.premioLordo) return policy.importoQuietanza;
  return policy.premioLordo;
}

async function rememberCodeMap(policy: PortfolioInput) {
  if (policy.codiceAgenzia) {
    const direct = !policy.canale || policy.canale === "mandato_diretto";
    await associateAgencyCode({
      compagnia: policy.compagnia,
      codice: policy.codiceAgenzia,
      tipo: "agenzia",
      canale: direct ? "mandato_diretto" : policy.canale,
      denominazione: direct ? policy.compagnia : policy.fornitoreMonte,
    });
  } else if (policy.canale && policy.canale !== "mandato_diretto" && policy.fornitoreMonte) {
    const slug = policy.fornitoreMonte.toUpperCase().replace(/[^0-9A-Z]/g, "").slice(0, 16);
    if (slug) {
      await associateAgencyCode({
        compagnia: policy.compagnia,
        codice: `F${slug}`,
        tipo: "agenzia",
        canale: policy.canale,
        denominazione: policy.fornitoreMonte,
      });
    }
  }
  if (policy.codiceSubagenzia && !policy.sedeDiretta && (policy.collaboratoreId || policy.collaboratoreReteId || policy.produttoreEsterno)) {
    await associateAgencyCode({
      compagnia: policy.compagnia,
      codice: policy.codiceSubagenzia,
      tipo: "subagenzia",
      collaboratoreId: policy.collaboratoreId,
      collaboratoreReteId: policy.collaboratoreReteId,
      denominazione: policy.produttoreEsterno,
      luogoIncasso: policy.luogoIncasso,
      percentuale: policy.aliquotaCollaboratore,
      percentualeAccessorie: policy.auto ? policy.aliquotaCollaboratoreAccessorie : policy.aliquotaCollaboratore,
    });
  }
}

function distinctNames(
  rows: Array<{ tipo: string; canale_monte?: string | null; denominazione: string | null }>,
  tipo: "agenzia" | "subagenzia",
) {
  const names = rows
    .filter((row) => {
      if (row.tipo !== tipo || !row.denominazione?.trim()) return false;
      if (tipo === "agenzia" && (!row.canale_monte || row.canale_monte === "mandato_diretto")) return false;
      return true;
    })
    .map((row) => row.denominazione!.trim());
  return [...new Set(names)].sort((left, right) => left.localeCompare(right, "it"));
}

function matchCode(
  rows: Array<{
    codice: string;
    tipo: string;
    canale_monte: string | null;
    collaboratore_id: string | null;
    collaboratore_rete_id?: string | null;
    denominazione: string | null;
    luogo_incasso?: string | null;
  }>,
  tipo: "agenzia" | "subagenzia",
  codice: string,
): AgencyCodeHit | null {
  const normalized = codice.toUpperCase().replace(/[^0-9A-Z]/g, "");
  if (!normalized) return null;
  const found = rows.find((row) => row.tipo === tipo && row.codice === normalized);
  if (!found) {
    return {
      known: false,
      canale: null,
      collaboratoreId: null,
      collaboratoreReteId: null,
      denominazione: null,
      luogoIncasso: null,
    };
  }
  return {
    known: true,
    canale: found.canale_monte,
    collaboratoreId: found.collaboratore_id,
    collaboratoreReteId: found.collaboratore_rete_id ?? null,
    denominazione: found.denominazione,
    luogoIncasso: found.luogo_incasso ?? null,
  };
}

function formatDay(value: string | null) {
  if (!value) return "non indicata";
  const [year, month, day] = value.slice(0, 10).split("-");
  if (!year || !month || !day) return value;
  return `${day}/${month}/${year}`;
}

function producerLabel(profile: { nome: string | null; cognome: string | null; email: string | null; ruolo: string }) {
  const name = [profile.nome, profile.cognome].filter(Boolean).join(" ");
  const who = name || profile.email || "Collaboratore";
  const role = profile.ruolo.charAt(0).toUpperCase() + profile.ruolo.slice(1);
  return `${who} · ${role}`;
}

function schemaError(message: string) {
  if (/polizze_incasso_coerenza/i.test(message)) {
    return "La quietanza è pagata ma senza una modalità. Nel SQL Editor esegui supabase_migration_v16_incasso_senza_modalita.sql.";
  }
  if (/polizze_luogo_check|codici_agenzia_luogo_check/i.test(message)) {
    return "Il database non accetta ancora l'incasso al mandante. Nel SQL Editor esegui le query di supabase_migration_v8_luogo.sql, una alla volta.";
  }
  if (/column|memoria_rami|codici_agenzia|schema cache|percentuale_accessorie|codice_ramo|importo_cassa|fornitore_monte|note/i.test(message)) {
    return `${message} Esegui supabase_migration_v4.sql nel SQL Editor di Supabase.`;
  }
  return message;
}

function readMoney(value: FormDataEntryValue | null) {
  const raw = String(value ?? "").trim();
  if (!raw) return 0;
  return parseItalianNumber(raw);
}

function roundMoney(value: number) {
  return Math.round(value * 100) / 100;
}
