"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { incassaPolizza } from "@/app/actions/polizza-dati";
import { PolicySheet } from "@/components/policy-sheet";
import type { ModificaPolizza, PolicyRow } from "@/lib/catalog";
import { MODALITA_PAGAMENTO } from "@/lib/policy";

export function LavorazioneBoard({ rows }: { rows: PolicyRow[] }) {
  const [scelte, setScelte] = useState<Record<string, boolean>>({});
  const [elenco, setElenco] = useState<string[] | null>(null);
  const [scheda, setScheda] = useState<{ dati: ModificaPolizza; ridotta: boolean } | null>(null);
  const selezionate = rows.filter((row) => scelte[row.id]);

  function alterna(id: string) {
    setScelte((correnti) => ({ ...correnti, [id]: !correnti[id] }));
  }

  if (elenco) {
    const visibili = rows.filter((row) => elenco.includes(row.id));
    return (
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-[#5e584f]">{visibili.length} polizze in elenco</p>
          <button
            type="button"
            className="rounded-full bg-white px-4 py-2 text-sm font-semibold text-[#14222e] ring-1 ring-[#14222e]/15"
            onClick={() => setElenco(null)}
          >
            Torna alla selezione
          </button>
        </div>
        {visibili.map((row) => (
          <article key={row.id} className="rounded-[28px] border border-[#14222e]/10 bg-white p-5">
            <h2 className="font-serif text-2xl text-[#14222e]">
              {row.numero} · {row.contraente}
            </h2>
            <p className="mt-1 text-sm text-[#5e584f]">
              {row.compagnia} · {row.ramo}
            </p>
            <ul className="mt-4 flex flex-col gap-3">
              {row.periodi.map((periodo) => (
                <li key={periodo.id} className="rounded-2xl bg-[#f6f1e8] px-4 py-3">
                  <p className="text-sm text-[#14222e]">
                    {formatDay(periodo.dal)} – {formatDay(periodo.al)} · {periodo.incasso}
                    {periodo.dataPagamento ? ` · pagata il ${formatDay(periodo.dataPagamento)}` : ""}
                    {periodo.modalita ? ` · ${periodo.modalita}` : ""}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-3">
                    <button
                      type="button"
                      className="rounded-full bg-[#14222e] px-4 py-2 text-sm font-semibold text-white"
                      onClick={() => setScheda({ dati: periodo.modifica, ridotta: true })}
                    >
                      Modifica
                    </button>
                    <Incasso periodoId={periodo.id} giaIncassata={periodo.incasso === "Incassata"} data={periodo.dataPagamento} modalita={periodo.modifica.modalita} />
                  </div>
                </li>
              ))}
            </ul>
          </article>
        ))}
        {scheda ? <PolicySheet dati={scheda.dati} ridotta={scheda.ridotta} onClose={() => setScheda(null)} /> : null}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-[#5e584f]">{selezionate.length} selezionate</p>
        <button
          type="button"
          className="rounded-full bg-[#14222e] px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
          disabled={selezionate.length === 0}
          onClick={() => setElenco(selezionate.map((row) => row.id))}
        >
          Apri l&apos;elenco
        </button>
      </div>
      <div className="overflow-x-auto rounded-[28px] border border-[#14222e]/10 bg-white">
        <table className="w-full min-w-[720px] border-collapse text-left text-sm">
          <thead className="bg-[#f7f3eb] text-xs tracking-wide text-[#5e584f] uppercase">
            <tr>
              <th className="px-3 py-3 font-semibold">Scelta</th>
              <th className="px-3 py-3 font-semibold">Numero</th>
              <th className="px-3 py-3 font-semibold">Contraente</th>
              <th className="px-3 py-3 font-semibold">Compagnia</th>
              <th className="px-3 py-3 font-semibold">Scadenza</th>
              <th className="px-3 py-3 font-semibold">Incasso</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-t border-[#14222e]/8">
                <td className="px-3 py-3">
                  <input
                    type="checkbox"
                    aria-label={`Seleziona ${row.numero}`}
                    checked={Boolean(scelte[row.id])}
                    onChange={() => alterna(row.id)}
                  />
                </td>
                <td className="px-3 py-3 font-medium">{row.numero}</td>
                <td className="px-3 py-3">{row.contraente}</td>
                <td className="px-3 py-3">{row.compagnia}</td>
                <td className="px-3 py-3">{formatDay(row.scadenza)}</td>
                <td className="px-3 py-3">{row.incassata ? "Incassata" : "Non incassata"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Incasso({
  periodoId,
  giaIncassata,
  data,
  modalita,
}: {
  periodoId: string;
  giaIncassata: boolean;
  data: string;
  modalita: string;
}) {
  const router = useRouter();
  const [aperto, setAperto] = useState(false);
  const [errore, setErrore] = useState("");
  const [attesa, setAttesa] = useState(false);

  async function salva(formData: FormData) {
    setAttesa(true);
    setErrore("");
    const esito = await incassaPolizza(formData);
    setAttesa(false);
    if (!esito.ok) {
      setErrore(esito.error);
      return;
    }
    setAperto(false);
    router.refresh();
  }

  if (!aperto) {
    return (
      <button
        type="button"
        className="rounded-full bg-white px-4 py-2 text-sm font-semibold text-[#14222e] ring-1 ring-[#14222e]/15"
        onClick={() => setAperto(true)}
      >
        {giaIncassata ? "Aggiorna incasso" : "Incassa"}
      </button>
    );
  }

  return (
    <form action={salva} className="flex flex-wrap items-end gap-3">
      <input type="hidden" name="id" value={periodoId} />
      <label className="text-sm text-[#14222e]">
        Stato
        <select name="incassata" defaultValue={giaIncassata ? "incassata" : "incassata"} className="mt-1 block rounded-xl border border-[#14222e]/15 bg-white px-3 py-2">
          <option value="incassata">Incassata</option>
          <option value="da_incassare">Non incassata</option>
        </select>
      </label>
      <label className="text-sm text-[#14222e]">
        Data
        <input name="dataIncasso" type="date" defaultValue={data} className="mt-1 block rounded-xl border border-[#14222e]/15 bg-white px-3 py-2" />
      </label>
      <label className="text-sm text-[#14222e]">
        Modalità, se c&apos;è
        <select name="modalita" defaultValue={modalita} className="mt-1 block rounded-xl border border-[#14222e]/15 bg-white px-3 py-2">
          <option value="" disabled>
            Scegli la modalità
          </option>
          {MODALITA_PAGAMENTO.map((voce) => (
            <option key={voce.value} value={voce.value}>
              {voce.label}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" disabled={attesa} className="rounded-full bg-[#c45c26] px-4 py-2 text-sm font-semibold text-white">
        {attesa ? "Salvo…" : "Salva incasso"}
      </button>
      {errore ? <p className="w-full text-sm text-[#9f1d1d]">{errore}</p> : null}
    </form>
  );
}

function formatDay(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}/.test(value)) return value || "—";
  const [year, month, day] = value.slice(0, 10).split("-");
  return `${day}/${month}/${year}`;
}
