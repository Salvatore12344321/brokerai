"use server";

import { revalidatePath } from "next/cache";
import { birthFromFiscalCode } from "@/lib/codice-fiscale";
import { createServerSupabase } from "@/lib/supabase-server";

type ServerClient = Awaited<ReturnType<typeof createServerSupabase>>;
type SaveResult = { ok: true; message: string } | { ok: false; error: string };
type ClientHit = { id: string; telefono: string | null; email: string | null };

const SQL_HINT = "Esegui supabase_migration_v5_veicoli.sql nel SQL Editor di Supabase.";
const DOCUMENT_KINDS = new Set(["cie", "patente", "codice_fiscale", "passaporto", "altro"]);

export async function saveLibretto(formData: FormData): Promise<SaveResult> {
  const supabase = await createServerSupabase();
  const context = await studioContext(supabase);
  if (!context.ok) return context;

  const targa = plate(text(formData, "targa"));
  const intestatario = personFrom(formData, "proprietario");
  const secondo = personFrom(formData, "secondo");
  if (!targa) return { ok: false, error: "Indica la targa del veicolo." };
  if (!intestatario.nome && !intestatario.cognome) {
    return { ok: false, error: "Indica nome o cognome dell'intestatario." };
  }

  const primary = await upsertPerson(supabase, context.organizzazioneId, intestatario, true);
  if (!primary.ok) return primary;
  let secondId: string | null = null;
  let secondState = "";
  if (secondo.nome || secondo.cognome || secondo.codiceFiscale) {
    const saved = await upsertPerson(supabase, context.organizzazioneId, { ...secondo, indirizzo: "" }, false);
    if (!saved.ok) return saved;
    if (saved.id === primary.id) {
      return { ok: false, error: "Il secondo intestatario coincide con il primo. Controlla i codici fiscali." };
    }
    secondId = saved.id;
    secondState = saved.stato;
  }

  const vehicle = await upsertVehicle(supabase, context.organizzazioneId, {
    targa,
    marca: text(formData, "marca"),
    modello: text(formData, "modello"),
    cilindrata: integer(text(formData, "cilindrata")),
    potenzaKw: decimal(text(formData, "potenzaKw")),
    dataImmatricolazione: dateOrNull(text(formData, "dataImmatricolazione")),
    intestatarioId: primary.id,
    cointestatarioId: secondId,
  });

  const file = formData.get("file");
  const archived = await archiveFile(supabase, context.organizzazioneId, file, {
    tipo: "libretto",
    folder: vehicle.id ? `veicoli/${vehicle.id}` : `clienti/${primary.id}`,
    clienteIds: secondId ? [primary.id, secondId] : [primary.id],
    veicoloId: vehicle.id,
  });

  revalidatePath("/");
  revalidatePath("/clienti");
  revalidatePath("/polizze");
  const people = secondId ? "entrambi gli intestatari" : "l'intestatario";
  const incomplete = [primary.stato, secondState].includes("incompleta")
    ? " Anagrafica incompleta: da perfezionare con la polizza."
    : "";
  const vehicleNote = vehicle.id
    ? `Veicolo ${targa} collegato a ${people}.`
    : `Clienti aggiornati. Il veicolo non è stato registrato. ${SQL_HINT}`;
  const onPolicy = await policyHasPlate(supabase, targa);
  const fileNote = archived
    ? onPolicy
      ? " Libretto archiviato nel fascicolo della polizza con questa targa."
      : " Libretto archiviato in anagrafica. Passerà sulla polizza quando ne verrà emessa una con questa targa."
    : " Il file non è stato archiviato nello storage.";
  return { ok: true, message: `${vehicleNote}${fileNote}${incomplete}` };
}

export async function saveIdentita(formData: FormData): Promise<SaveResult> {
  const supabase = await createServerSupabase();
  const context = await studioContext(supabase);
  if (!context.ok) return context;

  const person = personFrom(formData, "identita");
  const fiscal = person.codiceFiscale.replace(/[^A-Z0-9]/g, "");
  const fiscalOk = /^[A-Z]{6}\d{2}[A-EHLMPRST]\d{2}[A-Z]\d{3}[A-Z]$/.test(fiscal) || /^\d{11}$/.test(fiscal);
  if (!person.nome && !person.cognome && !fiscalOk) {
    return { ok: false, error: "Indica nome o cognome, oppure un codice fiscale / partita IVA valido." };
  }
  if (!person.nome && !person.cognome && fiscalOk) {
    // OCR a volte legge solo il CF: salviamo comunque l'anagrafica e si completa dopo.
    person.nome = fiscal;
  }
  const kind = documentKind(text(formData, "tipoDocumento"));
  const fromCf = fiscalOk && /^[A-Z]{6}/.test(fiscal) ? birthFromFiscalCode(fiscal) : null;
  const dataNascita = dateOrNull(text(formData, "dataNascita")) || fromCf?.dataNascita || null;
  const comuneNascita = text(formData, "comuneNascita") || fromCf?.comuneNascita || "";
  const saved = await upsertPerson(supabase, context.organizzazioneId, person, true, {
    dataNascita,
    comuneNascita,
    numeroDocumento: text(formData, "numeroDocumento"),
    tipoDocumento: kind,
    scadenzaDocumento: dateOrNull(text(formData, "scadenzaDocumento")),
  });
  if (!saved.ok) return saved;

  const archived = await archiveFile(supabase, context.organizzazioneId, formData.get("file"), {
    tipo: "identita",
    dettaglio: kind,
    folder: `clienti/${saved.id}`,
    clienteIds: [saved.id],
    veicoloId: null,
  });
  revalidatePath("/");
  revalidatePath("/clienti");
  const expiry = dateOrNull(text(formData, "scadenzaDocumento"));
  const expiryNote = expiry ? ` Scadenza ${formatIso(expiry)}.` : "";
  const fileNote = archived ? " Documento archiviato nel fascicolo." : " Il file non è stato archiviato nello storage.";
  const incomplete = saved.stato === "incompleta" ? " Anagrafica incompleta: da perfezionare con la polizza." : "";
  return { ok: true, message: `Anagrafica aggiornata.${expiryNote}${fileNote}${incomplete}` };
}

export async function saveAltro(formData: FormData): Promise<SaveResult> {
  const supabase = await createServerSupabase();
  const context = await studioContext(supabase);
  if (!context.ok) return context;
  const person = personFrom(formData, "altro");
  const secondo = personFrom(formData, "famiglia");
  const archivioRaw = text(formData, "archivio").toLowerCase();
  const famiglia = archivioRaw === "stato_famiglia";
  const tipoDoc =
    archivioRaw === "stato_famiglia"
      ? "stato_famiglia"
      : archivioRaw === "contratto"
        ? "contratto"
        : archivioRaw === "quietanza"
          ? "quietanza"
          : "altro";
  if (!person.nome && !person.cognome && !person.codiceFiscale) {
    return { ok: false, error: "Indica il cliente a cui archiviare il documento." };
  }
  if (famiglia && !secondo.nome && !secondo.cognome && !secondo.codiceFiscale) {
    return { ok: false, error: "Indica anche la seconda persona dello stato di famiglia." };
  }
  const saved = await upsertPerson(supabase, context.organizzazioneId, person, false);
  if (!saved.ok) return saved;
  const clienteIds = [saved.id];
  if (famiglia) {
    const second = await upsertPerson(supabase, context.organizzazioneId, secondo, false);
    if (!second.ok) return second;
    if (second.id === saved.id) {
      return { ok: false, error: "Le due persone dello stato di famiglia coincidono. Controlla i codici fiscali." };
    }
    clienteIds.push(second.id);
  }
  const archived = await archiveFile(supabase, context.organizzazioneId, formData.get("file"), {
    tipo: tipoDoc,
    folder: `clienti/${saved.id}`,
    clienteIds,
    veicoloId: null,
  });
  revalidatePath("/");
  revalidatePath("/clienti");
  const etichetta =
    tipoDoc === "stato_famiglia"
      ? "Stato di famiglia archiviato nell'anagrafica di entrambe le persone."
      : tipoDoc === "contratto"
        ? "Contratto/fascicolo archiviato nel fascicolo del cliente."
        : tipoDoc === "quietanza"
          ? "Quietanza archiviata nel fascicolo del cliente."
          : "Documento archiviato nel fascicolo del cliente.";
  return {
    ok: true,
    message: archived ? etichetta : "Cliente aggiornato. Il file non è stato archiviato nello storage.",
  };
}

export async function openDocument(id: string): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const supabase = await createServerSupabase();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return { ok: false, error: "Accedi all'agenzia per aprire il documento." };
  const { data: document, error } = await supabase
    .from("documenti")
    .select("storage_path")
    .eq("id", id)
    .maybeSingle();
  if (error || !document?.storage_path) return { ok: false, error: "Documento non trovato nel fascicolo." };
  const signed = await supabase.storage.from("documenti").createSignedUrl(document.storage_path, 120);
  if (signed.error || !signed.data?.signedUrl) return { ok: false, error: "Il file non è disponibile nello storage." };
  return { ok: true, url: signed.data.signedUrl };
}

async function policyHasPlate(supabase: ServerClient, targa: string) {
  const listed = await supabase.from("polizze").select("targa");
  if (listed.error) return false;
  return (listed.data ?? []).some((row) => plate(row.targa ?? "") === targa);
}

async function studioContext(supabase: ServerClient) {
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (!userId) return { ok: false as const, error: "Accedi all'agenzia per archiviare il documento." };
  const { data: profilo } = await supabase
    .from("profili_utenti")
    .select("organizzazione_id")
    .eq("id", userId)
    .maybeSingle();
  if (!profilo?.organizzazione_id) {
    return { ok: false as const, error: "Crea l'agenzia prima di archiviare il documento." };
  }
  return { ok: true as const, organizzazioneId: profilo.organizzazione_id, userId };
}

async function upsertPerson(
  supabase: ServerClient,
  organizzazioneId: string,
  person: { cognome: string; nome: string; codiceFiscale: string; indirizzo: string },
  withAddress: boolean,
  identity?: {
    dataNascita: string | null;
    comuneNascita: string;
    numeroDocumento: string;
    tipoDocumento: string | null;
    scadenzaDocumento: string | null;
  },
): Promise<{ ok: true; id: string; stato: string } | { ok: false; error: string }> {
  const existing = await findClient(supabase, person);
  if (existing && "error" in existing) return { ok: false, error: existing.error };
  const names = splitNames(person.nome, person.cognome);
  const tax = taxFields(person.codiceFiscale);
  const stato = anagraficaState(existing?.telefono, existing?.email);
  const payload: Record<string, unknown> = {
    nome: names.nome,
    cognome: names.cognome,
    stato_anagrafica: stato,
  };
  if (tax.codice_fiscale) payload.codice_fiscale = tax.codice_fiscale;
  if (tax.partita_iva) payload.partita_iva = tax.partita_iva;
  if (withAddress && person.indirizzo) payload.indirizzo = person.indirizzo;
  if (identity?.dataNascita) payload.data_nascita = identity.dataNascita;
  if (identity?.comuneNascita) payload.comune_nascita = identity.comuneNascita;
  if (identity?.numeroDocumento) payload.numero_documento = identity.numeroDocumento;
  if (identity?.tipoDocumento) payload.tipo_documento = identity.tipoDocumento;
  if (identity?.scadenzaDocumento) payload.scadenza_documento = identity.scadenzaDocumento;

  if (!existing) {
    const inserted = await writeRow(supabase, "clienti", { organizzazione_id: organizzazioneId, ...payload });
    if (!inserted.ok) return inserted;
    return { ok: true, id: inserted.id, stato };
  }
  const updated = await writeRow(supabase, "clienti", payload, existing.id);
  if (!updated.ok) return updated;
  return { ok: true, id: existing.id, stato };
}

async function findClient(
  supabase: ServerClient,
  person: { cognome: string; nome: string; codiceFiscale: string },
): Promise<ClientHit | null | { error: string }> {
  const fiscal = person.codiceFiscale.replace(/[^A-Z0-9]/g, "");
  if (fiscal) {
    const byFiscal = await supabase
      .from("clienti")
      .select("id, telefono, email")
      .or(`codice_fiscale.eq.${fiscal},partita_iva.eq.${fiscal}`)
      .limit(1);
    if (byFiscal.error) return { error: byFiscal.error.message };
    if (byFiscal.data?.[0]) return byFiscal.data[0];
  }
  if (!person.nome || !person.cognome) return null;
  const byName = await supabase
    .from("clienti")
    .select("id, telefono, email, nome, cognome")
    .ilike("nome", person.nome)
    .ilike("cognome", person.cognome)
    .limit(2);
  if (byName.error) return { error: byName.error.message };
  if ((byName.data ?? []).length > 1) {
    return { error: "Ci sono più clienti con questo nominativo. Aggiungi il codice fiscale." };
  }
  return byName.data?.[0] ?? null;
}

async function upsertVehicle(
  supabase: ServerClient,
  organizzazioneId: string,
  vehicle: {
    targa: string;
    marca: string;
    modello: string;
    cilindrata: number | null;
    potenzaKw: number | null;
    dataImmatricolazione: string | null;
    intestatarioId: string;
    cointestatarioId: string | null;
  },
) {
  const listed = await supabase.from("veicoli").select("id, targa");
  if (listed.error) return { id: null as string | null };
  const current = (listed.data ?? []).find((row) => plate(row.targa) === vehicle.targa);
  const payload = {
    targa: vehicle.targa,
    marca: vehicle.marca || null,
    modello: vehicle.modello || null,
    cilindrata: vehicle.cilindrata,
    potenza_kw: vehicle.potenzaKw,
    data_immatricolazione: vehicle.dataImmatricolazione,
    intestatario_id: vehicle.intestatarioId,
    cointestatario_id: vehicle.cointestatarioId,
  };
  if (current) {
    const updated = await supabase.from("veicoli").update(payload).eq("id", current.id).select("id").single();
    return { id: updated.data?.id ?? null };
  }
  const inserted = await supabase
    .from("veicoli")
    .insert({ organizzazione_id: organizzazioneId, ...payload })
    .select("id")
    .single();
  return { id: inserted.data?.id ?? null };
}

async function archiveFile(
  supabase: ServerClient,
  organizzazioneId: string,
  file: FormDataEntryValue | null,
  target: { tipo: string; dettaglio?: string | null; folder: string; clienteIds: string[]; veicoloId: string | null },
) {
  if (!(file instanceof File) || file.size <= 0) return false;
  const storedName = canonicalName(target.tipo, file);
  const storagePath = `${organizzazioneId}/${target.folder}/${crypto.randomUUID()}/${storedName}`;
  const upload = await supabase.storage.from("documenti").upload(storagePath, file, {
    contentType: file.type || "application/octet-stream",
    upsert: false,
  });
  if (upload.error) return false;
  let stored = false;
  for (const clienteId of target.clienteIds) {
    const payload: Record<string, unknown> = {
      organizzazione_id: organizzazioneId,
      cliente_id: clienteId,
      veicolo_id: target.veicoloId,
      tipo: target.tipo,
      dettaglio: target.dettaglio ?? null,
      nome_file: storedName,
      storage_path: storagePath,
      mime_type: file.type || null,
      dimensione_byte: file.size,
    };
    const inserted = await writeRow(supabase, "documenti", payload);
    stored = stored || inserted.ok;
  }
  return stored;
}

async function writeRow(
  supabase: ServerClient,
  table: "clienti" | "documenti",
  payload: Record<string, unknown>,
  id?: string,
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const current = { ...payload };
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const query = supabase.from(table);
    const result = id
      ? await query.update(current).eq("id", id).select("id").single()
      : await query.insert(current).select("id").single();
    if (!result.error && result.data?.id) return { ok: true, id: result.data.id };
    const missing = result.error?.message.match(/column "?([a-z0-9_]+)"?/i)?.[1];
    if (!missing || !(missing in current)) {
      const message = result.error?.message ?? "Salvataggio non riuscito.";
      return { ok: false, error: /column|schema cache|veicoli/i.test(message) ? `${message} ${SQL_HINT}` : message };
    }
    delete current[missing];
  }
  return { ok: false, error: SQL_HINT };
}

function personFrom(formData: FormData, prefix: string) {
  return {
    cognome: text(formData, `${prefix}Cognome`),
    nome: text(formData, `${prefix}Nome`),
    codiceFiscale: text(formData, `${prefix}CodiceFiscale`).replace(/\s+/g, "").toUpperCase(),
    indirizzo: text(formData, `${prefix}Indirizzo`),
  };
}

function splitNames(nome: string, cognome: string) {
  if (nome && cognome) return { nome, cognome };
  if (cognome) return { nome: cognome, cognome: null as string | null };
  return { nome, cognome: null as string | null };
}

function taxFields(value: string) {
  if (/^\d{11}$/.test(value)) return { codice_fiscale: null, partita_iva: value };
  return { codice_fiscale: value || null, partita_iva: null };
}

function anagraficaState(telefono?: string | null, email?: string | null) {
  return telefono?.trim() && email?.trim() ? "completa" : "incompleta";
}

function canonicalName(tipo: string, file: File) {
  const ext = file.name.toLowerCase().endsWith(".png") ? "png" : file.name.toLowerCase().endsWith(".jpg") || file.name.toLowerCase().endsWith(".jpeg") ? "jpg" : "pdf";
  if (tipo === "identita" || tipo === "stato_famiglia") return `Documento.${ext}`;
  if (tipo === "quietanza") return `Quietanza.${ext}`;
  if (tipo === "contratto") return `Contratto.${ext}`;
  if (tipo === "libretto") return `Libretto.${ext}`;
  const base = (file.name.split(/[/\\]/).pop() ?? `documento.${ext}`).replace(/[^\w.\- ()]+/g, "_");
  return base;
}

function documentKind(value: string) {
  return DOCUMENT_KINDS.has(value) ? value : null;
}

function text(formData: FormData, key: string) {
  return String(formData.get(key) ?? "").replace(/\s+/g, " ").trim();
}

function plate(value: string) {
  return value.replace(/[^a-z0-9]/gi, "").toUpperCase();
}

function integer(value: string) {
  if (!value) return null;
  const number = Number(value.replace(/[^\d]/g, ""));
  return Number.isFinite(number) ? number : null;
}

function decimal(value: string) {
  if (!value) return null;
  const number = Number(value.replace(",", "."));
  return Number.isFinite(number) ? number : null;
}

function dateOrNull(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

function formatIso(value: string) {
  const [year, month, day] = value.split("-");
  return `${day}/${month}/${year}`;
}
