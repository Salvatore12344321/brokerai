/**
 * Matching semplice tabella → polizza:
 * «ciclomotore» sulla polizza riconosce la riga che cita ciclomotori/motoveicoli/settori tariffa.
 * Niente alberi: solo testo etichetta + %.
 */

export type VoceTabellaProvvigione = {
  etichetta: string;
  percNuova: number | null;
  percRinnovo: number | null;
  nodoId?: string | null;
};

/** Famiglie di termini: se la polizza dice A, cerca anche B nella riga tabella. */
const FAMIGLIE: string[][] = [
  ["ciclomotor", "motocicl", "motoveicol", "moto-carrozzett", "motocarrozzett", "scooter", "moto"],
  ["autovettur", "autoveicol", "automobile", "autovetture"],
  ["noleggio", "locazione"],
  ["macchin", "operatric", "carrell"],
  ["agricol", "semovent"],
  ["motoscaf", "imbarcaz", "natant", "diporto", "stazza"],
  ["incendio", "furto"],
  ["infortun"],
  ["malatt"],
  ["rca", "rc auto", "responsabilita civile auto"],
];

function fold(value: string) {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase("it-IT")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function pluralizza(token: string): string[] {
  const t = fold(token);
  if (t.length < 4) return [t];
  const out = new Set<string>([t]);
  if (t.endsWith("e")) out.add(`${t.slice(0, -1)}i`);
  if (t.endsWith("o")) out.add(`${t}i`);
  if (t.endsWith("a")) out.add(`${t.slice(0, -1)}e`);
  // stem corto per «ciclomotore» → «ciclomotor»
  if (t.length >= 6) out.add(t.slice(0, -1));
  return [...out];
}

function espandiQuery(prodottoPolizza: string): string[] {
  const base = fold(prodottoPolizza);
  const tokens = base.split(" ").filter((t) => t.length >= 3);
  const out = new Set<string>();
  for (const tok of tokens.length ? tokens : base ? [base] : []) {
    for (const p of pluralizza(tok)) out.add(p);
    for (const famiglia of FAMIGLIE) {
      if (famiglia.some((f) => tok.includes(f) || f.includes(tok))) {
        for (const f of famiglia) out.add(f);
      }
    }
  }
  return [...out].filter((t) => t.length >= 3);
}

function scoreEtichetta(etichetta: string, termini: string[]): number {
  const blob = fold(etichetta);
  if (!blob || !termini.length) return 0;
  let score = 0;
  let hit = 0;
  for (const t of termini) {
    if (!blob.includes(t)) continue;
    hit += 1;
    // Termini più lunghi = match più specifici («ciclomotor» batte «moto»).
    score += Math.min(12, t.length);
  }
  if (!hit) return 0;
  // Bonus se la riga è descrittiva (settori / elenco rischi).
  if (/\bsettore\b|\btariffa\b/.test(blob)) score += 4;
  return score + hit;
}

/**
 * Trova la riga tabella più pertinente al prodotto letto sulla polizza.
 * Es. prodotto «ciclomotore» → riga «Settore V … motocicli, ciclomotori…» al 10,23%.
 */
export function matchVoceTabella(
  prodottoPolizza: string,
  voci: VoceTabellaProvvigione[],
): { voce: VoceTabellaProvvigione; score: number } | null {
  const termini = espandiQuery(prodottoPolizza);
  if (!termini.length || !voci.length) return null;

  let best: { voce: VoceTabellaProvvigione; score: number } | null = null;
  for (const voce of voci) {
    const etichetta = String(voce.etichetta || "").trim();
    if (!etichetta) continue;
    if (voce.percNuova == null && voce.percRinnovo == null) continue;
    const score = scoreEtichetta(etichetta, termini);
    if (score <= 0) continue;
    if (!best || score > best.score) best = { voce, score };
  }
  // Soglia minima: almeno un termine significativo (es. ciclomotor ≈ 10).
  if (!best || best.score < 6) return null;
  return best;
}

export function vociDaRegolePiatte(
  rows: Array<{
    prodotto?: string | null;
    ramo_prodotto?: string | null;
    percentuale?: number | null;
    percentuale_accessorie?: number | null;
  }>,
): VoceTabellaProvvigione[] {
  return rows.map((row) => {
    const prodotto = String(row.prodotto ?? "").trim();
    const ramo = String(row.ramo_prodotto ?? "").trim();
    const etichetta = [prodotto, ramo].filter(Boolean).join(" · ");
    const n = row.percentuale == null ? null : Number(row.percentuale);
    const r = row.percentuale_accessorie == null ? null : Number(row.percentuale_accessorie);
    return {
      etichetta,
      percNuova: Number.isFinite(n as number) ? (n as number) : null,
      percRinnovo: Number.isFinite(r as number) ? (r as number) : null,
    };
  });
}

/**
 * Chiave di match per la tabella: in RCA conta il tipo veicolo (Autovettura…),
 * non il nome commerciale generico «RCA Auto».
 */
export function chiaveMatchProvvigione(input: {
  prodotto?: string | null;
  tipoVeicolo?: string | null;
  ramo?: string | null;
}) {
  const veicolo = String(input.tipoVeicolo ?? "").trim();
  if (veicolo) return veicolo;
  const prodotto = String(input.prodotto ?? "").trim();
  const ramo = String(input.ramo ?? "").trim();
  if (prodotto && !/^rca(\s+auto)?$/i.test(prodotto) && !/^auto$/i.test(prodotto)) return prodotto;
  if (ramo && !isAutoLike(ramo)) return ramo;
  return prodotto || ramo;
}

function isAutoLike(value: string) {
  const label = fold(value);
  return label === "auto" || label === "rca" || label.startsWith("auto ") || label.startsWith("rca ") || /\brca\b/.test(label);
}
