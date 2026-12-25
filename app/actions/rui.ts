"use server";

import { revalidatePath } from "next/cache";
import {
  completaCollaboratoriRui,
  lookupRui,
  identityMatches,
  lookupSocietaCollaborazione,
  normalizeRui,
  ruiEquivalent,
  verifyOwnerRui,
  type RicercaCollaborazione,
  type RuiAnagrafica,
} from "@/lib/rui";
import { reteAgenziaGiaCaricata } from "@/lib/rete-caricata";
import { createServerSupabase } from "@/lib/supabase-server";

export type RuiActionResult = { ok: true; message: string; imported?: number } | { ok: false; error: string };

const sqlHint =
  "Esegui supabase_migration_rui_motore.sql e supabase_migration_v21_anagrafica_rete.sql nel SQL Editor di Supabase e riprova.";

async function currentAgency(existing?: Awaited<ReturnType<typeof createServerSupabase>>) {
  const supabase = existing ?? (await createServerSupabase());
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) return { ok: false as const, error: "Accedi all'agenzia per completare il setup." };
  const { data: profilo } = await supabase
    .from("profili_utenti")
    .select("organizzazione_id")
    .eq("id", userId)
    .maybeSingle();
  if (!profilo?.organizzazione_id) {
    return { ok: false as const, error: "Accedi all'agenzia per completare il setup." };
  }
  const { data: agenzia } = await supabase
    .from("organizzazioni")
    .select("rui")
    .eq("id", profilo.organizzazione_id)
    .maybeSingle();
  const rui = agenzia?.rui?.trim() ?? "";
  if (!rui) {
    return {
      ok: false as const,
      error: "Sull'agenzia non c'è un numero RUI. L'anagrafica che hai salvato resta com'è.",
    };
  }
  return { ok: true as const, supabase, rui, organizzazioneId: profilo.organizzazione_id, userId };
}

async function motivoBloccoCollaborazione(
  supabase: Awaited<ReturnType<typeof createServerSupabase>>,
  userId: string,
  ruiAgenzia: string,
  nome: string,
  cognome: string,
  numeri: string[],
) {
  const richiesti = numeri.map((numero) => numero.trim()).filter(Boolean);
  const [{ data: profilo }, collaboratori] = await Promise.all([
    supabase.from("profili_utenti").select("rui, nome, cognome").eq("id", userId).maybeSingle(),
    supabase.from("collaboratori_rete").select("rui, nome, cognome, denominazione"),
  ]);
  const propri = [ruiAgenzia, profilo?.rui].filter((numero): numero is string => Boolean(numero?.trim()));
  const eLuiStesso =
    richiesti.some((numero) => propri.some((proprio) => ruiEquivalent(numero, proprio))) ||
    Boolean(nome && cognome && identityMatches(nome, cognome, profilo?.nome ?? "", profilo?.cognome ?? ""));
  if (eLuiStesso) {
    return "⚠ Intermediario già presente. Impossibile salvare.";
  }
  const giaCollaboratore = (collaboratori.data ?? []).some((row) => {
    const stessoRui = richiesti.some((numero) => ruiEquivalent(numero, row.rui ?? ""));
    const stessaPersona =
      Boolean(nome && cognome) &&
      (identityMatches(nome, cognome, row.nome ?? "", row.cognome ?? "") ||
        stessoNominativo(nome, cognome, row.denominazione ?? ""));
    return stessoRui || stessaPersona;
  });
  if (giaCollaboratore) {
    return "Questo intermediario è già censito come collaboratore. Non viene creato un doppione.";
  }
  return null;
}

type CollaborazioneNota = {
  rui: string;
  ruiIntermediario: string;
  individuale: boolean | null;
};

async function collaborazioniNote(
  supabase: Awaited<ReturnType<typeof createServerSupabase>>,
  organizzazioneId: string,
) {
  const completo = await supabase
    .from("mandanti")
    .select("rui, rui_intermediario, individuale")
    .eq("organizzazione_id", organizzazioneId)
    .in("tipo", ["agente", "broker"]);
  const result =
    completo.error && /rui_intermediario|individuale/i.test(completo.error.message)
      ? await supabase
          .from("mandanti")
          .select("rui")
          .eq("organizzazione_id", organizzazioneId)
          .in("tipo", ["agente", "broker"])
      : completo;
  if (result.error) return [] as CollaborazioneNota[];
  return (result.data ?? []).map((row) => {
    const nota = row as { rui?: string | null; rui_intermediario?: string | null; individuale?: boolean | null };
    return {
      rui: nota.rui ?? "",
      ruiIntermediario: nota.rui_intermediario ?? "",
      individuale: "individuale" in nota && nota.individuale != null ? Boolean(nota.individuale) : null,
    };
  });
}

function eIndividuale(row: CollaborazioneNota) {
  if (row.individuale === true) return true;
  if (row.individuale === false) return false;
  return Boolean(row.rui) && (!row.ruiIntermediario || ruiEquivalent(row.rui, row.ruiIntermediario));
}

function individualeGiaCensito(rows: CollaborazioneNota[], ruiPersona: string) {
  return rows.some(
    (row) =>
      eIndividuale(row) &&
      (ruiEquivalent(row.rui, ruiPersona) || ruiEquivalent(row.ruiIntermediario, ruiPersona)),
  );
}

function societaGiaCensita(rows: CollaborazioneNota[], ruiSocieta: string, ruiPersona: string) {
  return rows.some((row) => {
    if (eIndividuale(row) || !ruiEquivalent(row.rui, ruiSocieta)) return false;
    if (!ruiPersona || !row.ruiIntermediario) return true;
    return ruiEquivalent(row.ruiIntermediario, ruiPersona);
  });
}

function segnaCollaborazioniCensite(profilo: RicercaCollaborazione, rows: CollaborazioneNota[]) {
  return {
    ...profilo,
    societa: profilo.societa.map((item) => ({
      ...item,
      giaCensita: item.individuale
        ? individualeGiaCensito(rows, profilo.rui)
        : societaGiaCensita(rows, item.rui, profilo.rui),
    })),
  };
}

function messaggioGiaCensite(profilo: RicercaCollaborazione) {
  if (profilo.societa.every((item) => item.individuale)) {
    return "Questo intermediario a titolo individuale è già in anagrafica.";
  }
  if (profilo.societa.length === 1) return "Questa società è già censita per questo intermediario.";
  return "Le società di questo intermediario sono già in anagrafica.";
}

function stessoNominativo(nome: string, cognome: string, denominazione: string) {
  const atteso = `${cognome} ${nome}`.replace(/\s+/g, " ").trim().toLocaleLowerCase("it-IT");
  const scheda = denominazione.replace(/\s+/g, " ").trim().toLocaleLowerCase("it-IT");
  return Boolean(atteso) && scheda === atteso;
}

async function persistSeat(
  supabase: Awaited<ReturnType<typeof createServerSupabase>>,
  organizzazioneId: string,
  profile: RuiAnagrafica,
  complete: boolean,
) {
  const payload: Record<string, string | boolean | null> = {
    rui: profile.rui,
    sezione: profile.sezione || null,
    denominazione_rui: profile.denominazione || null,
    indirizzo: profile.indirizzo || null,
    cap: profile.cap || null,
    comune: profile.comune || null,
    provincia: profile.provincia || null,
    natura: profile.natura || null,
    codice_fiscale: profile.codiceFiscale || null,
    partita_iva: profile.partitaIva || null,
    nome_titolare: profile.nome || null,
    cognome_titolare: profile.cognome || null,
    data_nascita_titolare: profile.dataNascita || null,
  };
  if (complete) payload.setup_completato = true;
  const rich = await supabase.from("organizzazioni").update(payload).eq("id", organizzazioneId);
  if (!rich.error) return null;
  if (!/natura|codice_fiscale|partita_iva|nome_titolare|data_nascita/i.test(rich.error.message)) {
    return rich.error.message;
  }
  const base = await supabase
    .from("organizzazioni")
    .update({
      rui: profile.rui,
      sezione: profile.sezione || null,
      denominazione_rui: profile.denominazione || null,
      indirizzo: profile.indirizzo || null,
      cap: profile.cap || null,
      comune: profile.comune || null,
      provincia: profile.provincia || null,
      ...(complete ? { setup_completato: true } : {}),
    })
    .eq("id", organizzazioneId);
  return base.error?.message ?? null;
}

export async function importaReteRui(
  existing?: Awaited<ReturnType<typeof createServerSupabase>>,
): Promise<RuiActionResult> {
  const agency = await currentAgency(existing);
  if (!agency.ok) return agency;

  if (await reteAgenziaGiaCaricata(agency.supabase, agency.organizzazioneId)) {
    await agency.supabase
      .from("organizzazioni")
      .update({ setup_completato: true })
      .eq("id", agency.organizzazioneId);
    return { ok: true, imported: 0, message: "La rete e le compagnie sono già salvate." };
  }

  let profile: RuiAnagrafica | null;
  try {
    profile = await lookupRui(agency.rui);
  } catch {
    return { ok: false, error: "Il registro RUI non è raggiungibile in questo momento. Riprova tra poco." };
  }
  if (!profile) return { ok: false, error: "Nessuna corrispondenza trovata nel registro RUI per il nominativo indicato" };

  const seatError = await persistSeat(agency.supabase, agency.organizzazioneId, profile, false);
  if (seatError) return { ok: false, error: schemaMessage(seatError) };

  const saved = await salvaReteDaProfilo(agency.supabase, agency.organizzazioneId, profile);
  if (!saved.ok) return saved;

  // Dopo l'import chiudi il primo accesso: niente più schermata «Importa rete» al posto della dashboard.
  await agency.supabase
    .from("organizzazioni")
    .update({ setup_completato: true })
    .eq("id", agency.organizzazioneId);

  revalidatePath("/");
  revalidatePath("/anagrafiche");
  const count = profile.collaboratori.length;
  return {
    ok: true,
    imported: count,
    message:
      count === 0
        ? "Nel registro non risultano collaboratori di sezione E."
        : `Importati ${count} collaboratori nella rete dell'agenzia.`,
  };
}

export async function cercaCollaborazioneRui(
  rui: string,
  nome: string,
  cognome: string,
): Promise<{ ok: true; profilo: RicercaCollaborazione } | { ok: false; error: string }> {
  const collaborazioneDisabilitata: boolean = true;
  if (collaborazioneDisabilitata) {
    return { ok: false, error: "Attenzione funzionalità disabilitata." };
  }
  const code = normalizeRui(rui);
  if (!nome.trim() || !cognome.trim()) return { ok: false, error: "Indica nome e cognome." };
  if (!code) {
    return {
      ok: false,
      error: "Il RUI deve essere la lettera di sezione seguita dalle cifre, ad esempio A000123456.",
    };
  }
  if (code === "000000") {
    if (!identityMatches(nome, cognome, "Utente", "Prova")) {
      return { ok: false, error: "Nome, cognome e numero RUI non coincidono con il registro." };
    }
  } else {
    const verified = await verifyOwnerRui(code, nome, cognome);
    if (!verified.ok) {
      return {
        ok: false,
        error: verified.error.includes("raggiungibile")
          ? verified.error
          : "Nome, cognome e numero RUI non coincidono con il registro.",
      };
    }
  }
  const agency = await currentAgency();
  if (!agency.ok) return agency;
  const blocco = await motivoBloccoCollaborazione(agency.supabase, agency.userId, agency.rui, nome.trim(), cognome.trim(), [code]);
  if (blocco) return { ok: false, error: blocco };
  try {
    const trovato = await lookupSocietaCollaborazione(code);
    if (!trovato || trovato.societa.length === 0) {
      return {
        ok: false,
        error: "Per questo numero non risultano società di agenti o broker da selezionare.",
      };
    }
    const note = await collaborazioniNote(agency.supabase, agency.organizzazioneId);
    const profilo = segnaCollaborazioniCensite(trovato, note);
    if (profilo.societa.every((item) => item.giaCensita)) {
      return { ok: false, error: messaggioGiaCensite(profilo) };
    }
    return { ok: true, profilo };
  } catch {
    return { ok: false, error: "Il registro RUI non è raggiungibile in questo momento. Riprova tra poco." };
  }
}

export async function salvaCollaborazioneRui(input: {
  nome: string;
  cognome: string;
  ruiIntermediario: string;
  denominazione: string;
  rui: string;
  tipo: "agente" | "broker";
  individuale: boolean;
  indirizzo: string;
  cap: string;
  comune: string;
  provincia: string;
}): Promise<RuiActionResult> {
  const collaborazioneDisabilitata: boolean = true;
  if (collaborazioneDisabilitata) {
    return { ok: false, error: "Attenzione funzionalità disabilitata." };
  }
  const agency = await currentAgency();
  if (!agency.ok) return agency;
  const nome = input.nome.replace(/\s+/g, " ").trim();
  const cognome = input.cognome.replace(/\s+/g, " ").trim();
  const persona = [cognome, nome].filter(Boolean).join(" ");
  const denominazione = (input.individuale ? persona : input.denominazione).replace(/\s+/g, " ").trim();
  const rui = normalizeRui(input.individuale ? input.ruiIntermediario : input.rui);
  const ruiIntermediario = normalizeRui(input.ruiIntermediario);
  if (denominazione.length < 2 || !rui) return { ok: false, error: "Scegli l'intermediario o la società da aggiungere." };
  if (input.tipo !== "agente" && input.tipo !== "broker") {
    return { ok: false, error: "Si aggiungono solo agenti (sezione A) e broker (sezione B)." };
  }
  const blocco = await motivoBloccoCollaborazione(agency.supabase, agency.userId, agency.rui, nome, cognome, [
    rui,
    ruiIntermediario ?? "",
  ]);
  if (blocco) return { ok: false, error: blocco };
  const note = await collaborazioniNote(agency.supabase, agency.organizzazioneId);
  const giaCensita = input.individuale
    ? individualeGiaCensito(note, ruiIntermediario ?? rui)
    : societaGiaCensita(note, rui, ruiIntermediario ?? "");
  if (giaCensita) {
    return {
      ok: false,
      error: input.individuale
        ? "Questo intermediario a titolo individuale è già in anagrafica."
        : "Questa società è già censita per questo intermediario.",
    };
  }
  const inserted = await agency.supabase.from("mandanti").insert({
    organizzazione_id: agency.organizzazioneId,
    tipo: input.tipo,
    denominazione,
    rui,
    nome: nome || null,
    cognome: cognome || null,
    rui_intermediario: ruiIntermediario,
    individuale: input.individuale,
    indirizzo: input.indirizzo.trim() || null,
    cap: input.cap.trim() || null,
    comune: input.comune.trim() || null,
    provincia: input.provincia.trim() || null,
  });
  if (inserted.error) {
    if (inserted.error.code === "23505" || /duplicate|unique/i.test(inserted.error.message)) {
      revalidatePath("/anagrafiche");
      return { ok: true, message: "Questa collaborazione è già in anagrafica." };
    }
    if (/nome|cognome|rui_intermediario|individuale|indirizzo|cap|comune|provincia/i.test(inserted.error.message)) {
      return {
        ok: false,
        error: "Esegui supabase_migration_v28_collaborazione_anagrafica.sql nel SQL Editor di Supabase e riprova.",
      };
    }
    return { ok: false, error: schemaMessage(inserted.error.message) };
  }
  revalidatePath("/anagrafiche");
  return { ok: true, message: "Collaborazione aggiunta.", imported: 1 };
}

export async function completaSetupRui(): Promise<RuiActionResult> {
  const agency = await currentAgency();
  if (!agency.ok) return agency;

  // Solo chiusura setup: la rete è già stata importata dal pulsante dedicato.
  // Non rifare lookup IVASS né riscrivere i collaboratori.
  const { error } = await agency.supabase
    .from("organizzazioni")
    .update({ setup_completato: true })
    .eq("id", agency.organizzazioneId);
  if (error) return { ok: false, error: schemaMessage(error.message) };

  revalidatePath("/");
  return { ok: true, message: "Setup completato." };
}

async function salvaReteDaProfilo(
  supabase: Awaited<ReturnType<typeof createServerSupabase>>,
  organizzazioneId: string,
  profile: RuiAnagrafica,
): Promise<RuiActionResult> {
  let existing = await supabase
    .from("collaboratori_rete")
    .select("id, rui, data_nascita, indirizzo, cap, comune, provincia");
  if (existing.error && /data_nascita|indirizzo|cap|comune|provincia/i.test(existing.error.message)) {
    existing = await supabase.from("collaboratori_rete").select("id, rui");
  }
  if (existing.error) return { ok: false, error: schemaMessage(existing.error.message) };

  type KnownRow = {
    id: string;
    data_nascita: string | null;
    indirizzo: string | null;
    cap: string | null;
    comune: string | null;
    provincia: string | null;
  };
  const known = new Map<string, KnownRow>();
  for (const row of existing.data ?? []) {
    if (!row.rui) continue;
    known.set((row.rui as string).toUpperCase(), {
      id: row.id as string,
      data_nascita: ("data_nascita" in row ? (row.data_nascita as string | null) : null) ?? null,
      indirizzo: ("indirizzo" in row ? (row.indirizzo as string | null) : null) ?? null,
      cap: ("cap" in row ? (row.cap as string | null) : null) ?? null,
      comune: ("comune" in row ? (row.comune as string | null) : null) ?? null,
      provincia: ("provincia" in row ? (row.provincia as string | null) : null) ?? null,
    });
  }

  // Semina nascita (PF) / indirizzo (società) già in DB.
  const seeded = profile.collaboratori.map((person) => {
    if (!person.rui) return person;
    const row = known.get(person.rui.toUpperCase());
    if (!row) return person;
    return {
      ...person,
      dataNascita: person.dataNascita || row.data_nascita || "",
      indirizzo: person.indirizzo || row.indirizzo || "",
      cap: person.cap || row.cap || "",
      comune: person.comune || row.comune || "",
      provincia: person.provincia || row.provincia || "",
    };
  });

  // Arricchimento IVASS solo per i RUI nuovi: chi è già in rete non viene ricontattato.
  const nuovi = seeded.filter((person) => person.rui && !known.has(person.rui.toUpperCase()));
  let arricchitiNuovi = nuovi;
  if (nuovi.length > 0) {
    try {
      arricchitiNuovi = await completaCollaboratoriRui(nuovi);
    } catch {
      arricchitiNuovi = nuovi;
    }
  }
  const byRui = new Map(arricchitiNuovi.filter((p) => p.rui).map((p) => [p.rui.toUpperCase(), p] as const));
  const collaborators = seeded.map((person) => {
    if (!person.rui) return person;
    return byRui.get(person.rui.toUpperCase()) ?? person;
  });

  const toInsert: ReturnType<typeof payloadCollaboratore>[] = [];
  const updates: Array<{ id: string; payload: ReturnType<typeof payloadCollaboratore> }> = [];

  for (const person of collaborators) {
    if (!person.rui) continue;
    const payload = payloadCollaboratore(organizzazioneId, person);
    const row = known.get(person.rui.toUpperCase());
    if (row) updates.push({ id: row.id, payload });
    else toInsert.push(payload);
  }

  // Aggiornamenti in parallelo (piccoli lotti).
  for (let i = 0; i < updates.length; i += 8) {
    const batch = updates.slice(i, i + 8);
    await Promise.all(
      batch.map(async ({ id, payload }) => {
        const updated = await supabase.from("collaboratori_rete").update(payload).eq("id", id);
        if (updated.error && /codice_fiscale|partita_iva|data_nascita|natura|email|indirizzo/i.test(updated.error.message)) {
          await supabase
            .from("collaboratori_rete")
            .update({
              nome: payload.nome,
              cognome: payload.cognome,
              denominazione: payload.denominazione,
              sezione: "E",
            })
            .eq("id", id);
        }
      }),
    );
  }

  if (toInsert.length > 0) {
    const inserted = await supabase.from("collaboratori_rete").insert(toInsert);
    if (inserted.error) {
      if (/codice_fiscale|partita_iva|data_nascita|natura|email|indirizzo/i.test(inserted.error.message)) {
        const plain = toInsert.map((row) => ({
          organizzazione_id: row.organizzazione_id,
          nome: row.nome,
          cognome: row.cognome,
          denominazione: row.denominazione,
          rui: row.rui,
          sezione: "E" as const,
        }));
        const fallback = await supabase.from("collaboratori_rete").insert(plain);
        if (fallback.error) return { ok: false, error: schemaMessage(fallback.error.message) };
      } else {
        return { ok: false, error: schemaMessage(inserted.error.message) };
      }
    }
  }

  await saveMandanti(supabase, organizzazioneId, profile.mandanti);
  return { ok: true, message: "Rete salvata.", imported: collaborators.length };
}

async function saveMandanti(
  supabase: Awaited<ReturnType<typeof createServerSupabase>>,
  organizzazioneId: string,
  mandanti: RuiAnagrafica["mandanti"],
) {
  if (mandanti.length === 0) return;
  const existing = await supabase.from("mandanti").select("tipo, denominazione");
  if (existing.error) return;
  const known = new Set(
    (existing.data ?? []).map((row) => `${row.tipo}|${(row.denominazione ?? "").trim().toUpperCase()}`),
  );
  const rows = mandanti
    .filter((item) => item.denominazione.trim() && !known.has(`${item.tipo}|${item.denominazione.trim().toUpperCase()}`))
    .map((item) => ({
      organizzazione_id: organizzazioneId,
      tipo: item.tipo,
      denominazione: item.denominazione.trim(),
      rui: item.rui || null,
    }));
  if (rows.length > 0) await supabase.from("mandanti").insert(rows);
}

function payloadCollaboratore(organizzazioneId: string, person: RuiAnagrafica["collaboratori"][number]) {
  return {
    organizzazione_id: organizzazioneId,
    nome: person.nome,
    cognome: person.cognome,
    denominazione: person.denominazione,
    rui: person.rui,
    sezione: person.sezione || "E",
    natura: person.natura || null,
    codice_fiscale: person.codiceFiscale || null,
    partita_iva: person.partitaIva || null,
    data_nascita: person.dataNascita || null,
    email: person.email || null,
    indirizzo: person.indirizzo || null,
    cap: person.cap || null,
    comune: person.comune || null,
    provincia: person.provincia || null,
  };
}

function schemaMessage(message: string) {
  if (/denominazione_rui|setup_completato|collaboratori_rete|mandanti|indirizzo|sezione|partita_iva|data_nascita/i.test(message)) {
    return sqlHint;
  }
  return message;
}
