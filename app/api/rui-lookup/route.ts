import { collaborazioneGiaRegistrata } from "@/lib/anagrafiche";
import { organizzazioneDellaSessione } from "@/lib/rete-caricata";
import { lookupRui, matchPrintedIntermediary, mismatchMessage, normalizeRui, registrationCompanies, isDesignerIdentity } from "@/lib/rui";
import { createServerSupabase } from "@/lib/supabase-server";

export async function GET(request: Request) {
  const supabase = await createServerSupabase();
  if (await organizzazioneDellaSessione(supabase)) {
    return Response.json(
      { error: "Il registro RUI si consulta solo in registrazione." },
      { status: 403 },
    );
  }

  const url = new URL(request.url);
  const nome = url.searchParams.get("nome")?.trim() ?? "";
  const cognome = url.searchParams.get("cognome")?.trim() ?? "";
  if (isDesignerIdentity(nome, cognome)) {
    return Response.json({ progettista: true, denominazione: "BrokerAI", societa: ["BrokerAI"] });
  }
  const denominazione = url.searchParams.get("denominazione")?.trim() ?? "";
  if (denominazione) {
    try {
      const indirizzo = url.searchParams.get("indirizzo")?.trim() ?? "";
      const match = indirizzo
        ? await matchPrintedIntermediary(denominazione, indirizzo).catch(() => null)
        : null;
      const resolved =
        match?.rui
          ? match
          : indirizzo
            ? await matchPrintedIntermediary(denominazione, indirizzo, { bypassCache: true }).catch(() => null)
            : null;
      if (resolved?.rui) return Response.json({ ...resolved, origine: "rui" });
      const salvata = await collaborazioneGiaRegistrata(denominazione);
      if (salvata?.rui) return Response.json(salvata);
      return Response.json(
        { error: `Non ho trovato un RUI univoco per «${denominazione}». Digita il codice RUI stampato in quietanza.` },
        { status: 404 },
      );
    } catch {
      return Response.json(
        { error: "Il registro RUI non è raggiungibile in questo momento. Riprova tra poco." },
        { status: 503 },
      );
    }
  }

  const rui = normalizeRui(url.searchParams.get("rui") ?? "");
  if (!rui) {
    return Response.json(
      { error: "Il RUI deve essere la lettera di sezione seguita dalle cifre, ad esempio A000123456. Per la prova usa 000000." },
      { status: 400 },
    );
  }

  try {
    if (nome || cognome) {
      const societa = await registrationCompanies(rui, nome, cognome);
      if (!societa) return Response.json({ error: mismatchMessage }, { status: 404 });
      return Response.json({ denominazione: societa.join(" · "), societa });
    }
    const profile = await lookupRui(rui);
    if (!profile) return Response.json({ error: mismatchMessage }, { status: 404 });
    return Response.json(profile);
  } catch {
    return Response.json(
      { error: "Il registro RUI non è raggiungibile in questo momento. Riprova tra poco." },
      { status: 503 },
    );
  }
}
