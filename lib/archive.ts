import { createServerSupabase } from "@/lib/supabase-server";

export type ArchiveFile = {
  id: string;
  nome: string;
  etichetta: string;
  quando: string;
};

export type ArchiveGroup = {
  titolo: string;
  nota?: string;
  files: ArchiveFile[];
};

const LABELS: Record<string, string> = {
  identita: "Documento d'identità",
  stato_famiglia: "Stato di famiglia",
  libretto: "Libretto",
  altro: "Altro documento",
  contratto: "Contratto",
  quietanza: "Quietanza",
  sinistro: "Sinistro",
  reclamo: "Reclamo",
};

type DocRow = {
  id: string;
  cliente_id: string | null;
  polizza_id: string | null;
  sinistro_id: string | null;
  veicolo_id: string | null;
  tipo: string;
  dettaglio: string | null;
  nome_file: string;
  storage_path: string;
  caricato_il: string;
};

export async function loadArchive() {
  const byClient: Record<string, ArchiveFile[]> = {};
  const byPolicy: Record<string, ArchiveGroup[]> = {};
  const supabase = await createServerSupabase();

  const [documents, vehicles, policies, claims] = await Promise.all([
    loadDocuments(supabase),
    supabase.from("veicoli").select("id, targa, intestatario_id, cointestatario_id"),
    supabase.from("polizze").select("id, targa, numero_polizza"),
    supabase.from("sinistri").select("id, polizza_id, numero_sinistro"),
  ]);

  const plateByVehicle = new Map<string, string>();
  const ownersByVehicle = new Map<string, string[]>();
  if (!vehicles.error) {
    for (const vehicle of vehicles.data ?? []) {
      const plate = plateKey(vehicle.targa);
      if (plate) plateByVehicle.set(vehicle.id, plate);
      const owners = [vehicle.intestatario_id, vehicle.cointestatario_id].filter((id): id is string => Boolean(id));
      ownersByVehicle.set(vehicle.id, owners);
    }
  }

  const policiesByPlate = new Map<string, string[]>();
  const plateByPolicy = new Map<string, string>();
  const numberByPolicy = new Map<string, string>();
  if (!policies.error) {
    for (const policy of policies.data ?? []) {
      numberByPolicy.set(policy.id, policy.numero_polizza);
      const plate = plateKey(policy.targa);
      if (!plate) continue;
      plateByPolicy.set(policy.id, plate);
      const list = policiesByPlate.get(plate) ?? [];
      list.push(policy.id);
      policiesByPlate.set(plate, list);
    }
  }

  const claimById = new Map<string, { polizzaId: string; numero: string }>();
  if (!claims.error) {
    for (const claim of claims.data ?? []) {
      claimById.set(claim.id, { polizzaId: claim.polizza_id, numero: claim.numero_sinistro });
    }
  }

  const seen = new Set<string>();
  function addFile(groups: ArchiveGroup[], titolo: string, file: ArchiveFile, dedupe: string) {
    if (seen.has(dedupe)) return;
    seen.add(dedupe);
    const current = groups.find((group) => group.titolo === titolo);
    if (current) current.files.push(file);
    else groups.push({ titolo, files: [file] });
  }
  function policyGroups(policyId: string) {
    return (byPolicy[policyId] ??= []);
  }
  function addClient(clienteId: string, file: ArchiveFile, storagePath: string) {
    const key = `cliente:${clienteId}:${storagePath}`;
    if (seen.has(key)) return;
    seen.add(key);
    byClient[clienteId] = [...(byClient[clienteId] ?? []), file];
  }

  for (const row of documents) {
    const file = toFile(row);
    if (row.tipo === "identita" || row.tipo === "stato_famiglia" || (row.tipo === "altro" && !row.polizza_id && !row.veicolo_id)) {
      if (!row.cliente_id) continue;
      addClient(row.cliente_id, file, row.storage_path);
      continue;
    }

    if ((row.tipo === "contratto" || row.tipo === "quietanza") && row.polizza_id) {
      addFile(policyGroups(row.polizza_id), "Contratto e quietanze", file, `polizza:${row.polizza_id}:${row.storage_path}`);
      continue;
    }

    if (row.tipo === "libretto") {
      const plate = row.veicolo_id ? plateByVehicle.get(row.veicolo_id) : "";
      const policyIds = plate ? policiesByPlate.get(plate) ?? [] : [];
      if (policyIds.length === 0) {
        const owners = new Set<string>();
        if (row.cliente_id) owners.add(row.cliente_id);
        for (const owner of row.veicolo_id ? ownersByVehicle.get(row.veicolo_id) ?? [] : []) owners.add(owner);
        for (const owner of owners) addClient(owner, file, row.storage_path);
        continue;
      }
      for (const policyId of policyIds) {
        addFile(policyGroups(policyId), `Targa ${plate}`, file, `targa:${policyId}:${row.storage_path}`);
      }
      continue;
    }

    if (row.tipo === "sinistro" || row.sinistro_id) {
      const claim = row.sinistro_id ? claimById.get(row.sinistro_id) : undefined;
      const policyId = claim?.polizzaId || row.polizza_id;
      if (!policyId) continue;
      const plate = plateByPolicy.get(policyId) ?? "";
      const titolo = claim
        ? `Sinistro ${claim.numero}${plate ? ` · ${plate}` : ""}`
        : `Sinistri${plate ? ` · ${plate}` : ""}`;
      addFile(policyGroups(policyId), titolo, file, `sinistro:${policyId}:${row.sinistro_id ?? row.id}:${row.storage_path}`);
      continue;
    }

    if (row.polizza_id && (row.tipo === "reclamo" || row.tipo === "altro")) {
      const numero = numberByPolicy.get(row.polizza_id) ?? "";
      addFile(
        policyGroups(row.polizza_id),
        numero ? `Reclami · polizza ${numero}` : "Reclami",
        file,
        `reclamo:${row.polizza_id}:${row.storage_path}`,
      );
    }
  }

  if (!claims.error) {
    for (const claim of claims.data ?? []) {
      const plate = plateByPolicy.get(claim.polizza_id) ?? "";
      const titolo = `Sinistro ${claim.numero_sinistro}${plate ? ` · ${plate}` : ""}`;
      const groups = policyGroups(claim.polizza_id);
      if (!groups.some((group) => group.titolo === titolo)) {
        groups.push({
          titolo,
          nota: "Collegato a questa polizza e alla targa. Non ci sono ancora allegati.",
          files: [],
        });
      }
    }
  }

  return { byClient, byPolicy };
}

async function loadDocuments(supabase: Awaited<ReturnType<typeof createServerSupabase>>) {
  const order = { ascending: false } as const;
  const full = await supabase
    .from("documenti")
    .select("id, cliente_id, polizza_id, sinistro_id, veicolo_id, tipo, dettaglio, nome_file, storage_path, caricato_il")
    .order("caricato_il", order);
  const rows = full.error
    ? (
        await supabase
          .from("documenti")
          .select("id, cliente_id, polizza_id, sinistro_id, veicolo_id, tipo, nome_file, storage_path, caricato_il")
          .order("caricato_il", order)
      ).data ??
      (
        await supabase
          .from("documenti")
          .select("id, cliente_id, polizza_id, tipo, nome_file, storage_path, caricato_il")
          .order("caricato_il", order)
      ).data
    : full.data;
  return (rows ?? []).map((row) => ({
    id: row.id,
    cliente_id: row.cliente_id,
    polizza_id: row.polizza_id,
    sinistro_id: "sinistro_id" in row ? row.sinistro_id : null,
    veicolo_id: "veicolo_id" in row ? row.veicolo_id : null,
    tipo: row.tipo,
    dettaglio: "dettaglio" in row ? row.dettaglio : null,
    nome_file: row.nome_file,
    storage_path: row.storage_path,
    caricato_il: row.caricato_il,
  })) as DocRow[];
}

function toFile(row: DocRow): ArchiveFile {
  return {
    id: row.id,
    nome: row.nome_file,
    etichetta: row.tipo === "identita" || row.tipo === "stato_famiglia" ? "Documento" : LABELS[row.tipo] ?? "Documento",
    quando: formatDay(row.caricato_il),
  };
}

function plateKey(value: string | null | undefined) {
  return (value ?? "").replace(/[^a-z0-9]/gi, "").toUpperCase();
}

function formatDay(value: string) {
  const [year, month, day] = value.slice(0, 10).split("-");
  if (!year || !month || !day) return value;
  return `${day}/${month}/${year}`;
}
