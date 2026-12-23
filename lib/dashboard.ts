import type { AgencySeat } from "@/lib/mandate";
import { normalizeLabel, romeMonthRange } from "@/lib/policy";
import { createServerSupabase } from "@/lib/supabase-server";

export type StudioState = {
  signedIn: boolean;
  email: string | null;
  organizzazione: string | null;
  rui?: string | null;
  setupCompletato?: boolean;
  sede?: AgencySeat | null;
};

export type DashboardStats = {
  polizzeAttive: number;
  premiIncassati: number;
  sinistriAperti: number;
  provvigioniMese: number;
};

export const emptyStats: DashboardStats = {
  polizzeAttive: 0,
  premiIncassati: 0,
  sinistriAperti: 0,
  provvigioniMese: 0,
};

export async function loadDashboard() {
  const studio: StudioState = {
    signedIn: false,
    email: null,
    organizzazione: null,
  };
  try {
    const supabase = await createServerSupabase();
    const { data } = await supabase.auth.getClaims();
    const userId = data?.claims?.sub;
    if (!userId) return { studio, stats: emptyStats };

    studio.signedIn = true;
    studio.email = typeof data.claims.email === "string" ? data.claims.email : null;

    const { data: profilo } = await supabase
      .from("profili_utenti")
      .select("organizzazione_id")
      .eq("id", userId)
      .maybeSingle();

    if (!profilo?.organizzazione_id) return { studio, stats: emptyStats };

    const rich = await supabase
      .from("organizzazioni")
      .select("nome, rui, denominazione_rui, indirizzo, cap, comune, provincia, setup_completato")
      .eq("id", profilo.organizzazione_id)
      .maybeSingle();
    const organizzazione = rich.error
      ? (
          await supabase.from("organizzazioni").select("nome").eq("id", profilo.organizzazione_id).maybeSingle()
        ).data
      : rich.data;
    studio.organizzazione = organizzazione?.nome ?? null;
    studio.rui = rich.error ? null : rich.data?.rui || null;
    studio.setupCompletato = rich.error ? true : rich.data?.setup_completato !== false;
    studio.sede = rich.error
      ? null
      : {
          denominazione: rich.data?.denominazione_rui || rich.data?.nome || "",
          indirizzo: rich.data?.indirizzo ?? "",
          cap: rich.data?.cap ?? "",
          comune: rich.data?.comune ?? "",
          provincia: rich.data?.provincia ?? "",
        };

    const month = romeMonthRange();
    const [{ count: attive }, incassi, { count: aperti }, monthPolicies, regole] = await Promise.all([
      supabase.from("polizze").select("id", { count: "exact", head: true }).eq("stato", "attiva"),
      loadCollectedPremiums(supabase),
      supabase.from("sinistri").select("id", { count: "exact", head: true }).eq("stato", "aperto"),
      supabase
        .from("polizze")
        .select("compagnia, prodotto, premio_netto_rca, premio_netto_accessorie, decorrenza")
        .gte("decorrenza", month.start)
        .lt("decorrenza", month.next),
      supabase
        .from("regole_provvigionali")
        .select("compagnia, prodotto, ramo_prodotto, percentuale, percentuale_accessorie"),
    ]);

    const premiIncassati = incassi;
    const rules = regole.data ?? [];
    const provvigioniMese = (monthPolicies.data ?? []).reduce((sum, policy) => {
      const rule = rules.find(
        (item) =>
          normalizeLabel(item.compagnia) === normalizeLabel(policy.compagnia) &&
          normalizeLabel(item.prodotto || item.ramo_prodotto) === normalizeLabel(policy.prodotto),
      );
      if (!rule) return sum;
      const rca = (Number(policy.premio_netto_rca) * Number(rule.percentuale)) / 100;
      const accessorie = (Number(policy.premio_netto_accessorie) * Number(rule.percentuale_accessorie)) / 100;
      return sum + rca + accessorie;
    }, 0);

    return {
      studio,
      stats: {
        polizzeAttive: attive ?? 0,
        premiIncassati,
        sinistriAperti: aperti ?? 0,
        provvigioniMese,
      },
    };
  } catch {
    return { studio, stats: emptyStats };
  }
}

async function loadCollectedPremiums(supabase: Awaited<ReturnType<typeof createServerSupabase>>) {
  const cash = await supabase.from("polizze").select("importo_cassa").not("data_incasso", "is", null);
  if (!cash.error) {
    return (cash.data ?? []).reduce((sum, row) => sum + Number(row.importo_cassa ?? 0), 0);
  }
  const gross = await supabase.from("polizze").select("premio_lordo").not("data_incasso", "is", null);
  return (gross.data ?? []).reduce((sum, row) => sum + Number(row.premio_lordo ?? 0), 0);
}
