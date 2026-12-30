import { cacheLife, cacheTag } from "next/cache";

export type VocePortale = {
  titolo: string;
  url: string;
  data: string;
};

export type RivistaPortale = {
  sezione: string;
  nome: string;
  numero: string;
  url: string;
  copertina: string;
};

export type FontiPortale = {
  ivass: VocePortale[];
  ania: VocePortale[];
};

type RivistePortale = {
  riviste: RivistaPortale[];
  downloadBroker: string;
};

const DOWNLOAD_BROKER = "https://aiba.it/download/broker-num-196/?wpdmdl=19697";

export const TAG_FONTI_PORTALE = "fonti-portale";

const FINESTRA_GIORNI = 10;
const GIORNO_MS = 24 * 60 * 60 * 1000;
const INTESTAZIONI = {
  Accept: "application/rss+xml, application/xml, text/xml, text/html",
  "User-Agent": "BrokerAI/1.0 (portale informativo)",
};

const INTESTAZIONI_ANIA = {
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "it-IT,it;q=0.9",
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
};

const RIVISTA_AGENTE: RivistaPortale = {
  sezione: "SNA",
  nome: "L'Agente di Assicurazione",
  numero: "Ultimo numero",
  url: "https://snaservice.it/lagente-di-assicurazione/",
  copertina: "/copertine/agente.jpg",
};

const RIVISTA_AIBA: RivistaPortale = {
  sezione: "AIBA",
  nome: "Broker",
  numero: "Ultimo numero",
  url: "/riviste/broker.pdf",
  copertina: "/copertine/broker.jpg",
};

function slotFontiPortale(adesso = new Date()) {
  const giorno = giornoRoma(adesso);
  const ora = oraRoma(adesso);
  if (ora >= 15) return `${giorno}T15`;
  if (ora >= 9) return `${giorno}T09`;
  return `${giornoPrecedenteRoma(giorno)}T15`;
}

export async function leggiFontiPortale(): Promise<FontiPortale> {
  const chiave = `${slotFontiPortale()}|${FINESTRA_GIORNI}|fonti8`;
  try {
    return await leggiFontiPortaleSlot(chiave);
  } catch {
    const fresche = await leggiFontiPortaleFresche(chiave);
    return { ivass: fresche.ivass ?? [], ania: fresche.ania ?? [] };
  }
}

async function leggiFontiPortaleSlot(slot: string): Promise<FontiPortale> {
  "use cache: remote";
  cacheTag(TAG_FONTI_PORTALE);
  cacheLife({
    stale: 300,
    revalidate: 60 * 60 * 20,
    expire: 60 * 60 * 36,
  });

  const fonti = await leggiFontiPortaleFresche(slot);
  if (!fonti.ivass || !fonti.ania) throw new Error("Fonti IVASS e ANIA non disponibili");
  return { ivass: fonti.ivass, ania: fonti.ania };
}

async function leggiFontiPortaleFresche(slot: string): Promise<{
  ivass: VocePortale[] | null;
  ania: VocePortale[] | null;
}> {
  const oggi = slot.slice(0, 10);
  const [ivass, ania] = await Promise.all([leggiIvass(oggi), leggiAnia(oggi)]);
  return { ivass, ania };
}

export async function leggiRivistePortale(): Promise<RivistaPortale[]> {
  const dati = await leggiRivisteAggiornate();
  return dati.riviste;
}

async function leggiRivisteAggiornate(): Promise<RivistePortale> {
  "use cache";
  cacheLife("days");

  const [agente, aiba] = await Promise.all([leggiUltimoAgente(), leggiUltimoAiba()]);
  return {
    riviste: [agente.rivista, aiba.rivista],
    downloadBroker: aiba.download,
  };
}

async function leggiIvass(oggi: string): Promise<VocePortale[] | null> {
  const ufficiali = await leggiIvassUfficiale(oggi);
  if (ufficiali) return collegaPdf(ufficiali, "ivass");
  console.error("IVASS ufficiale non disponibile");
  const pubbliche = await leggiGoogleFonte(oggi, "site:ivass.it when:10d", "ivass.it", true);
  return pubbliche ? collegaPdf(pubbliche, "ivass") : null;
}

async function leggiIvassUfficiale(oggi: string): Promise<VocePortale[] | null> {
  const [xml, comunicati, home] = await Promise.all([
    scarica("https://www.ivass.it/util/index.rss.html?lingua=it"),
    scarica("https://www.ivass.it/media/comunicati/"),
    scarica("https://www.ivass.it/"),
  ]);

  const notizie = home ? vociNotizieIvass(home) : [];
  const elencoComunicati = comunicati ? vociComunicatiIvass(comunicati) : [];
  const rss = xml ? vociRss(xml) : [];
  if (notizie.length === 0 && elencoComunicati.length === 0 && rss.length === 0) return null;

  const viste = new Set<string>();
  const voci: VocePortale[] = [];

  for (const voce of notizie) {
    if (!recenteGiorno(voce.giorno, oggi) || !sitoUfficiale(voce.url, "www.ivass.it")) continue;
    aggiungiVoce(voci, viste, voce);
  }

  for (const voce of elencoComunicati) {
    if (!recenteGiorno(voce.giorno, oggi) || !sitoUfficiale(voce.url, "www.ivass.it")) continue;
    aggiungiVoce(voci, viste, voce);
  }

  const rssRecenti = rss
    .filter((voce) => recente(voce.data, oggi) && sitoUfficiale(voce.url, "www.ivass.it"))
    .map((voce) => ({ ...voce, titolo: pulisciTitoloIvass(voce.titolo) }));
  const rilevanti = rssRecenti.filter((voce) => voceIvassRilevante(voce.categoria, voce.titolo));
  for (const voce of rilevanti.length > 0 ? rilevanti : rssRecenti) {
    aggiungiVoce(voci, viste, senzaCategoria(voce));
  }

  return voci.sort((a, b) => new Date(b.data).getTime() - new Date(a.data).getTime()).slice(0, 8);
}

function vociNotizieIvass(html: string): Array<VocePortale & { giorno: string }> {
  const voci: Array<VocePortale & { giorno: string }> = [];
  for (const blocco of html.matchAll(/<li class="news">([\s\S]*?)<\/li>/g)) {
    const item = blocco[1] ?? "";
    const href = pulisci(item.match(/href="([^"]+)"/i)?.[1] ?? "").replace(/\s+/g, "");
    const titolo = pulisci(item.match(/<a\b[^>]*>([\s\S]*?)<\/a>/i)?.[1] ?? "");
    const giorno = giornoItaliano(pulisci(item.match(/<div class="news-date">([\s\S]*?)<\/div>/i)?.[1] ?? ""));
    const url = indirizzoIvass(href);
    if (!titolo || !url || !giorno) continue;
    voci.push({ titolo, url, data: `${giorno}T12:00:00`, giorno });
  }
  return voci;
}

function vociComunicatiIvass(html: string): Array<VocePortale & { giorno: string }> {
  const voci: Array<VocePortale & { giorno: string }> = [];
  for (const blocco of html.matchAll(/<li>([\s\S]*?)<\/li>/g)) {
    const item = (blocco[1] ?? "").replace(/<span class="sr-only">[\s\S]*?<\/span>/gi, "");
    const href = pulisci(item.match(/href="([^"]+)"/i)?.[1] ?? "").replace(/\s+/g, "");
    const titolo = pulisci(item.match(/<span class="link-title">([\s\S]*?)<\/span>/i)?.[1] ?? "");
    const giorno = giornoItaliano(pulisci(item.match(/<span class="link-date">([\s\S]*?)<\/span>/i)?.[1] ?? ""));
    const url = indirizzoIvass(href);
    if (!titolo || !url || !giorno) continue;
    voci.push({ titolo, url, data: `${giorno}T12:00:00`, giorno });
  }
  return voci;
}

function aggiungiVoce(voci: VocePortale[], viste: Set<string>, voce: VocePortale) {
  const chiave = voce.titolo.toLocaleLowerCase("it");
  const url = chiaveUrl(voce.url);
  if (viste.has(chiave) || viste.has(url)) return;
  viste.add(chiave);
  viste.add(url);
  voci.push({ titolo: voce.titolo, url: voce.url, data: voce.data });
}

function indirizzoIvass(href: string) {
  if (href.startsWith("https://www.ivass.it/")) return href;
  if (href.startsWith("/")) return `https://www.ivass.it${href}`;
  return "";
}

function chiaveUrl(url: string) {
  try {
    const indirizzo = new URL(url);
    return `${indirizzo.hostname}${indirizzo.pathname}`.replace(/\/$/, "");
  } catch {
    return url;
  }
}

function sitoUfficiale(url: string, host: string) {
  try {
    return new URL(url).hostname === host;
  } catch {
    return false;
  }
}

async function leggiAnia(oggi: string): Promise<VocePortale[] | null> {
  const ufficiali = await leggiAniaUfficiale(oggi);
  if (ufficiali) return collegaPdf(ufficiali, "ania");
  console.error("ANIA ufficiale non disponibile");
  const pubbliche = await leggiGoogleFonte(oggi, "site:ania.it when:10d", "ania.it", false);
  if (!pubbliche) return null;
  const risolte = await risolviVociAnia(pubbliche);
  return risolte ? collegaPdf(risolte, "ania") : null;
}

async function leggiAniaUfficiale(oggi: string): Promise<VocePortale[] | null> {
  const rss = await leggiAniaRss(oggi);
  if (rss) return rss;
  return leggiAniaPagine(oggi);
}

async function leggiAniaRss(oggi: string): Promise<VocePortale[] | null> {
  const [news, comunicati, pubblicazioni] = await Promise.all([
    scarica("https://www.ania.it/news/feed/"),
    scarica("https://www.ania.it/comunicati/feed/"),
    scarica("https://www.ania.it/pubblicazioni/feed/"),
  ]);

  const lette = [news, comunicati, pubblicazioni].filter((xml): xml is string => Boolean(xml));
  if (lette.length === 0) return null;

  const viste = new Set<string>();
  const voci: VocePortale[] = [];
  let letteRss = 0;
  for (const xml of lette) {
    const rss = vociRss(xml);
    if (rss.length === 0) continue;
    letteRss += 1;
    for (const voce of rss) {
      if (!recente(voce.data, oggi) || !sitoAnia(voce.url)) continue;
      aggiungiVoce(voci, viste, senzaCategoria(voce));
    }
  }

  if (letteRss === 0) return null;

  return voci
    .sort((a, b) => new Date(b.data).getTime() - new Date(a.data).getTime())
    .slice(0, 8);
}

async function leggiAniaPagine(oggi: string): Promise<VocePortale[] | null> {
  const [news, comunicati, pubblicazioni] = await Promise.all([
    scarica("https://www.ania.it/news/"),
    scarica("https://www.ania.it/comunicati/"),
    scarica("https://www.ania.it/pubblicazioni/"),
  ]);

  const pagine = [news, comunicati, pubblicazioni].filter((html): html is string => Boolean(html));
  if (pagine.length === 0) return null;

  const viste = new Set<string>();
  const voci: VocePortale[] = [];
  let lette = 0;
  for (const html of pagine) {
    const elenco = vociElencoAnia(html);
    if (elenco.length === 0) continue;
    lette += 1;
    for (const voce of elenco) {
      if (!recenteGiorno(voce.giorno, oggi) || !sitoAnia(voce.url)) continue;
      aggiungiVoce(voci, viste, voce);
    }
  }
  if (lette === 0) return null;

  return voci
    .sort((a, b) => new Date(b.data).getTime() - new Date(a.data).getTime())
    .slice(0, 8);
}

function vociElencoAnia(html: string): Array<VocePortale & { giorno: string }> {
  const voci: Array<VocePortale & { giorno: string }> = [];
  const blocchi = [
    ...html.matchAll(
      /thumb-news-date">([\s\S]*?)<\/div>[\s\S]{0,400}?thumb-news-title">\s*<a href="([^"]+)">([\s\S]*?)<\/a>/g,
    ),
    ...html.matchAll(
      /thumb-pubblicazioni-date">([\s\S]*?)<\/div>[\s\S]{0,400}?thumb-pubblicazioni-title">\s*<a href="([^"]+)">([\s\S]*?)<\/a>/g,
    ),
  ];
  for (const blocco of blocchi) {
    const giorno = giornoItaliano(pulisci(blocco[1] ?? ""));
    const url = pulisci(blocco[2] ?? "");
    const titolo = pulisci(blocco[3] ?? "");
    if (!giorno || !titolo || !sitoAnia(url)) continue;
    voci.push({ titolo, url, data: `${giorno}T12:00:00`, giorno });
  }
  return voci;
}

function sitoAnia(url: string) {
  try {
    const host = new URL(url).hostname;
    return host === "www.ania.it" || host === "ania.it";
  } catch {
    return false;
  }
}

async function leggiUltimoAgente(): Promise<{ rivista: RivistaPortale }> {
  const html = await scarica(RIVISTA_AGENTE.url);
  if (!html) return { rivista: RIVISTA_AGENTE };
  const numeri = [...html.matchAll(/href="(https:\/\/www\.sfogliami\.it\/fl\/[^"]+)"[\s\S]{0,2500}?N\.\s*(\d+)/g)].map(
    (voce) => ({ url: voce[1] ?? "", numero: Number(voce[2]) }),
  );
  const ultimo = numeri.filter((voce) => voce.url && Number.isFinite(voce.numero)).sort((a, b) => b.numero - a.numero)[0];
  return {
    rivista: {
      ...RIVISTA_AGENTE,
      numero: ultimo ? `N. ${ultimo.numero}` : RIVISTA_AGENTE.numero,
      url: ultimo?.url ?? RIVISTA_AGENTE.url,
    },
  };
}

export async function indirizzoUltimoBroker() {
  const dati = await leggiRivisteAggiornate();
  return dati.downloadBroker;
}

async function leggiUltimoAiba(): Promise<{ rivista: RivistaPortale; download: string }> {
  const html = await scarica("https://aiba.it/archivio-rivista-broker/");
  if (!html) return { rivista: RIVISTA_AIBA, download: DOWNLOAD_BROKER };
  const numeri = [...html.matchAll(/Broker Num\.\s*(\d+)[\s\S]{0,800}?<p>([^<]+)<\/p>[\s\S]{0,700}?download\/broker-num-(\d+)\/\?wpdmdl=(\d+)/gi)];
  const ultimo = numeri
    .map((voce) => ({
      numero: Number(voce[1]),
      download: Number(voce[3]),
      id: voce[4] ?? "",
    }))
    .filter((voce) => Number.isFinite(voce.numero) && voce.id && voce.download === voce.numero)
    .sort((a, b) => b.numero - a.numero)[0];
  return {
    rivista: {
      ...RIVISTA_AIBA,
      numero: ultimo ? `N. ${ultimo.numero}` : RIVISTA_AIBA.numero,
    },
    download: ultimo ? `https://aiba.it/download/broker-num-${ultimo.numero}/?wpdmdl=${ultimo.id}` : DOWNLOAD_BROKER,
  };
}

async function leggiGoogleFonte(
  oggi: string,
  query: string,
  host: string,
  soloIvass: boolean,
): Promise<VocePortale[] | null> {
  const xml = await scarica(
    "https://news.google.com/rss/search?q=" + encodeURIComponent(query) + "&hl=it&gl=IT&ceid=IT:it",
  );
  if (!xml) return null;

  const viste = new Set<string>();
  const voci: VocePortale[] = [];
  let lette = 0;
  for (const blocco of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const item = blocco[1] ?? "";
    const titoloGrezzo = pulisci(testoTag(item, "title"));
    const url = pulisci(testoTag(item, "link"));
    const data = pulisci(testoTag(item, "pubDate"));
    const fonte = item.match(/<source[^>]*url="([^"]+)"/i)?.[1] ?? "";
    if (!titoloGrezzo || !url.startsWith("https://") || !data) continue;
    lette += 1;
    if (!fonteOspita(fonte, host) || !recente(data, oggi)) continue;
    const titolo = pulisciTitoloGoogle(titoloGrezzo, host);
    if (!titoloUtileGoogle(titolo, soloIvass)) continue;
    aggiungiVoce(voci, viste, { titolo, url, data });
  }
  if (lette === 0) return null;

  const rilevanti = soloIvass ? voci.filter((voce) => voceIvassRilevante("", voce.titolo)) : voci;
  return (rilevanti.length > 0 ? rilevanti : voci)
    .sort((a, b) => new Date(b.data).getTime() - new Date(a.data).getTime())
    .slice(0, 8);
}

function fonteOspita(url: string, host: string) {
  try {
    const hostname = new URL(url).hostname;
    return hostname === host || hostname.endsWith(`.${host}`);
  } catch {
    return false;
  }
}

function pulisciTitoloGoogle(titolo: string, host: string) {
  const marchio = host === "ivass.it" ? "IVASS" : "ANIA";
  const pulito = titolo
    .replace(new RegExp(`\\s+-\\s+${marchio}[\\s\\S]*$`, "i"), "")
    .replace(/^(?:ivass\s*-\s*)?comunicato stampa del \d{1,2} [a-zà]+ \d{4}\s+/i, "")
    .trim();
  if (pulito.length <= 140) return pulito;
  return `${pulito.slice(0, 137).replace(/\s+\S*$/, "")}…`;
}

function titoloUtileGoogle(titolo: string, soloIvass: boolean) {
  if (titolo.length < 18) return false;
  if (/^pagina\s+\d/i.test(titolo) || /^elenco\s+/i.test(titolo) || /^lista\s+/i.test(titolo)) return false;
  if (!soloIvass && /calendario dei lavori/i.test(titolo)) return false;
  return true;
}

const CONSENSO_GOOGLE = "SOCS=CAESHAgBEhJnd3NfMjAyNDA4MTUtMF9SQzIaAmVuIAEaBgiA_LyuBg";
const AGENTE_GOOGLE =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

async function risolviVociAnia(voci: VocePortale[]): Promise<VocePortale[] | null> {
  const risolte = await Promise.all(
    voci.map(async (voce) => {
      const url = await indirizzoUfficialeGoogle(voce.url);
      return url ? { ...voce, url } : null;
    }),
  );
  const ufficiali = risolte.filter((voce): voce is VocePortale => Boolean(voce));
  return ufficiali.length > 0 ? ufficiali : null;
}

async function indirizzoUfficialeGoogle(url: string): Promise<string | null> {
  const articleId = url.match(/\/articles\/([^?]+)/)?.[1];
  if (!articleId) return sitoAnia(url) ? url : null;

  for (let tentativo = 0; tentativo < 2; tentativo += 1) {
    try {
      const pagina = await fetch(url, {
        headers: {
          Accept: "text/html",
          "User-Agent": AGENTE_GOOGLE,
          Cookie: CONSENSO_GOOGLE,
        },
        signal: AbortSignal.timeout(15_000),
        cache: "no-store",
        redirect: "follow",
      });
      if (!pagina.ok) continue;
      const html = await pagina.text();
      const firma = html.match(/data-n-a-sg="([^"]+)"/)?.[1];
      const quando = html.match(/data-n-a-ts="([^"]+)"/)?.[1];
      const id = html.match(/data-n-a-id="([^"]+)"/)?.[1] ?? articleId;
      if (!firma || !quando) continue;

      const richiesta = JSON.stringify([
        "garturlreq",
        [
          ["X", "X", ["X", "X"], null, null, 1, 1, "US:en", null, 1, null, null, null, null, null, 0, 1],
          "X",
          "X",
          1,
          [1, 1, 1],
          1,
          1,
          null,
          0,
          0,
          null,
          0,
        ],
        id,
        Number(quando),
        firma,
      ]);
      const risposta = await fetch("https://news.google.com/_/DotsSplashUi/data/batchexecute", {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
          Referer: "https://news.google.com/",
          "User-Agent": AGENTE_GOOGLE,
          Cookie: CONSENSO_GOOGLE,
        },
        body: "f.req=" + encodeURIComponent(JSON.stringify([[["Fbv4je", richiesta, null, "1"]]])),
        signal: AbortSignal.timeout(15_000),
        cache: "no-store",
      });
      if (!risposta.ok) continue;
      const corpo = await risposta.text();
      const ufficiale = corpo.match(/garturlres\\",\\"(https:[^\\"]+)/)?.[1] ?? "";
      if (sitoAnia(ufficiale)) return ufficiale;
    } catch (errore) {
      console.error("ANIA link ufficiale", errore instanceof Error ? errore.message : "errore");
    }
  }
  return null;
}

async function collegaPdf(voci: VocePortale[], fonte: "ivass" | "ania") {
  const mappa = fonte === "ania" ? await mappaPdfPubblicazioni() : new Map<string, string>();
  return Promise.all(
    voci.map(async (voce) => ({
      ...voce,
      url: await indirizzoPdf(voce.url, fonte, 0, mappa),
    })),
  );
}

async function mappaPdfPubblicazioni() {
  const html = await scarica("https://www.ania.it/pubblicazioni/");
  const mappa = new Map<string, string>();
  if (!html) return mappa;

  for (const blocco of html.matchAll(/thumb-pubblicazioni-wrap[\s\S]*?(?=thumb-pubblicazioni-wrap|$)/gi)) {
    const testo = blocco[0] ?? "";
    const pagina = indirizzoAssoluto(
      testo.match(/thumb-pubblicazioni-title">\s*<a\b[^>]*href\s*=\s*(["'])([\s\S]*?)\1/i)?.[2] ?? "",
      "https://www.ania.it/pubblicazioni/",
    );
    const file = [...testo.matchAll(/<a\b[^>]*>/gi)]
      .filter((tag) => /thumb-pubblicazioni-view-file/i.test(tag[0] ?? ""))
      .map((tag) => pdfUfficiale(hrefDaTag(tag[0] ?? ""), pagina || "https://www.ania.it/", "ania"))
      .find(Boolean);
    if (pagina && file) mappa.set(chiaveUrl(pagina), file);
  }
  return mappa;
}

function pdfDaMappa(url: string, mappa: Map<string, string>) {
  const diretto = mappa.get(chiaveUrl(url));
  if (diretto) return diretto;
  const argomento = argomentoPagina(url);
  if (!argomento || argomento === "news" || argomento === "pubblicazioni") return "";
  return [...mappa.entries()].find(([pagina]) => pagina.includes(argomento))?.[1] ?? "";
}

async function indirizzoPdf(
  url: string,
  fonte: "ivass" | "ania",
  profondita = 0,
  mappa: Map<string, string> = new Map(),
): Promise<string> {
  if (ePdf(url) || profondita > 1) return url;
  if (fonte === "ivass" ? !sitoUfficiale(url, "www.ivass.it") : !sitoAnia(url)) return url;

  if (fonte === "ania") {
    const dallaMappa = pdfDaMappa(url, mappa);
    if (dallaMappa) return dallaMappa;
  }

  const html = await scarica(url);
  if (!html) return fonte === "ania" ? pdfDaMappa(url, mappa) || url : url;

  const pdf = pdfDallaPagina(html, url, fonte);
  if (pdf) return pdf;

  const successiva = paginaConDocumento(html, url, fonte);
  if (successiva && successiva !== url) return indirizzoPdf(successiva, fonte, profondita + 1, mappa);
  return url;
}

function pdfDallaPagina(html: string, base: string, fonte: "ivass" | "ania") {
  if (fonte === "ania") {
    const pdf = [...html.matchAll(/<a\b[^>]*>/gi)]
      .filter((tag) => /thumb-pubblicazioni-view-file/i.test(tag[0] ?? ""))
      .map((tag) => pdfUfficiale(hrefDaTag(tag[0] ?? ""), base, fonte))
      .filter(Boolean);
    const unici = [...new Set(pdf)];
    return unici.length === 1 ? unici[0] : "";
  }

  const stessaCartella = cartellaPagina(base);
  const pdf = hrefsDocumento(html)
    .map((voce) => pdfUfficiale(voce, base, fonte))
    .filter(Boolean);
  return pdf.find((voce) => voce.startsWith(stessaCartella)) ?? (pdf.length === 1 ? pdf[0] : "");
}

function paginaConDocumento(html: string, base: string, fonte: "ivass" | "ania") {
  if (fonte !== "ania") return "";
  const pubblicazioni = hrefsDocumento(html)
    .map((href) => indirizzoAssoluto(href, base))
    .filter((href) => pubblicazioneAnia(href) && href !== base);
  const argomento = argomentoPagina(base);
  const collegata = pubblicazioni.find((href) => argomento && href.includes(argomento));
  if (collegata) return collegata;
  return pubblicazioni.length === 1 ? pubblicazioni[0] : "";
}

function indirizzoAssoluto(href: string, base: string) {
  try {
    return new URL(href, base).href;
  } catch {
    return "";
  }
}

function pubblicazioneAnia(url: string) {
  try {
    const parti = new URL(url).pathname.replace(/\/$/, "").split("/").filter(Boolean);
    return parti[0] === "pubblicazioni" && parti.length >= 2 && parti[1] !== "p" && parti[1] !== "feed";
  } catch {
    return false;
  }
}

function argomentoPagina(url: string) {
  try {
    const parti = new URL(url).pathname.replace(/\/$/, "").split("/").filter(Boolean);
    return parti.at(-1) ?? "";
  } catch {
    return "";
  }
}

function hrefsDocumento(html: string) {
  return [...html.matchAll(/href\s*=\s*(["'])([\s\S]*?)\1/gi)].map((voce) =>
    (voce[2] ?? "").replace(/\s+/g, "").trim(),
  );
}

function hrefDaTag(tag: string) {
  return tag.match(/href\s*=\s*(["'])([\s\S]*?)\1/i)?.[2]?.replace(/\s+/g, "").trim() ?? "";
}

function pdfUfficiale(href: string, base: string, fonte: "ivass" | "ania") {
  try {
    const url = new URL(href.trim().replace(/&amp;/g, "&"), base).href;
    if (!ePdf(url) || /\/footer\//i.test(url)) return "";
    if (fonte === "ivass" ? !sitoUfficiale(url, "www.ivass.it") : !sitoAnia(url)) return "";
    return url;
  } catch {
    return "";
  }
}

function cartellaPagina(url: string) {
  try {
    const indirizzo = new URL(url);
    const percorso = indirizzo.pathname.replace(/\/index\.html$/i, "/").replace(/\/?$/, "/");
    return `${indirizzo.origin}${percorso}`;
  } catch {
    return url;
  }
}

function ePdf(url: string) {
  try {
    return new URL(url).pathname.toLowerCase().endsWith(".pdf");
  } catch {
    return /\.pdf(?:$|[?#])/i.test(url);
  }
}

function intestazioniFonte(url: string) {
  try {
    const host = new URL(url).hostname;
    if (host === "www.ania.it" || host === "ania.it") return INTESTAZIONI_ANIA;
  } catch {
    return INTESTAZIONI;
  }
  return INTESTAZIONI;
}

async function scarica(url: string) {
  for (let tentativo = 0; tentativo < 3; tentativo += 1) {
    try {
      const risposta = await fetch(url, {
        headers: intestazioniFonte(url),
        signal: AbortSignal.timeout(15_000),
        cache: "no-store",
        redirect: "follow",
      });
      if (!risposta.ok) {
        console.error("fonte portale", risposta.status, url);
        continue;
      }
      const testo = await risposta.text();
      if (testo.trim().length < 40 || /<title>\s*Just a moment/i.test(testo)) {
        console.error("fonte portale: risposta vuota", url);
        continue;
      }
      return testo;
    } catch (errore) {
      console.error("fonte portale", url, errore instanceof Error ? errore.message : "errore");
    }
  }
  return null;
}

type VoceRss = VocePortale & { categoria: string };

function vociRss(xml: string): VoceRss[] {
  const voci: VoceRss[] = [];
  for (const blocco of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const item = blocco[1] ?? "";
    const titolo = pulisci(testoTag(item, "title"));
    const url = pulisci(testoTag(item, "link"));
    const data = pulisci(testoTag(item, "pubDate"));
    if (!titolo || !url.startsWith("https://") || !data) continue;
    voci.push({
      titolo,
      url,
      data,
      categoria: pulisci(testoTag(item, "category")),
    });
  }
  return voci;
}

function recente(data: string, oggi: string) {
  const quando = new Date(data);
  if (Number.isNaN(quando.getTime())) return false;
  return recenteGiorno(giornoRoma(quando), oggi);
}

function recenteGiorno(giorno: string, oggi: string) {
  const inizio = giorniPrimaRoma(oggi, FINESTRA_GIORNI);
  return giorno >= inizio && giorno <= oggi;
}

const MESI_ITALIANI: Record<string, string> = {
  gennaio: "01",
  febbraio: "02",
  marzo: "03",
  aprile: "04",
  maggio: "05",
  giugno: "06",
  luglio: "07",
  agosto: "08",
  settembre: "09",
  ottobre: "10",
  novembre: "11",
  dicembre: "12",
};

function giornoItaliano(testo: string) {
  const match = testo.toLocaleLowerCase("it").match(/(\d{1,2})\s+([a-zà]+)\s+(\d{4})/);
  const mese = match?.[2] ? MESI_ITALIANI[match[2]] : "";
  if (!match?.[1] || !mese || !match[3]) return "";
  return `${match[3]}-${mese}-${match[1].padStart(2, "0")}`;
}

function oraRoma(data: Date) {
  return Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Rome",
      hour: "2-digit",
      hourCycle: "h23",
    }).format(data),
  );
}

function giornoPrecedenteRoma(giorno: string) {
  return giorniPrimaRoma(giorno, 1);
}

function giorniPrimaRoma(giorno: string, giorni: number) {
  return giornoRoma(new Date(Date.parse(`${giorno}T12:00:00Z`) - giorni * GIORNO_MS));
}

function giornoRoma(data: Date) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Rome",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(data);
}

function voceIvassRilevante(categoria: string, titolo: string) {
  if (/\/media\/comunicati|\/normativa\//.test(categoria)) return true;
  return /comunicat|provvedimento|regolamento|oscuramento|contraffatt/i.test(titolo);
}

function pulisciTitoloIvass(titolo: string) {
  return titolo.replace(/\s*\[[^\]]*(?:pdf|zip|kb)[^\]]*\]\s*$/i, "").trim();
}

function senzaCategoria(voce: VoceRss): VocePortale {
  return { titolo: voce.titolo, url: voce.url, data: voce.data };
}

function testoTag(xml: string, tag: string) {
  const match = xml.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, "i"));
  return match?.[1] ?? "";
}

function pulisci(value: string) {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#(\d+);/g, (_, codice: string) => String.fromCharCode(Number(codice)))
    .replace(/&#x([0-9a-f]+);/gi, (_, codice: string) => String.fromCharCode(parseInt(codice, 16)))
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}
