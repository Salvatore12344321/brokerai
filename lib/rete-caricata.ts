import type { createServerSupabase } from "@/lib/supabase-server";

type Supabase = Awaited<ReturnType<typeof createServerSupabase>>;

/** Rete, compagnie o setup già salvati: da qui in poi l'applicativo non richiama il registro RUI. */
export async function reteAgenziaGiaCaricata(supabase: Supabase, organizzazioneId: string) {
  const org = await supabase
    .from("organizzazioni")
    .select("setup_completato, denominazione_rui")
    .eq("id", organizzazioneId)
    .maybeSingle();
  if (org.data?.setup_completato === true) return true;
  if (org.data?.denominazione_rui?.trim()) return true;

  const [collaboratori, mandanti] = await Promise.all([
    supabase.from("collaboratori_rete").select("id", { count: "exact", head: true }),
    supabase.from("mandanti").select("id", { count: "exact", head: true }),
  ]);
  return (collaboratori.count ?? 0) > 0 || (mandanti.count ?? 0) > 0;
}

export async function organizzazioneDellaSessione(supabase: Supabase) {
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) return null;
  const { data: profilo } = await supabase
    .from("profili_utenti")
    .select("organizzazione_id")
    .eq("id", userId)
    .maybeSingle();
  return profilo?.organizzazione_id ?? null;
}
