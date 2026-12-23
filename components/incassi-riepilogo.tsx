"use client";

import { useMemo, useState, type ReactNode } from "react";
import type { IncassoVoce } from "@/lib/incassi";

type Chiave = "compagnia" | "modalita" | "collaborazione" | "subagente" | "luogo" | "intermediarioMonte";
type Riga = { voce: string; polizze: number; premio: number; cassa: number; monte: number; valle: number };

const FILTRI: { chiave: Chiave; etichetta: string }[] = [
  { chiave: "compagnia", etichetta: "Compagnia" },
  { chiave: "modalita", etichetta: "Modalità di pagamento" },
  { chiave: "collaborazione", etichetta: "Collaborazione" },
  { chiave: "intermediarioMonte", etichetta: "Intermediario a monte" },
  { chiave: "subagente", etichetta: "Subagente / valle" },
  { chiave: "luogo", etichetta: "Chi ha incassato" },
];

const vuoti: Record<Chiave, string> = {
  compagnia: "",
  modalita: "",
  collaborazione: "",
  subagente: "",
  luogo: "",
  intermediarioMonte: "",
};

export function IncassiRiepilogo({ rows, dalIniziale, alIniziale }: { rows: IncassoVoce[]; dalIniziale: string; alIniziale: string }) {
  const [dal, setDal] = useState(dalIniziale);
  const [al, setAl] = useState(alIniziale);
  const [incasso, setIncasso] = useState<"incassate" | "aperte" | "tutte">("incassate");
  const [cerca, setCerca] = useState("");
  const [filtri, setFiltri] = useState(vuoti);
  const [riepilogo, setRiepilogo] = useState<"" | Chiave>("");
  const nelPeriodo = useMemo(() => {
    const parole = cerca.trim().toLocaleLowerCase("it-IT").split(/\s+/).filter(Boolean);
    return rows.filter((row) => {
      if (parole.length) {
        const testo =
          `${row.contraente} ${row.compagnia} ${row.subagente} ${row.intermediarioMonte} ${row.numero} ${row.prodotto}`.toLocaleLowerCase(
            "it-IT",
          );
        return parole.every((parola) => testo.includes(parola));
      }
      if (!passaStato(row, incasso)) return false;
      return passaDate(row, dal, al);
    });
  }, [rows, dal, al, incasso, cerca]);
  const fuoriPeriodo = useMemo(() => {
    if (cerca.trim()) return [];
    return rows.filter((row) => passaStato(row, incasso) && !passaDate(row, dal, al));
  }, [rows, dal, al, incasso, cerca]);
  const opzioni = useMemo(() => {
    const liste = {} as Record<Chiave, string[]>;
    for (const filtro of FILTRI) {
      liste[filtro.chiave] = [...new Set(nelPeriodo.map((row) => row[filtro.chiave]))].sort((left, right) =>
        left.localeCompare(right, "it"),
      );
    }
    return liste;
  }, [nelPeriodo]);
  const scelti = useMemo(
    () =>
      cerca.trim()
        ? nelPeriodo
        : nelPeriodo.filter((row) => FILTRI.every((filtro) => !filtri[filtro.chiave] || row[filtro.chiave] === filtri[filtro.chiave])),
    [nelPeriodo, filtri, cerca],
  );
  const totale = somma(scelti);
  const elenco = riepilogo ? raggruppa(scelti, (row) => row[riepilogo]) : [];
  const titoloElenco = FILTRI.find((filtro) => filtro.chiave === riepilogo)?.etichetta ?? "";

  return (
    <div className="flex flex-col gap-8">
      <form
        className="grid gap-4 rounded-[28px] border border-[#14222e]/10 bg-white px-5 py-5 sm:grid-cols-2 xl:grid-cols-4"
        onSubmit={(event) => event.preventDefault()}
      >
        <Campo etichetta="Contraente, polizza, compagnia o intermediario">
          <input value={cerca} onChange={(event) => setCerca(event.target.value)} placeholder="Allianz Mangone Rosario" className={campo} />
        </Campo>
        <Campo etichetta="Incasso">
          <select value={incasso} onChange={(event) => setIncasso(event.target.value as "incassate" | "aperte" | "tutte")} className={campo}>
            <option value="incassate">Incassate</option>
            <option value="aperte">Da incassare</option>
            <option value="tutte">Tutte</option>
          </select>
        </Campo>
        <Campo etichetta="Dal">
          <input type="date" value={dal} onChange={(event) => setDal(event.target.value)} className={campo} />
        </Campo>
        <Campo etichetta="Al">
          <input type="date" value={al} onChange={(event) => setAl(event.target.value)} className={campo} />
        </Campo>
        {FILTRI.map((filtro) => (
          <Campo key={filtro.chiave} etichetta={filtro.etichetta}>
            <select
              value={filtri[filtro.chiave]}
              onChange={(event) => setFiltri((correnti) => ({ ...correnti, [filtro.chiave]: event.target.value }))}
              className={campo}
            >
              <option value="">Qualsiasi</option>
              {opzioni[filtro.chiave].map((voce) => (
                <option key={voce} value={voce}>
                  {voce}
                </option>
              ))}
            </select>
          </Campo>
        ))}
        <Campo etichetta="Riepilogo per">
          <select value={riepilogo} onChange={(event) => setRiepilogo(event.target.value as "" | Chiave)} className={campo}>
            <option value="">Solo il totale</option>
            {FILTRI.map((filtro) => (
              <option key={filtro.chiave} value={filtro.chiave}>
                {filtro.etichetta}
              </option>
            ))}
          </select>
        </Campo>
      </form>

      {fuoriPeriodo.length > 0 ? (
        <div className="flex flex-col gap-3 rounded-[28px] border border-[#8a5a00]/25 bg-[#fff4d6] px-5 py-4 text-sm text-[#14222e] sm:flex-row sm:items-center sm:justify-between">
          <p>
            {fuoriPeriodo.length === 1 ? "1 polizza è fuori dal periodo" : `${fuoriPeriodo.length} polizze sono fuori dal periodo`}{" "}
            {dal || al ? `${dataItaliana(dal) || "…"} – ${dataItaliana(al) || "…"}` : "selezionato"}:{" "}
            {fuoriPeriodo
              .slice(0, 4)
              .map((row) => `${row.contraente} (${dataItaliana(giornoRiga(row)) || "data assente"})`)
              .join(", ")}
            {fuoriPeriodo.length > 4 ? ` e altre ${fuoriPeriodo.length - 4}` : ""}.
          </p>
          <button
            type="button"
            className="shrink-0 rounded-xl bg-[#14222e] px-4 py-2 font-medium text-white"
            onClick={() => {
              setDal("");
              setAl("");
            }}
          >
            Mostra tutte le date
          </button>
        </div>
      ) : null}

      <section aria-label="Risultato dei filtri" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <Carta titolo={incasso === "aperte" ? "Polizze da incassare" : incasso === "tutte" ? "Polizze" : "Polizze incassate"} valore={String(totale.polizze)} />
        <Carta titolo="Premio lordo" valore={euro(totale.premio)} />
        <Carta titolo="Entrato in cassa" valore={euro(totale.cassa)} />
        <Carta titolo="Provvigione monte" valore={euro(totale.monte)} />
        <Carta titolo="Provvigione valle" valore={euro(totale.valle)} />
      </section>

      {scelti.length === 0 ? (
        <p className="rounded-[28px] border border-[#14222e]/10 bg-white px-6 py-10 text-sm text-[#5e584f]">
          {cerca.trim()
            ? "Nessuna polizza con queste parole. Prova compagnia e nominativo insieme, per esempio Allianz Mangone: vale per contraente e intermediario, in qualsiasi ordine e in qualsiasi data."
            : fuoriPeriodo.length
              ? "Nel periodo selezionato non c’è nessuna polizza. «Mostra tutte le date» elenca anche gli incassi degli anni precedenti."
              : "Nessuna polizza con questi filtri."}
        </p>
      ) : (
        <>
          {riepilogo ? <Tabella titolo={titoloElenco} righe={elenco} /> : null}
          <ElencoPolizze righe={scelti} />
        </>
      )}
    </div>
  );
}

const campo = "rounded-xl border border-[#14222e]/15 bg-[#f7f3eb] px-3 py-2 text-[#14222e]";

function Campo({ etichetta, children }: { etichetta: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-2 text-sm text-[#5e584f]">
      {etichetta}
      {children}
    </label>
  );
}

function Carta({ titolo, valore }: { titolo: string; valore: string }) {
  return (
    <article className="rounded-2xl border border-[#14222e]/10 bg-white px-5 py-5">
      <p className="text-sm font-medium text-[#5e584f]">{titolo}</p>
      <p className="mt-3 text-3xl font-semibold tabular-nums tracking-tight text-[#14222e]">{valore}</p>
    </article>
  );
}

function ElencoPolizze({ righe }: { righe: IncassoVoce[] }) {
  return (
    <section className="overflow-x-auto rounded-[28px] border border-[#14222e]/10 bg-white">
      <h2 className="px-5 pt-5 font-serif text-2xl text-[#14222e]">Polizze e provvigioni</h2>
      <table className="mt-3 w-full min-w-[1100px] border-collapse text-left text-sm">
        <thead className="bg-[#f7f3eb] text-xs tracking-wide text-[#5e584f] uppercase">
          <tr>
            <th className="px-3 py-3 font-semibold">Compagnia</th>
            <th className="px-3 py-3 font-semibold">N. polizza</th>
            <th className="px-3 py-3 font-semibold">Decorrenza</th>
            <th className="px-3 py-3 font-semibold">Scadenza</th>
            <th className="px-3 py-3 font-semibold">Contraente</th>
            <th className="px-3 py-3 font-semibold">Data incasso</th>
            <th className="px-3 py-3 font-semibold">Importo</th>
            <th className="px-3 py-3 font-semibold">Pagamento</th>
            <th className="px-3 py-3 font-semibold">Prov. monte</th>
            <th className="px-3 py-3 font-semibold">Prov. valle</th>
            <th className="px-3 py-3 font-semibold">Intermediario</th>
            <th className="px-3 py-3 font-semibold">Subagente</th>
          </tr>
        </thead>
        <tbody>
          {righe.map((row) => (
            <tr key={`${row.numero}-${row.contraente}-${row.data}-${row.decorrenza}`} className="border-t border-[#14222e]/8">
              <td className="px-3 py-3">{row.compagnia}</td>
              <td className="px-3 py-3">{row.numero || "—"}</td>
              <td className="px-3 py-3 whitespace-nowrap">{dataItaliana(row.decorrenza) || "—"}</td>
              <td className="px-3 py-3 whitespace-nowrap">{dataItaliana(row.scadenza) || "—"}</td>
              <td className="px-3 py-3">{row.contraente}</td>
              <td className="px-3 py-3 whitespace-nowrap">{row.incassata ? dataItaliana(row.data) || "Incassata" : "Da incassare"}</td>
              <td className="px-3 py-3 tabular-nums whitespace-nowrap">{euro(row.premio)}</td>
              <td className="px-3 py-3">{row.modalita}</td>
              <td className="px-3 py-3 tabular-nums whitespace-nowrap">{euro(row.provvigioneMonte)}</td>
              <td className="px-3 py-3 tabular-nums whitespace-nowrap">{euro(row.provvigioneValle)}</td>
              <td className="px-3 py-3">{row.intermediarioMonte}</td>
              <td className="px-3 py-3">{row.subagente}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function giornoRiga(row: IncassoVoce) {
  return row.incassata && row.data ? row.data : row.decorrenza;
}

function passaStato(row: IncassoVoce, incasso: "incassate" | "aperte" | "tutte") {
  if (incasso === "incassate" && !row.incassata) return false;
  if (incasso === "aperte" && row.incassata) return false;
  return true;
}

function passaDate(row: IncassoVoce, dal: string, al: string) {
  const giorno = giornoRiga(row);
  return (!dal || giorno >= dal) && (!al || giorno <= al);
}

function dataItaliana(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
  const [year, month, day] = value.split("-");
  return `${day}/${month}/${year}`;
}

function Tabella({ titolo, righe }: { titolo: string; righe: Riga[] }) {
  return (
    <section className="overflow-x-auto rounded-[28px] border border-[#14222e]/10 bg-white">
      <h2 className="px-5 pt-5 font-serif text-2xl text-[#14222e]">{titolo}</h2>
      <table className="mt-3 w-full border-collapse text-left text-sm">
        <thead className="bg-[#f7f3eb] text-xs tracking-wide text-[#5e584f] uppercase">
          <tr>
            <th className="px-4 py-3 font-semibold">Voce</th>
            <th className="px-4 py-3 font-semibold">Polizze</th>
            <th className="px-4 py-3 font-semibold">Premio</th>
            <th className="px-4 py-3 font-semibold">Cassa</th>
            <th className="px-4 py-3 font-semibold">Prov. monte</th>
            <th className="px-4 py-3 font-semibold">Prov. valle</th>
          </tr>
        </thead>
        <tbody>
          {righe.map((row) => (
            <tr key={row.voce} className="border-t border-[#14222e]/8">
              <td className="px-4 py-3">{row.voce}</td>
              <td className="px-4 py-3 tabular-nums">{row.polizze}</td>
              <td className="px-4 py-3 tabular-nums">{euro(row.premio)}</td>
              <td className="px-4 py-3 tabular-nums">{euro(row.cassa)}</td>
              <td className="px-4 py-3 tabular-nums">{euro(row.monte)}</td>
              <td className="px-4 py-3 tabular-nums">{euro(row.valle)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function raggruppa(rows: IncassoVoce[], voceDi: (row: IncassoVoce) => string) {
  const gruppi = new Map<string, Riga>();
  for (const row of rows) {
    const voce = voceDi(row);
    const attuale = gruppi.get(voce) ?? { voce, polizze: 0, premio: 0, cassa: 0, monte: 0, valle: 0 };
    attuale.polizze += 1;
    attuale.premio += row.premio;
    attuale.cassa += row.cassa;
    attuale.monte += row.provvigioneMonte;
    attuale.valle += row.provvigioneValle;
    gruppi.set(voce, attuale);
  }
  return [...gruppi.values()].sort((left, right) => right.premio - left.premio || left.voce.localeCompare(right.voce, "it"));
}

function somma(rows: IncassoVoce[]) {
  return rows.reduce(
    (sum, row) => ({
      polizze: sum.polizze + 1,
      premio: sum.premio + row.premio,
      cassa: sum.cassa + row.cassa,
      monte: sum.monte + row.provvigioneMonte,
      valle: sum.valle + row.provvigioneValle,
    }),
    { polizze: 0, premio: 0, cassa: 0, monte: 0, valle: 0 },
  );
}

function euro(value: number) {
  const negative = value < 0;
  const [whole, cents] = Math.abs(value).toFixed(2).split(".");
  return `${negative ? "-" : ""}${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ".")},${cents} €`;
}
