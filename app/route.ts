import { NextResponse } from "next/server";
import { completaSetupRui, importaReteRui } from "@/app/actions/rui";
import { organizzazioneDellaSessione, reteAgenziaGiaCaricata } from "@/lib/rete-caricata";
import { createServerSupabase } from "@/lib/supabase-server";

function vai(request: Request, path: string) {
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? new URL(request.url).host;
  const proto = request.headers.get("x-forwarded-proto") ?? "http";
  return new NextResponse(null, {
    status: 303,
    headers: { Location: `${proto}://${host}${path}` },
  });
}

const avvisi: Record<string, string> = {
  "Il registro RUI non è raggiungibile in questo momento. Riprova tra poco.": "registro",
  "Nessuna corrispondenza trovata nel registro RUI per il nominativo indicato": "nessuna",
  "Accedi all'agenzia per completare il setup.": "accesso",
  "Sull'agenzia non c'è un numero RUI. L'anagrafica che hai salvato resta com'è.": "rui",
};

function codice(error: string) {
  return avvisi[error] ?? (error.includes("supabase_migration_rui_motore") ? "schema" : "altro");
}

export async function POST(request: Request) {
  const form = await request.formData();
  if (form.get("azione") === "dashboard") {
    const result = await completaSetupRui();
    if (!result.ok) return vai(request, `/?avviso=${codice(result.error)}`);
    return vai(request, "/");
  }

  const supabase = await createServerSupabase();
  const organizzazioneId = await organizzazioneDellaSessione(supabase);
  if (organizzazioneId && (await reteAgenziaGiaCaricata(supabase, organizzazioneId))) {
    return vai(request, "/anagrafiche");
  }

  const result = await importaReteRui();
  if (!result.ok) {
    const referer = request.headers.get("referer") || "";
    const suAnagrafiche = referer.includes("/anagrafiche");
    return vai(request, suAnagrafiche ? `/anagrafiche?avviso=${codice(result.error)}` : `/?avviso=${codice(result.error)}`);
  }
  // Setup già chiuso in importaReteRui: vai alle anagrafiche, non alla maschera di primo accesso.
  return vai(request, `/anagrafiche?importati=${result.imported ?? 0}`);
}
