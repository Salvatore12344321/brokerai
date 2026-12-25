import { io } from "next/cache";
import { createCronSupabase } from "@/lib/supabase-cron";

export type Notizia = {
  id: number;
  titolo: string;
  sommario: string;
  url: string;
  data_pubblicazione: string;
};

type VoceGrezza = {
  titolo: string;
  estratto: string;
  url: string;
  data: string;
};

export type EsitoAggiornamento =
  | { ok: true; salvate: number; saltato?: string }
  | { ok: false; error: string };

const RICERCA =
  "https://news.google.com/rss/search?q=" +
  encodeURIComponent("assicurazioni OR IVASS OR polizza when:2d") +
  "&hl=it&gl=IT&ceid=IT:it";

function dettaglioErrore(errore: unknown) {
  if (!(errore instanceof Error)) return "errore sconosciuto";
  const causa = errore.cause;
  if (causa && typeof causa === "object") {
    const codice = "code" in causa && causa.code ? String(causa.code) : "";
    const messaggio = "message" in causa && causa.message ? String(causa.message) : "";
    return [errore.message, codice, messaggio].filter(Boolean).join(" | ");
  }
  return errore.message;
}

export async function leggiUltimeNotizie(): Promise<Notizia[]> {
  await io();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim().replace(/^["']|["']$/g, "");
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim().replace(/^["']|["']$/g, "");
  if (!url || !key) {
    console.error("lettura notizie: mancano le variabili Supabase");
    return [];
  }
  try {
    const risposta = await fetch(
      `${url.replace(/\/$/, "")}/rest/v1/notizie?select=id,titolo,sommario,url,data_pubblicazione&order=data_pubblicazione.desc&limit=12`,
      {
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
          Accept: "application/json",
        },
        cache: "no-store",
      },
    );
    if (!risposta.ok) {
      console.error("lettura notizie", risposta.status);
      return [];
    }
    const data = (await risposta.json()) as Notizia[];
    if (!Array.isArray(data)) {
      console.error("lettura notizie: risposta non valida");
      return [];
    }
    return data;
  } catch (errore) {
    console.error("lettura notizie", dettaglioErrore(errore));
    return [];
  }
}

async function registraLogNotizie(
  supabase: NonNullable<ReturnType<typeof createCronSupabase>>,
  segreto: string,
  esito: "ok" | "saltato",
  salvate: number,
  messaggio: string,
) {
  const log = await supabase.rpc("registra_log_notizie_cron", {
    p_segreto: segreto,
    p_esito: esito,
    p_salvate: salvate,
    p_messaggio: messaggio,
  });
  if (log.error) console.error("notizie cron: log non salvato", log.error.message);
}

export async function eseguiAggiornamentoNotizie(segreto: string): Promise<EsitoAggiornamento> {
  const supabase = createCronSupabase();
  if (!supabase) return { ok: false, error: "Mancano le variabili Supabase sul server." };
  const ultimo = await supabase
    .from("attivazioni_gestionale")
    .select("ultimo_aggiornamento")
    .eq("chiave", "notizie")
    .maybeSingle();
  if (ultimo.error) {
    if (/attivazioni_gestionale|schema cache|notizie/i.test(ultimo.error.message)) {
      return { ok: false, error: "Esegui supabase_migration_notizie.sql nel SQL Editor di Supabase." };
    }
    return { ok: false, error: ultimo.error.message };
  }
  const quando = ultimo.data?.ultimo_aggiornamento ? new Date(ultimo.data.ultimo_aggiornamento).getTime() : 0;
  if (quando && Date.now() - quando < 30 * 60 * 1000) {
    const saltato = "Ultimo aggiornamento avvenuto meno di 30 minuti fa.";
    await registraLogNotizie(supabase, segreto, "saltato", 0, saltato);
    return { ok: true, salvate: 0, saltato };
  }

  const prenota = await supabase.rpc("prenota_notizie_cron", { p_segreto: segreto });
  if (prenota.error) {
    if (/prenota_notizie_cron|schema cache|cron_notizie/i.test(prenota.error.message)) {
      return { ok: false, error: "Esegui supabase_migration_notizie.sql e salva CRON_SECRET nella tabella privata." };
    }
    return { ok: false, error: prenota.error.message };
  }
  if (prenota.data === "attendi") {
    const saltato = "Ultimo aggiornamento avvenuto meno di 30 minuti fa.";
    await registraLogNotizie(supabase, segreto, "saltato", 0, saltato);
    return { ok: true, salvate: 0, saltato };
  }
  if (prenota.data !== "ok") return { ok: false, error: "Aggiornamento notizie non riuscito." };

  try {
    const grezze = await cercaNotizie();
    if (grezze.length === 0) return { ok: false, error: "Nessuna notizia recente trovata nel feed pubblico." };
    const riassunte = await riassumiNotizie(grezze);
    const conteggio = await supabase.from("notizie").select("id", { count: "exact", head: true });
    if (conteggio.error) return { ok: false, error: conteggio.error.message };
    if ((conteggio.count ?? 0) > 12) {
      const pulizia = await supabase.rpc("pulisci_notizie_cron", { p_segreto: segreto });
      if (pulizia.error) {
        if (/pulisci_notizie_cron|schema cache/i.test(pulizia.error.message)) {
          return { ok: false, error: "Esegui supabase_migration_notizie.sql nel SQL Editor di Supabase." };
        }
        return { ok: false, error: pulizia.error.message };
      }
    }
    const salvate = await supabase.rpc("salva_notizie_cron", { p_righe: riassunte, p_segreto: segreto });
    if (salvate.error) return { ok: false, error: salvate.error.message };
    const numero = Number(salvate.data ?? riassunte.length);
    await registraLogNotizie(supabase, segreto, "ok", numero, `Aggiornamento notizie completato: ${numero}.`);
    return { ok: true, salvate: numero };
  } catch (errore) {
    const messaggio = errore instanceof Error ? errore.message : "Aggiornamento notizie non riuscito.";
    return { ok: false, error: messaggio };
  }
}

async function cercaNotizie(): Promise<VoceGrezza[]> {
  const response = await fetch(RICERCA, {
    headers: { Accept: "application/rss+xml, application/xml, text/xml" },
    signal: AbortSignal.timeout(12_000),
    cache: "no-store",
  });
  if (!response.ok) throw new Error("Il feed pubblico delle notizie non è raggiungibile.");
  const xml = await response.text();
  const voci: VoceGrezza[] = [];
  const visti = new Set<string>();
  for (const blocco of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const item = blocco[1] ?? "";
    const titolo = pulisci(testoTag(item, "title"));
    const url = pulisci(testoTag(item, "link"));
    if (!titolo || !url.startsWith("https://") || visti.has(url)) continue;
    visti.add(url);
    voci.push({
      titolo,
      estratto: pulisci(testoTag(item, "description")).slice(0, 240),
      url,
      data: pulisci(testoTag(item, "pubDate")),
    });
    if (voci.length >= 8) break;
  }
  return voci;
}

async function riassumiNotizie(voci: VoceGrezza[]) {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  if (!apiKey) throw new Error("Manca la chiave Gemini.");
  const prompt = [
    "Riassumi in italiano, breve e professionale, queste notizie assicurative.",
    "Usa solo titolo ed estratto. Non inventare dati.",
    "Scegli al massimo 6 notizie. Copia il titolo originale senza modificarlo.",
    "Rispondi solo con un array JSON di oggetti con i campi titolo e sommario.",
    JSON.stringify(voci.map((voce) => ({ titolo: voce.titolo, estratto: voce.estratto }))),
  ].join("\n");

  for (const model of ["gemini-1.5-flash", "gemini-3.5-flash-lite"]) {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        signal: AbortSignal.timeout(20_000),
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.2, responseMimeType: "application/json", maxOutputTokens: 1200 },
        }),
      },
    );
    if (response.status === 429) throw new Error("Quota Gemini esaurita. Le notizie restano quelle già salvate.");
    if (!response.ok) continue;
    const payload = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const raw = payload.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("\n") ?? "";
    const parsed = leggiRiassunti(raw, voci);
    if (parsed.length > 0) return parsed;
  }
  throw new Error("Gemini non ha restituito un riassunto utilizzabile.");
}

function leggiRiassunti(raw: string, voci: VoceGrezza[]) {
  const inizio = raw.indexOf("[");
  const fine = raw.lastIndexOf("]");
  if (inizio < 0 || fine <= inizio) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.slice(inizio, fine + 1));
  } catch {
    return [];
  }
  const righe = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === "object" && Array.isArray((parsed as { notizie?: unknown }).notizie)
      ? ((parsed as { notizie: unknown[] }).notizie)
      : [];
  if (righe.length === 0) return [];
  const usate = new Set<string>();
  const out: Array<{ titolo: string; sommario: string; url: string; data_pubblicazione: string }> = [];
  for (const [indice, voce] of righe.entries()) {
    if (!voce || typeof voce !== "object") continue;
    const riga = voce as Record<string, unknown>;
    const titolo = typeof riga.titolo === "string" ? riga.titolo.trim() : "";
    const sommario = typeof riga.sommario === "string" ? riga.sommario.trim() : "";
    if (!sommario) continue;
    const fonte =
      voci.find((candidata) => !usate.has(candidata.url) && typeof riga.url === "string" && candidata.url === riga.url) ??
      voci.find((candidata) => !usate.has(candidata.url) && titolo && candidata.titolo === titolo) ??
      voci.find((candidata) => !usate.has(candidata.url) && titolo && (candidata.titolo.includes(titolo) || titolo.includes(candidata.titolo))) ??
      voci[indice];
    if (!fonte || usate.has(fonte.url)) continue;
    usate.add(fonte.url);
    out.push({
      titolo: (titolo || fonte.titolo).slice(0, 140),
      sommario: sommario.slice(0, 240),
      url: fonte.url,
      data_pubblicazione: dataIso(fonte.data),
    });
    if (out.length === 6) break;
  }
  return out;
}

function dataIso(value: string) {
  const data = new Date(value);
  return Number.isNaN(data.getTime()) ? new Date().toISOString() : data.toISOString();
}

function testoTag(xml: string, tag: string) {
  const match = xml.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, "i"));
  return match?.[1] ?? "";
}

function pulisci(value: string) {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}
