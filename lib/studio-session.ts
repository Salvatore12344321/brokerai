import { createServerSupabase } from "@/lib/supabase-server";

export const orphanAccessError =
  "Questo accesso non è collegato a un'agenzia. Registrati di nuovo oppure entra con l'email dell'agenzia.";

export async function requireStudioAccess() {
  const supabase = await createServerSupabase();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) return { ok: false as const, orphan: false, supabase };

  const progettista = (await supabase.rpc("sono_progettista")).data === true;
  if (progettista) return { ok: true as const, orphan: false, supabase, progettista: true };

  const { data: profilo } = await supabase
    .from("profili_utenti")
    .select("organizzazione_id")
    .eq("id", userId)
    .maybeSingle();
  if (!profilo?.organizzazione_id) {
    await supabase.auth.signOut();
    return { ok: false as const, orphan: true, supabase };
  }
  return { ok: true as const, orphan: false, supabase, progettista: false };
}
