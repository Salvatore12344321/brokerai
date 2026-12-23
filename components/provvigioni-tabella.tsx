"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { aggiornaCategoriaRegolaAction } from "@/app/actions/nodi-provvigionali";
import type { ProvvigioneRiga } from "@/lib/anagrafiche-soggetto-shared";
import { getLineaById, getLineaByNomeOrId, TUTTE_LE_LINEE } from "@/lib/tassonomia-prodotti";

function nomeCategoria(lineaId: string | null | undefined): string {
  if (!lineaId) return "—";
  return getLineaById(lineaId)?.nome ?? getLineaByNomeOrId(lineaId)?.nome ?? lineaId;
}

function badgeStato(riga: ProvvigioneRiga) {
  const stato = riga.statoValore || "percentuale";
  if (stato === "riservato_direzione") return "Riservato Direzione";
  if (stato === "non_disponibile") return "ND";
  if (stato === "formula") return riga.valoreTestuale || "Formula";
  if (stato === "fisso_euro") return riga.valoreTestuale || "Fisso €";
  return null;
}

function etichettaBase(base?: string) {
  if (base === "imponibile") return "Imp.";
  if (base === "lordo") return "Lordo";
  return "—";
}

const OPZIONI_LINEA = TUTTE_LE_LINEE.map((l) => ({ id: l.id, nome: l.nome, macro: l.macro }));

function CategoriaSelect({ riga }: { riga: ProvvigioneRiga }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [valore, setValore] = useState(riga.lineaStandard || "non_classificato");
  const [errore, setErrore] = useState("");

  function onChange(next: string) {
    const prev = valore;
    setValore(next);
    setErrore("");
    startTransition(async () => {
      const result = await aggiornaCategoriaRegolaAction({
        regolaId: riga.id,
        lineaStandard: next,
      });
      if (!result.ok) {
        setValore(prev);
        setErrore(result.error);
        return;
      }
      router.refresh();
    });
  }

  return (
    <div className="min-w-[160px]">
      <select
        className="w-full max-w-[220px] rounded-lg border border-[#14222e]/15 bg-white px-2 py-1.5 text-sm text-[#14222e] outline-none focus:border-[#c45c26]"
        value={valore}
        disabled={pending}
        aria-label={`Categoria di ${riga.prodotto}`}
        onChange={(e) => onChange(e.target.value)}
        title={nomeCategoria(valore)}
      >
        {OPZIONI_LINEA.map((opt) => (
          <option key={opt.id} value={opt.id}>
            {opt.nome}
          </option>
        ))}
      </select>
      {pending ? <p className="mt-1 text-[10px] text-[#5e584f]">Salvataggio…</p> : null}
      {errore ? <p className="mt-1 text-[10px] text-[#8a3d16]">{errore}</p> : null}
    </div>
  );
}

function etichettaCanaleRiga(canale: string | null | undefined) {
  const c = String(canale ?? "").trim();
  if (!c || c.toLowerCase() === "diretto") return "Diretto";
  return `via ${c}`;
}

export function ProvvigioniTabellaMandato({
  righe,
  mostraCompagnia = true,
  mostraCanale = false,
  filtroCompagnia,
  titolo = "Tabella Provvigioni del Mandato",
}: {
  righe: ProvvigioneRiga[];
  mostraCompagnia?: boolean;
  /** Badge canale per subagente (Diretto / via Partner). */
  mostraCanale?: boolean;
  /** Se valorizzato, mostra solo le voci di quella compagnia. */
  filtroCompagnia?: string | null;
  titolo?: string;
}) {
  if (righe.length === 0) {
    return (
      <p className="rounded-[24px] border border-[#14222e]/10 bg-white px-5 py-6 text-sm text-[#5e584f]">
        Nessuna voce di mandato ancora. Carica lo schema/tabella PDF nella sezione Documenti e attendi l&apos;import.
      </p>
    );
  }

  const filtrate = filtroCompagnia
    ? righe.filter((r) => r.compagnia.trim().toLocaleLowerCase("it-IT") === filtroCompagnia.trim().toLocaleLowerCase("it-IT"))
    : righe;

  const ordinate = [...filtrate].sort(
    (a, b) => (a.ordineRiga ?? 99999) - (b.ordineRiga ?? 99999) || a.prodotto.localeCompare(b.prodotto, "it"),
  );

  return (
    <div className="overflow-x-auto rounded-[28px] border border-[#14222e]/10 bg-white">
      <div className="border-b border-[#14222e]/8 px-5 py-3">
        <p className="text-xs font-semibold tracking-[0.14em] text-[#c45c26] uppercase">{titolo}</p>
        <p className="mt-1 text-sm text-[#5e584f]">{ordinate.length} voci · ordine del PDF · clicca CATEGORIA per correggere</p>
      </div>
      <table className="w-full min-w-[720px] border-collapse text-left text-sm">
        <thead className="bg-[#f7f3eb] text-xs tracking-wide text-[#5e584f] uppercase">
          <tr>
            {mostraCompagnia ? <th className="px-4 py-3 font-semibold">Compagnia</th> : null}
            {mostraCanale ? <th className="px-4 py-3 font-semibold">Canale</th> : null}
            <th className="px-4 py-3 font-semibold">Sezione / Ramo</th>
            <th className="px-4 py-3 font-semibold">Prodotto / Rischio</th>
            <th className="px-4 py-3 font-semibold">Nuova (N)</th>
            <th className="px-4 py-3 font-semibold">Rinnovo (R)</th>
            <th className="px-4 py-3 font-semibold">Base</th>
            <th className="px-4 py-3 font-semibold">Categoria</th>
          </tr>
        </thead>
        <tbody>
          {ordinate.map((riga) => {
            const speciale = badgeStato(riga);
            const ricorrente = riga.ricorrente && riga.percentuale !== "—" && riga.percentuale === riga.percentualeAccessorie;
            return (
              <tr key={riga.id} className="border-t border-[#14222e]/8 align-top">
                {mostraCompagnia ? (
                  <td className="px-4 py-3 font-medium text-[#14222e]">{riga.compagnia}</td>
                ) : null}
                {mostraCanale ? (
                  <td className="px-4 py-3 whitespace-nowrap">
                    <span className="rounded-full bg-[#f7f3eb] px-2 py-1 text-xs font-medium text-[#5e584f]">
                      {etichettaCanaleRiga(riga.canaleOrigine)}
                    </span>
                  </td>
                ) : null}
                <td className="px-4 py-3 whitespace-nowrap text-[#14222e]">
                  {riga.sezioneMandato || "—"}
                </td>
                <td className="px-4 py-3 text-[#14222e]">
                  <span className="leading-5">{riga.prodotto}</span>
                  {riga.daVerificare ? (
                    <span
                      className="ml-2 inline-block rounded-full bg-[#f8ece4] px-2 py-0.5 text-[10px] font-semibold tracking-wide text-[#8a3d16] uppercase"
                      title={[riga.pagina ? `Pag. ${riga.pagina}` : "", riga.citazione || ""].filter(Boolean).join(" · ")}
                    >
                      Da verificare
                    </span>
                  ) : null}
                </td>
                <td className="px-4 py-3 whitespace-nowrap">
                  {speciale ? (
                    <span className="rounded-full bg-[#f7f3eb] px-2 py-1 text-xs font-medium text-[#5e584f]">{speciale}</span>
                  ) : (
                    <>
                      {riga.percentuale}
                      {ricorrente ? (
                        <span className="ml-2 text-[10px] font-semibold tracking-wide text-[#c45c26] uppercase">Ricorrente</span>
                      ) : null}
                    </>
                  )}
                </td>
                <td className="px-4 py-3 whitespace-nowrap">
                  {speciale ? "—" : ricorrente ? riga.percentuale : riga.percentualeAccessorie}
                </td>
                <td className="px-4 py-3 whitespace-nowrap text-[#5e584f]">{etichettaBase(riga.baseCalcolo)}</td>
                <td className="px-4 py-3 text-[#5e584f]">
                  <CategoriaSelect key={`${riga.id}:${riga.lineaStandard ?? ""}`} riga={riga} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
