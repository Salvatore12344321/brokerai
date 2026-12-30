import { cacheLife, cacheTag, io } from "next/cache";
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

const RICERCHE = [
  "assicurazioni OR IVASS OR polizza when:2d",
  "ANIA OR \"RC Auto\" OR \"intermediari assicurativi\" when:2d",
].map(
  (query) =>
    "https://news.google.com/rss/search?q=" + encodeURIComponent(query) + "&hl=it&gl=IT&ceid=IT:it",
);

export const TAG_NOTIZIE_WEB = "notizie-web";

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
  for (let tentativo = 0; tentativo < 2; tentativo += 1) {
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
        if (tentativo === 1) return [];
        continue;
      }
      const data = (await risposta.json()) as Notizia[];
      if (!Array.isArray(data)) {
        console.error("lettura notizie: risposta non valida");
        return [];
      }
      return data;
    } catch (errore) {
      console.error("lettura notizie", dettaglioErrore(errore));
      if (tentativo === 1) return [];
    }
  }
  return [];
}

export async function leggiNotizieTicker(): Promise<Notizia[]> {
  const [salvate, web] = await Promise.all([leggiUltimeNotizie(), leggiNotizieWeb()]);
  const viste = new Set<string>();
  const unite: Notizia[] = [];
  for (const notizia of [...web, ...salvate]) {
    const chiave = notizia.titolo.toLocaleLowerCase("it");
    if (!notizia.titolo || !notizia.url || viste.has(chiave) || viste.has(notizia.url)) continue;
    viste.add(chiave);
    viste.add(notizia.url);
    unite.push(notizia);
    if (unite.length === 16) break;
  }
  return unite;
}

async function leggiNotizieWeb(): Promise<Notizia[]> {
  const chiave = oraNotizieWeb();
  try {
    return await leggiNotizieWebSlot(chiave);
  } catch {
    return (await scaricaNotizieWeb()) ?? [];
  }
}

async function leggiNotizieWebSlot(slot: string): Promise<Notizia[]> {
  "use cache";
  cacheTag(TAG_NOTIZIE_WEB);
  cacheLife({
    stale: 300,
    revalidate: 60 * 60,
    expire: 60 * 60 * 3,
  });
  void slot;
  const notizie = await scaricaNotizieWeb();
  if (!notizie) throw new Error("Notizie dal web non disponibili");
  return notizie;
}

async function scaricaNotizieWeb(): Promise<Notizia[] | null> {
  const voci = await cercaNotizieWeb(12);
  if (!voci) return null;
  return voci.map((voce, indice) => ({
    id: -(indice + 1),
    titolo: voce.titolo,
    sommario: voce.estratto,
    url: voce.url,
    data_pubblicazione: dataIso(voce.data),
  }));
}

function oraNotizieWeb(adesso = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Rome",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).format(adesso);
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

  let ultimoErrore = "Aggiornamento notizie non riuscito.";
  for (let tentativo = 0; tentativo < 2; tentativo += 1) {
    try {
      const grezze = await cercaNotizie();
      if (grezze.length === 0) {
        ultimoErrore = "Nessuna notizia recente trovata nel feed pubblico.";
        continue;
      }
      const riassunte = await riassumiNotizie(grezze);
      const conteggio = await supabase.from("notizie").select("id", { count: "exact", head: true });
      if (conteggio.error) {
        ultimoErrore = conteggio.error.message;
        continue;
      }
      if ((conteggio.count ?? 0) > 12) {
        const pulizia = await supabase.rpc("pulisci_notizie_cron", { p_segreto: segreto });
        if (pulizia.error) {
          if (/pulisci_notizie_cron|schema cache/i.test(pulizia.error.message)) {
            return { ok: false, error: "Esegui supabase_migration_notizie.sql nel SQL Editor di Supabase." };
          }
          ultimoErrore = pulizia.error.message;
          continue;
        }
      }
      const salvate = await supabase.rpc("salva_notizie_cron", { p_righe: riassunte, p_segreto: segreto });
      if (salvate.error) {
        ultimoErrore = salvate.error.message;
        continue;
      }
      const numero = Number(salvate.data ?? riassunte.length);
      await registraLogNotizie(supabase, segreto, "ok", numero, `Aggiornamento notizie completato: ${numero}.`);
      return { ok: true, salvate: numero };
    } catch (errore) {
      ultimoErrore = errore instanceof Error ? errore.message : "Aggiornamento notizie non riuscito.";
    }
  }
  return { ok: false, error: ultimoErrore };
}

async function cercaNotizie(): Promise<VoceGrezza[]> {
  const voci = await cercaNotizieWeb(8);
  if (!voci) throw new Error("Il feed pubblico delle notizie non è raggiungibile.");
  return voci;
}

async function cercaNotizieWeb(limite: number): Promise<VoceGrezza[] | null> {
  const feed = await Promise.all(RICERCHE.map((url) => scaricaFeed(url)));
  if (feed.every((xml) => !xml)) return null;

  const voci: VoceGrezza[] = [];
  const visti = new Set<string>();
  for (const xml of feed) {
    if (!xml) continue;
    for (const blocco of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
      const item = blocco[1] ?? "";
      const titolo = pulisci(testoTag(item, "title"));
      const url = pulisci(testoTag(item, "link"));
      if (!titolo || !url.startsWith("https://") || visti.has(url) || !notiziaAssicurativa(titolo)) continue;
      visti.add(url);
      voci.push({
        titolo,
        estratto: pulisci(testoTag(item, "description")).slice(0, 240),
        url,
        data: pulisci(testoTag(item, "pubDate")),
      });
    }
  }

  return voci
    .sort((a, b) => new Date(b.data).getTime() - new Date(a.data).getTime())
    .slice(0, limite);
}

async function scaricaFeed(url: string) {
  for (let tentativo = 0; tentativo < 2; tentativo += 1) {
    try {
      const risposta = await fetch(url, {
        headers: { Accept: "application/rss+xml, application/xml, text/xml" },
        signal: AbortSignal.timeout(12_000),
      });
      if (!risposta.ok) {
        if (tentativo === 1) return null;
        continue;
      }
      return await risposta.text();
    } catch {
      if (tentativo === 1) return null;
    }
  }
  return null;
}

function notiziaAssicurativa(titolo: string) {
  if (/basket|calcio|partita|serie [abc]\b/i.test(titolo)) return false;
  return /assicur|ivass|polizz|\brca\b|rc auto|sinistr|intermediar|\bania\b|\brui\b|catastrof/i.test(titolo);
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
