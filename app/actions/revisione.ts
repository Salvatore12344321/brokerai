"use server";

import { createServerSupabase } from "@/lib/supabase-server";

export type RevisioneDocumento = {
  id: string;
  nome: string;
  tipo: string;
};

export type RevisioneVoce = {
  id: string;
  agenzia: string;
  broker: string;
  email: string;
  creatoIl: string;
  compagnia: string;
  prodotto: string;
  numero: string;
  letto: Record<string, string> | null;
  registrato: Record<string, string> | null;
  documenti: RevisioneDocumento[];
};

export async function sonoProgettista() {
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.rpc("sono_progettista");
  if (error) return false;
  return data === true;
}

export async function caricaRevisione(): Promise<
  { ok: true; righe: RevisioneVoce[] } | { ok: false; error: string }
> {
  const supabase = await createServerSupabase();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return { ok: false, error: "Accedi per aprire le revisioni." };
  const accesso = await supabase.rpc("sono_progettista");
  if (accesso.error) {
    return {
      ok: false,
      error: /sono_progettista|schema cache/i.test(accesso.error.message)
        ? "Esegui supabase_migration_v12_progettista.sql nel SQL Editor, poi inserisci il tuo utente in private.progettisti."
        : accesso.error.message,
    };
  }
  if (accesso.data !== true) return { ok: false, error: "Questa pagina è riservata al progettista." };
  const lettura = await supabase.rpc("revisione_registrazioni");
  if (lettura.error) {
    return {
      ok: false,
      error: /revisione_registrazioni|sono_progettista|schema cache/i.test(lettura.error.message)
        ? "Esegui supabase_migration_v12_progettista.sql nel SQL Editor, poi inserisci il tuo utente in private.progettisti."
        : lettura.error.message,
    };
  }
  let payload: unknown = lettura.data;
  if (typeof payload === "string") {
    try {
      payload = JSON.parse(payload);
    } catch {
      payload = [];
    }
  }
  const righe = Array.isArray(payload) ? payload : [];
  return { ok: true, righe: righe.flatMap(voceRevisione) };
}

function voceRevisione(value: unknown): RevisioneVoce[] {
  if (!value || typeof value !== "object") return [];
  const row = value as Record<string, unknown>;
  const id = text(row.id);
  if (!id) return [];
  return [{
    id,
    agenzia: text(row.agenzia),
    broker: text(row.broker),
    email: text(row.email),
    creatoIl: text(row.creatoIl),
    compagnia: text(row.compagnia),
    prodotto: text(row.prodotto),
    numero: text(row.numero),
    letto: campi(row.letto),
    registrato: campi(row.registrato),
    documenti: documenti(row.documenti),
  }];
}

function campi(value: unknown): Record<string, string> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const source = value as Record<string, unknown>;
  return Object.fromEntries(Object.entries(source).map(([key, field]) => [key, text(field)]));
}

function documenti(value: unknown): RevisioneDocumento[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    const id = text(row.id);
    if (!id) return [];
    return [{ id, nome: text(row.nome) || "Documento", tipo: text(row.tipo) }];
  });
}

function text(value: unknown) {
  return typeof value === "string" ? value : value == null ? "" : String(value);
}
