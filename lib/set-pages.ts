import { createHash } from "node:crypto";
import { extractText } from "unpdf";
import type { createServerSupabase } from "@/lib/supabase-server";

type ServerClient = Awaited<ReturnType<typeof createServerSupabase>>;

const STOP = new Set(
  "ad,al,allo,ai,agli,all,agl,alla,alle,con,col,coi,da,dal,dallo,dai,dagli,dall,dagl,dalla,dalle,di,del,dello,dei,degli,dell,degl,della,delle,in,nel,nello,nei,negli,nell,negl,nella,nelle,su,sul,sullo,sui,sugli,sull,sugl,sulla,sulle,per,tra,fra,il,lo,la,i,gli,le,un,uno,una,che,non,mi,si,ti,ci,vi,ne,ed,od,ma,se,come,piu,più,questo,questa,questi,queste,quel,quello,quella,quelli,quelle,mio,mia,tuo,tua,suo,sua,nostro,nostra,vostro,vostra,gia,già,solo,anche,dove,quando,cosa,chi,cui,quale,quali,quanto,quanta,perche,perché,perchè,verso,dopo,prima,senza,sotto,sopra,sono,sei,siamo,essere,avere,ho,ha,hai,hanno,ecco,cioè,cioe".split(
    ",",
  ),
);

const TITOLARITA = ["titolarità", "diritti", "contraente", "parti", "recesso", "disdetta", "glossario", "preavviso"];

const SINONIMI: { quando: string[]; aggiungi: string[] }[] = [
  { quando: ["televisore", "televisione", "tv", "elettrodomestico"], aggiungi: ["apparecchi", "elettrici", "elettronici", "contenuto", "patrimonio"] },
  { quando: ["bruciato", "bruciata", "bruciare", "fuoco"], aggiungi: ["incendio", "fenomeni", "elettrico", "esclusioni"] },
  { quando: ["appartamento", "casa", "abitazione"], aggiungi: ["unità", "immobiliari", "contenuto", "fabbricato", "protezione", "patrimonio"] },
  { quando: ["sbalzo", "tensione"], aggiungi: ["elettrico", "sovratensione", "fenomeni"] },
  { quando: ["tubo", "perdita"], aggiungi: ["acqua", "condotta", "guasto"] },
  { quando: ["copre", "coperto", "copertura", "risarcimento"], aggiungi: ["esclusioni", "franchigia", "massimale", "patrimonio"] },
  {
    quando: ["disdetta", "disdettare", "disdetto", "disdire", "disdici", "recedere", "recesso", "recede", "recedi"],
    aggiungi: TITOLARITA,
  },
];

const PRIORITA = [
  "contenuto",
  "apparecchi",
  "elettrici",
  "fenomeni",
  "protezione",
  "patrimonio",
  "unità",
  "immobiliari",
  "esclusioni",
  "incendio",
  "franchigia",
  "massimale",
  "fabbricato",
  "elettronici",
  "elettrico",
  "sovratensione",
  "glossario",
  "titolarità",
  "diritti",
  "contraente",
  "parti",
  "recesso",
  "disdetta",
  "preavviso",
];

export function queryPagine(domanda: string, dalModello: string[] = []) {
  const parole = tokenDomanda(domanda);
  const tecnici = SINONIMI.filter((gruppo) => gruppo.quando.some((parola) => parole.includes(parola))).flatMap(
    (gruppo) => gruppo.aggiungi,
  );
  if (chiedeTitolarita(domanda)) tecnici.push(...TITOLARITA);
  const dizionario = ordina(tecnici);
  const modello = dalModello
    .flatMap((voce) => conserva(voce))
    .filter((termine) => !parole.includes(termine.normalize("NFD").replace(/[\u0300-\u036f]/g, "")));
  const riservati = chiedeTitolarita(domanda) ? TITOLARITA : [];
  return [...new Set([...riservati, ...dizionario.slice(0, 8), ...modello, ...dizionario, ...parole])].slice(0, 16).join(" OR ");
}

const FRASI_DIRITTI = [
  "titolarità dei diritti",
  "titolarita dei diritti",
  "titolarita' dei diritti",
  "stipulata dal contraente",
  "in nome proprio",
  "per conto di chi spetta",
  "ciascuna delle parti",
];

function chiedeTitolarita(domanda: string) {
  const nuda = domanda
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  return /disdett|disdire|reced|recesso/.test(nuda) || /\bchi\s+puo\b/.test(nuda) || /esercit/.test(nuda);
}

function ordina(termini: string[]) {
  const unici = [...new Set(termini)];
  return unici.sort((a, b) => (posto(a) - posto(b)) || a.localeCompare(b, "it"));
}

function posto(termine: string) {
  const indice = PRIORITA.indexOf(termine);
  return indice === -1 ? PRIORITA.length : indice;
}

function conserva(testo: string) {
  return testo
    .toLowerCase()
    .split(/[^a-zàèéìòù0-9]+/i)
    .filter((parola) => {
      const nuda = parola.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      return nuda.length >= 3 && !STOP.has(nuda);
    });
}

function tokenDomanda(testo: string) {
  return testo
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/[^a-z0-9]+/)
    .filter((parola) => parola.length >= 3 && !STOP.has(parola));
}

export async function indexSetPages(
  supabase: ServerClient,
  organizzazioneId: string,
  setId: string,
  bytes: Uint8Array,
) {
  const letto = await pagineDelPdf(bytes);
  const caratteri = letto.pagine.reduce((totale, pagina) => totale + pagina.contenuto.length, 0);
  if (caratteri <= 1500) return { indicizzate: 0, scansione: true, totale: letto.totale };
  const rimosse = await supabase.from("set_informativi_pagine").delete().eq("set_informativo_id", setId);
  if (rimosse.error && tabellaAssente(rimosse.error.message)) return { indicizzate: 0, scansione: false, assente: true };
  for (let offset = 0; offset < letto.pagine.length; offset += 30) {
    const blocco = letto.pagine.slice(offset, offset + 30).map((pagina) => ({
      organizzazione_id: organizzazioneId,
      set_informativo_id: setId,
      pagina: pagina.pagina,
      contenuto: pagina.contenuto.slice(0, 20000),
    }));
    const inserted = await supabase.from("set_informativi_pagine").insert(blocco);
    if (inserted.error) {
      console.error("pagine set", inserted.error.message);
      if (tabellaAssente(inserted.error.message)) return { indicizzate: 0, scansione: false, assente: true };
      return { indicizzate: offset, scansione: false };
    }
  }
  return { indicizzate: letto.pagine.length, scansione: false };
}

export async function estrattiDelSet(
  supabase: ServerClient,
  input: { setId: string; organizzazioneId: string; path: string; domanda: string },
): Promise<
  { kind: "pagine"; testo: string; pagine: number[]; totale: number; motivo: "completo" | "filtrate" | "tagliate" }
  | { kind: "scan"; base64: string; totale: number; byteLength: number; impronta: string }
  | { kind: "intero" }
> {
  const presenti = await supabase
    .from("set_informativi_pagine")
    .select("pagina")
    .eq("set_informativo_id", input.setId)
    .limit(1);
  if (presenti.error && tabellaAssente(presenti.error.message)) return { kind: "intero" };
  if (!presenti.error && (presenti.data?.length ?? 0) === 0) {
    const downloaded = await supabase.storage.from("documenti").download(input.path);
    if (downloaded.error || !downloaded.data) return { kind: "intero" };
    const bytes = new Uint8Array(await downloaded.data.arrayBuffer());
    const pdf = bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
    if (!pdf) return { kind: "intero" };
    const esito = await indexSetPages(supabase, input.organizzazioneId, input.setId, bytes);
    if (esito.assente) return { kind: "intero" };
    if (esito.scansione) {
      console.log(`[chiedi] set pdf intero pagine=${esito.totale ?? 0} byte=${bytes.byteLength}`);
      return {
        kind: "scan",
        base64: Buffer.from(bytes).toString("base64"),
        totale: esito.totale ?? 0,
        byteLength: bytes.byteLength,
        impronta: improntaPdf(bytes),
      };
    }
  }
  const testo = await testoPagine(supabase, input.setId, input.domanda);
  if (!testo) return { kind: "intero" };
  return { kind: "pagine", testo: testo.testo, pagine: testo.pagine, totale: testo.totale, motivo: testo.motivo };
}

export function notaConteggi(simplo: number, setPagine: number, dettaglio = "") {
  const polizza = simplo > 0 ? `${simplo} pag.` : "non letto";
  const fascicolo = setPagine > 0 ? `${setPagine} pag.` : "non letto";
  return ` Polizza/Simplo: ${polizza} | Set Informativo CGA: ${fascicolo}.${dettaglio}`;
}

export function notaPdfIntero(totale: number) {
  if (totale > 0) return ` Pagine del set analizzate: 1-${totale} su ${totale}, PDF intero.`;
  return " Pagine del set analizzate: PDF intero, numero di pagine non letto.";
}

export function notaPagineAnalizzate(input: { pagine: number[]; totale: number; motivo: "completo" | "filtrate" | "tagliate" }) {
  const elenco = input.pagine.join(", ");
  if (input.motivo === "completo") return ` Pagine del set analizzate: ${elenco} su ${input.totale}.`;
  if (input.motivo === "filtrate") return ` Pagine del set analizzate: ${elenco} su ${input.totale}, filtrate per la domanda.`;
  return ` Pagine del set analizzate: ${elenco} su ${input.totale}, tagliate dal limite.`;
}

const TUTTE_FINO_A = 40;
const LIMITE_LUNGHI = 40;

async function testoPagine(
  supabase: ServerClient,
  setId: string,
  domanda: string,
) {
  const elenco = await supabase.from("set_informativi_pagine").select("pagina").eq("set_informativo_id", setId);
  if (elenco.error && tabellaAssente(elenco.error.message)) return null;
  const tutte = [...new Set(((elenco.data ?? []) as { pagina: number }[]).map((riga) => riga.pagina).filter((pagina) => pagina > 0))].sort(
    (a, b) => a - b,
  );
  const totale = tutte.length ? tutte[tutte.length - 1] : 0;
  if (!totale) return null;

  const scelta = tutte.length <= TUTTE_FINO_A
    ? { pagine: tutte, motivo: "completo" as const }
    : await paginePertinenti(supabase, setId, domanda, tutte);
  const righe = await caricaPagine(supabase, setId, scelta.pagine);
  if (!righe.length) return null;
  console.log(`[chiedi] set analizzate=${righe.map((riga) => riga.pagina).join(", ")} su ${totale} motivo=${scelta.motivo}`);
  return {
    pagine: righe.map((riga) => riga.pagina),
    totale,
    motivo: scelta.motivo,
    testo: righe.map((riga) => `[SET INFORMATIVO - PAGINA ${riga.pagina} di ${totale}]\n${riga.contenuto}`).join("\n\n"),
  };
}

async function paginePertinenti(
  supabase: ServerClient,
  setId: string,
  domanda: string,
  tutte: number[],
) {
  const presenti = new Set(tutte);
  const mappa = await pagineDiIndice(supabase, setId, tutte);
  const diritti = chiedeTitolarita(domanda) ? await ancoreDiritti(supabase, setId, tutte) : [];
  const ferme = [...new Set([...mappa, ...diritti])];
  const query = queryPagine(domanda);
  console.log(`[chiedi] termini locali ${query || "nessuno"}`);
  const trovate = query
    ? await supabase.rpc("cerca_pagine_set", { p_set_id: setId, p_query: query, p_limit: 15 })
    : { data: [], error: null };
  if (trovate.error && tabellaAssente(trovate.error.message)) {
    const pagine = [...new Set([...ferme, ...tutte.slice(0, LIMITE_LUNGHI)])].sort((a, b) => a - b);
    return { pagine, motivo: "tagliate" as const };
  }
  const colpi = ((trovate.data ?? []) as { pagina: number }[]).map((riga) => riga.pagina).filter((pagina) => presenti.has(pagina));
  console.log(`[chiedi] cerca_pagine_set pagine=${colpi.length ? colpi.join(", ") : "nessuna"} query="${query}"`);
  const scelte = new Set<number>([1, 2, ...ferme, ...colpi].filter((pagina) => presenti.has(pagina)));
  for (const pagina of colpi) {
    if (presenti.has(pagina - 1)) scelte.add(pagina - 1);
    if (presenti.has(pagina + 1)) scelte.add(pagina + 1);
  }
  const ordinate = [...scelte].sort((a, b) => a - b);
  for (let i = 1; i < ordinate.length; i += 1) {
    const buco = ordinate[i - 1] + 1;
    if (ordinate[i] === buco + 1 && presenti.has(buco)) scelte.add(buco);
  }
  const pertinenti = [...scelte].sort((a, b) => a - b);
  if (pertinenti.length <= LIMITE_LUNGHI) {
    return { pagine: pertinenti, motivo: pertinenti.length < tutte.length ? ("filtrate" as const) : ("completo" as const) };
  }
  const priorita = new Set([...colpi, ...ferme, 1, 2]);
  const tenute = pertinenti.filter((pagina) => priorita.has(pagina));
  for (const pagina of pertinenti) {
    if (tenute.length >= LIMITE_LUNGHI) break;
    if (!tenute.includes(pagina)) tenute.push(pagina);
  }
  return { pagine: tenute.sort((a, b) => a - b), motivo: "tagliate" as const };
}

async function pagineDiIndice(supabase: ServerClient, setId: string, tutte: number[]) {
  const presenti = new Set(tutte);
  const cercate = await supabase
    .from("set_informativi_pagine")
    .select("pagina, contenuto")
    .eq("set_informativo_id", setId)
    .or("contenuto.ilike.%indice%,contenuto.ilike.%sommario%");
  if (cercate.error || !cercate.data?.length) {
    console.log(`[chiedi] indice pagine=nessuna`);
    return [];
  }
  const titoli = cercate.data
    .filter((riga) => presenti.has(riga.pagina) && (titoloIndice(riga.contenuto) || indiceCondizioni(riga.contenuto)))
    .map((riga) => riga.pagina);
  const condizioni = cercate.data
    .filter((riga) => presenti.has(riga.pagina) && indiceCondizioni(riga.contenuto))
    .map((riga) => riga.pagina);
  const vicini = titoli
    .flatMap((pagina) => [pagina + 1, pagina + 2])
    .filter((pagina, indice, elenco) => presenti.has(pagina) && !titoli.includes(pagina) && elenco.indexOf(pagina) === indice);
  const seguito = await caricaPagine(supabase, setId, vicini);
  const code = seguito.filter((riga) => continuaIndice(riga.contenuto)).map((riga) => riga.pagina);
  const pagine = [...new Set([...titoli, ...code])].sort((a, b) => a - b);
  console.log(
    `[chiedi] indice pagine=${pagine.length ? pagine.join(", ") : "nessuna"} condizioni=${condizioni.length ? condizioni.join(", ") : "nessuna"}`,
  );
  return pagine;
}

function titoloIndice(testo: string) {
  return testo.split("\n").slice(0, 80).some((riga) => {
    const pulita = riga.trim();
    return pulita.length > 0 && pulita.length <= 80 && /^(indice|sommario)\b/i.test(pulita);
  });
}

function indiceCondizioni(testo: string) {
  const testa = testo.slice(0, 4000).toLowerCase();
  const indice = /\b(indice|sommario)\b/.test(testa);
  const condizioni = /condizioni di assicurazione|condizioni generali/.test(testa);
  const tardi = /titolarit/.test(testo.toLowerCase());
  return indice && (condizioni || tardi);
}

function continuaIndice(testo: string) {
  const articoli = testo.match(/\b(art\.?|articolo|sezione)\s+\d/gi)?.length ?? 0;
  const voci = testo.split("\n").filter((riga) => /\.{3,}|…{2,}/.test(riga)).length;
  return articoli >= 6 || voci >= 8;
}

async function ancoreDiritti(supabase: ServerClient, setId: string, tutte: number[]) {
  const presenti = new Set(tutte);
  const frasi = (await pagineConTesto(supabase, setId, FRASI_DIRITTI)).filter((pagina) => presenti.has(pagina));
  const intorno = frasi.flatMap((pagina) => [pagina - 1, pagina, pagina + 1]).filter((pagina) => presenti.has(pagina));
  const glossario = await pagineGlossarioSoggetti(supabase, setId, tutte);
  const pagine = [...new Set([...intorno, ...glossario])].sort((a, b) => a - b);
  console.log(
    `[chiedi] diritti frasi=${frasi.length ? frasi.join(", ") : "nessuna"} glossario=${glossario.length ? glossario.join(", ") : "nessuna"}`,
  );
  return pagine;
}

async function pagineGlossarioSoggetti(supabase: ServerClient, setId: string, tutte: number[]) {
  const presenti = new Set(tutte);
  const cercate = await supabase
    .from("set_informativi_pagine")
    .select("pagina, contenuto")
    .eq("set_informativo_id", setId)
    .ilike("contenuto", "%glossario%");
  if (cercate.error || !cercate.data?.length) return [];
  const aperte = cercate.data
    .filter((riga) => presenti.has(riga.pagina) && /\bglossario\b/i.test(riga.contenuto) && soggettiNelTesto(riga.contenuto))
    .map((riga) => riga.pagina);
  const vicini = aperte
    .flatMap((pagina) => [pagina + 1, pagina + 2])
    .filter((pagina, indice, elenco) => presenti.has(pagina) && !aperte.includes(pagina) && elenco.indexOf(pagina) === indice);
  const seguito = await caricaPagine(supabase, setId, vicini);
  const code = seguito.filter((riga) => voceSoggetto(riga.contenuto)).map((riga) => riga.pagina);
  return [...new Set([...aperte, ...code])].sort((a, b) => a - b);
}

function soggettiNelTesto(testo: string) {
  return /contraente|assicurato|cond[oò]mino/i.test(testo);
}

function voceSoggetto(testo: string) {
  return testo.split("\n").some((riga) => {
    const pulita = riga.trim();
    return pulita.length > 0 && pulita.length <= 80 && /^(contraente|assicurato|cond[oò]mino)\b/i.test(pulita);
  });
}

async function pagineConTesto(supabase: ServerClient, setId: string, frasi: string[]) {
  const filtro = frasi.map((frase) => `contenuto.ilike."%${frase}%"`).join(",");
  const trovate = await supabase.from("set_informativi_pagine").select("pagina").eq("set_informativo_id", setId).or(filtro);
  if (trovate.error || !trovate.data?.length) return [];
  return [...new Set(trovate.data.map((riga) => riga.pagina))].sort((a, b) => a - b);
}

async function caricaPagine(supabase: ServerClient, setId: string, pagine: number[]) {
  if (!pagine.length) return [];
  const righe = await supabase
    .from("set_informativi_pagine")
    .select("pagina, contenuto")
    .eq("set_informativo_id", setId)
    .in("pagina", pagine);
  if (righe.error || !righe.data?.length) return [];
  return righe.data.slice().sort((a, b) => a.pagina - b.pagina);
}

function improntaPdf(bytes: Uint8Array) {
  return createHash("sha256").update(bytes).digest("hex");
}

async function pagineDelPdf(bytes: Uint8Array) {
  const read = await extractText(Uint8Array.from(bytes), { mergePages: false });
  const testi = Array.isArray(read.text) ? read.text : [String(read.text ?? "")];
  const pagine = testi
    .map((contenuto, index) => ({
      pagina: index + 1,
      contenuto: contenuto.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim(),
    }))
    .filter((pagina) => pagina.contenuto.length > 0);
  return { pagine, totale: read.totalPages || testi.length };
}

function tabellaAssente(message: string) {
  return /set_informativi_pagine|cerca_pagine_set|schema cache|relation|function/i.test(message);
}
