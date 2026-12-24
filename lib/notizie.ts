"use server";

import { headers } from "next/headers";
import { createServerSupabase } from "@/lib/supabase-server";

export type AggiornaNotizieResult = { ok: true; message: string } | { ok: false; error: string };

export async function aggiornaNotizie(): Promise<AggiornaNotizieResult> {
  const supabase = await createServerSupabase();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return { ok: false, error: "Accedi come progettista per aggiornare le notizie." };
  const accesso = await supabase.rpc("sono_progettista");
  if (accesso.data !== true) return { ok: false, error: "Questa azione è riservata al progettista." };

  const segreto = process.env.CRON_SECRET;
  if (!segreto) return { ok: false, error: "Manca CRON_SECRET sul server." };

  const intestazioni = await headers();
  const host = intestazioni.get("x-forwarded-host") ?? intestazioni.get("host");
  const proto = intestazioni.get("x-forwarded-proto") ?? "http";
  if (!host) return { ok: false, error: "Indirizzo del sito non disponibile." };

  const risposta = await fetch(`${proto}://${host}/api/cron/aggiorna-notizie`, {
    headers: { Authorization: `Bearer ${segreto}` },
    cache: "no-store",
  });
  const esito = (await risposta.json().catch(() => null)) as
    | { ok: true; salvate: number; saltato?: string }
    | { ok: false; error: string }
    | null;
  if (!esito) return { ok: false, error: "Aggiornamento notizie non riuscito." };
  if (!esito.ok) return esito;
  if (esito.saltato) return { ok: true, message: esito.saltato };
  return { ok: true, message: `Notizie aggiornate: ${esito.salvate}.` };
}
