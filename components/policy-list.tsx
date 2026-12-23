"use client";

import { Fragment, useMemo, useState } from "react";
import type { ModificaPolizza, PolicyRow } from "@/lib/catalog";
import { PolicySheet } from "@/components/policy-sheet";
import type { ArchiveGroup } from "@/lib/archive";
import { formatItalianNumber } from "@/lib/policy";
import { Fascicolo } from "@/components/archive-files";
import { MasterLink } from "@/components/library-board";
import { PolicyCgaEditor, type CgaOption } from "@/components/policy-cga";
import { Nominativo } from "@/components/nominativo";

type Filter = "tutte" | "incassate" | "insolute";

const filters: { id: Filter; label: string }[] = [
  { id: "tutte", label: "Tutte" },
  { id: "incassate", label: "Incassate" },
  { id: "insolute", label: "Da Incassare (Insolute)" },
];

function contiene(haystack: string, needle: string) {
  if (!needle.trim()) return true;
  return haystack.toLocaleLowerCase("it-IT").includes(needle.trim().toLocaleLowerCase("it-IT"));
}

function nelPeriodo(giorno: string, dal: string, al: string) {
  const day = giorno.slice(0, 10);
  if (!day) return false;
  if (dal && day < dal) return false;
  if (al && day > al) return false;
  return true;
}

export function PolicyList({
  rows,
  files,
  sets,
}: {
  rows: PolicyRow[];
  files: Record<string, ArchiveGroup[]>;
  sets: CgaOption[];
}) {
  const [filter, setFilter] = useState<Filter>("tutte");
  const [contraente, setContraente] = useState("");
  const [compagnia, setCompagnia] = useState("");
  const [prodotto, setProdotto] = useState("");
  const [targa, setTarga] = useState("");
  const [numero, setNumero] = useState("");
  const [scadenzaDal, setScadenzaDal] = useState("");
  const [scadenzaAl, setScadenzaAl] = useState("");
  const [scheda, setScheda] = useState<{ dati: ModificaPolizza; ridotta: boolean } | null>(null);
  const [aperte, setAperte] = useState<Record<string, boolean>>({});

  const visible = useMemo(() => {
    return rows.filter((row) => {
      if (filter === "incassate" && !row.incassata) return false;
      if (filter === "insolute" && row.incassata) return false;
      if (!contiene(row.contraente, contraente)) return false;
      if (!contiene(row.compagnia, compagnia)) return false;
      if (!contiene(row.prodotto, prodotto)) return false;
      if (!contiene(row.targa ?? "", targa)) return false;
      if (!contiene(row.numero, numero)) return false;
      if (scadenzaDal || scadenzaAl) {
        const annuaOk = nelPeriodo(row.scadenza, scadenzaDal, scadenzaAl);
        const periodoOk = row.periodi.some(
          (periodo) =>
            nelPeriodo(periodo.al, scadenzaDal, scadenzaAl) ||
            nelPeriodo(periodo.dal, scadenzaDal, scadenzaAl),
        );
        if (!annuaOk && !periodoOk) return false;
      }
      return true;
    });
  }, [rows, filter, contraente, compagnia, prodotto, targa, numero, scadenzaDal, scadenzaAl]);

  const filtriAttivi = Boolean(
    contraente || compagnia || prodotto || targa || numero || scadenzaDal || scadenzaAl,
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filtro incasso">
        {filters.map((item) => {
          const count =
            item.id === "incassate"
              ? rows.filter((row) => row.incassata).length
              : item.id === "insolute"
                ? rows.filter((row) => !row.incassata).length
                : rows.length;
          const selected = filter === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={selected}
              onClick={() => setFilter(item.id)}
              className={`rounded-full px-4 py-2 text-sm font-semibold ${
                selected ? "bg-[#14222e] text-white" : "bg-white text-[#14222e] ring-1 ring-[#14222e]/15"
              }`}
            >
              {item.label}
              <span className="ml-2 font-medium opacity-70">{count}</span>
            </button>
          );
        })}
      </div>

      <div className="grid gap-3 rounded-[24px] border border-[#14222e]/10 bg-white p-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        <CampoFiltro label="Contraente" value={contraente} onChange={setContraente} placeholder="Nome o ragione sociale" />
        <CampoFiltro label="Compagnia" value={compagnia} onChange={setCompagnia} placeholder="Compagnia" />
        <CampoFiltro label="Prodotto" value={prodotto} onChange={setProdotto} placeholder="Denominazione prodotto" />
        <CampoFiltro label="Targa" value={targa} onChange={setTarga} placeholder="Targa" />
        <CampoFiltro label="Numero polizza" value={numero} onChange={setNumero} placeholder="Numero" />
        <label className="flex flex-col gap-1 text-sm text-[#14222e]">
          <span className="font-medium">Scadenze dal</span>
          <input
            type="date"
            value={scadenzaDal}
            onChange={(evento) => setScadenzaDal(evento.target.value)}
            className="rounded-xl border border-[#14222e]/15 bg-white px-3 py-2 text-sm"
          />
        </label>
        <label className="flex flex-col gap-1 text-sm text-[#14222e]">
          <span className="font-medium">Scadenze al</span>
          <input
            type="date"
            value={scadenzaAl}
            onChange={(evento) => setScadenzaAl(evento.target.value)}
            className="rounded-xl border border-[#14222e]/15 bg-white px-3 py-2 text-sm"
          />
        </label>
        {filtriAttivi ? (
          <div className="flex items-end">
            <button
              type="button"
              className="rounded-full bg-white px-4 py-2 text-sm font-semibold text-[#14222e] ring-1 ring-[#14222e]/15"
              onClick={() => {
                setContraente("");
                setCompagnia("");
                setProdotto("");
                setTarga("");
                setNumero("");
                setScadenzaDal("");
                setScadenzaAl("");
              }}
            >
              Pulisci filtri
            </button>
          </div>
        ) : null}
      </div>

      {visible.length === 0 ? (
        <p className="rounded-[28px] border border-[#14222e]/10 bg-white px-6 py-10 text-sm text-[#5e584f]">
          {rows.length === 0 ? "Nessuna polizza salvata per questa agenzia." : "Nessuna polizza in questo filtro."}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-[28px] border border-[#14222e]/10 bg-white">
          <table className="w-full min-w-[1180px] border-collapse text-left text-sm">
            <caption className="sr-only">Elenco polizze dell&apos;agenzia</caption>
            <thead className="bg-[#f7f3eb] text-xs tracking-wide text-[#5e584f] uppercase">
              <tr>
                <th className="px-3 py-3 font-semibold">Numero Polizza</th>
                <th className="px-3 py-3 font-semibold">Contraente</th>
                <th className="px-3 py-3 font-semibold">Compagnia</th>
                <th className="px-3 py-3 font-semibold">Prodotto</th>
                <th className="px-3 py-3 font-semibold">
                  Rete
                  <span className="mt-1 flex gap-1.5 font-normal normal-case tracking-normal" aria-hidden="true">
                    <span className="inline-block h-2 w-2 rounded-full bg-[#c45c26]" title="Subagente" />
                    <span className="inline-block h-2 w-2 rounded-full bg-[#2f5d8a]" title="Collaboratore a monte" />
                    <span className="inline-block h-2 w-2 rounded-full bg-[#6b5344]" title="Collaboratore a valle" />
                  </span>
                </th>
                <th className="px-3 py-3 font-semibold">Targa</th>
                <th className="px-3 py-3 font-semibold">Scadenza Annuale</th>
                <th className="px-3 py-3 text-right font-semibold">
                  Premio
                  <br />
                  Lordo
                </th>
                <th className="px-3 py-3 font-semibold">Stato Incasso</th>
                <th className="px-3 py-3 font-semibold">Documenti</th>
                <th className="sticky right-0 z-10 bg-[#f7f3eb] px-3 py-3 font-semibold shadow-[-6px_0_8px_rgba(20,34,46,.06)]">
                  Chiedi
                </th>
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => {
                const quietanze = row.periodi.filter((periodo) => !periodo.inElenco);
                const contratto = row.documentiIds
                  .map((id) => pdfConEtichetta(files[id], "Contratto"))
                  .find((file) => file);
                // Chiedi serve fascicolo CGA + contratto/schema (anche se il contratto è su un'altra quietanza del gruppo).
                const disponibile = Boolean(row.fascicolo) && (Boolean(contratto) || row.haSimplo);
                const aperta = Boolean(aperte[row.id]);
                return (
                  <Fragment key={row.id}>
                    <tr
                      className={`border-t border-[#14222e]/8 ${aperta ? "bg-[#fbfaf7]" : ""} ${quietanze.length ? "cursor-pointer" : ""}`}
                      onClick={(evento) => {
                        if (!quietanze.length) return;
                        const nodo = evento.target as HTMLElement;
                        if (nodo.closest("a, button, input, select, textarea, label, summary, details")) return;
                        setAperte((correnti) => ({ ...correnti, [row.id]: !correnti[row.id] }));
                      }}
                    >
                      <td className="px-3 py-3 font-medium text-[#14222e]">
                        {quietanze.length ? (
                          <button
                            type="button"
                            aria-expanded={aperta}
                            className="mr-2 inline-flex h-6 w-6 items-center justify-center rounded-full text-sm text-[#c45c26] ring-1 ring-[#c45c26]/30"
                            onClick={() => setAperte((correnti) => ({ ...correnti, [row.id]: !correnti[row.id] }))}
                          >
                            <span className="sr-only">{aperta ? "Chiudi le quietanze" : "Apri le quietanze"}</span>
                            {aperta ? "▾" : "▸"}
                          </button>
                        ) : null}
                        {row.numero}
                        {row.fascicolo ? (
                          <MasterLink id={row.fascicolo.id} titolo={row.fascicolo.titolo} />
                        ) : row.fascicoloStato === "assente" ? (
                          <span className="mt-1 block max-w-xs text-xs leading-5 text-[#5e584f]">
                            Fascicolo CGA assente.
                          </span>
                        ) : null}
                        {row.fascicoloStato === "sconosciuto" ? null : (
                          <PolicyCgaEditor
                            key={`${row.id}-${row.fascicolo?.id ?? "nessuno"}`}
                            polizzaId={row.id}
                            currentId={row.fascicolo?.id ?? ""}
                            compagnia={row.compagnia}
                            sets={sets}
                          />
                        )}
                      </td>
                      <td className="px-3 py-3">
                        <Nominativo nome={row.contraente} voci={row.anagrafica} />
                      </td>
                      <td className="px-3 py-3">{row.compagnia}</td>
                      <td className="px-3 py-3">{row.prodotto || "—"}</td>
                      <td className="px-3 py-3">
                        <PalliniRete rete={row.rete} />
                      </td>
                      <td className="px-3 py-3">{row.targa ?? "—"}</td>
                      <td className="px-3 py-3">{formatDay(row.scadenza)}</td>
                      <td className="px-3 py-3 text-right font-medium whitespace-nowrap tabular-nums">
                        {formatItalianNumber(row.premioLordo)}&nbsp;€
                      </td>
                      <td className="px-3 py-3">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${
                            row.incassata ? "bg-[#e7f2ea] text-[#1f6b4a]" : "bg-[#fff4d6] text-[#8a5a00]"
                          }`}
                        >
                          {row.incassata ? "Incassata" : "Insoluta"}
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        <Fascicolo groups={documentiPolizza(row.documentiIds, files)} empty="Nessun documento" />
                      </td>
                      <td
                        className={`sticky right-0 z-10 px-3 py-3 shadow-[-6px_0_8px_rgba(20,34,46,.06)] ${
                          aperta ? "bg-[#fbfaf7]" : "bg-white"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setScheda({ dati: row.modifica, ridotta: false })}
                          className="block font-medium text-[#14222e] underline-offset-2 hover:underline"
                        >
                          Dati
                        </button>
                        <button
                          type="button"
                          data-chiedi-apri={row.id}
                          data-numero={row.numero}
                          data-disponibile={disponibile ? "1" : "0"}
                          className="mt-1 block font-semibold text-[#c45c26] underline-offset-2 hover:underline"
                          title={
                            disponibile
                              ? "Domande sul contratto e sul fascicolo condizioni"
                              : "Collega il fascicolo CGA e assicurati che ci sia il contratto/schema"
                          }
                        >
                          Chiedi
                        </button>
                        {!disponibile ? (
                          <span className="mt-1 block max-w-[9rem] text-[11px] leading-4 text-[#8a6a4a]">
                            {row.fascicolo
                              ? "Manca il contratto/schema"
                              : "Serve il fascicolo CGA"}
                          </span>
                        ) : null}
                      </td>
                    </tr>
                    {aperta
                      ? quietanze.map((periodo) => {
                          const quietanza = pdfConEtichetta(files[periodo.id], "Quietanza");
                          return (
                            <tr key={periodo.id} className="border-t border-[#eadccb] bg-[#f8f1e8] text-[13px] text-[#6b5344]">
                              <td colSpan={11} className="px-3 py-2">
                                <div className="ml-8 flex flex-wrap items-center gap-x-4 gap-y-2 border-l-2 border-[#c45c26]/45 pl-3">
                                  <span className="text-[11px] font-semibold tracking-wide text-[#c45c26] uppercase">
                                    Quietanza
                                  </span>
                                  <PalliniRete rete={periodo.rete} />
                                  <span>Decorrenza {formatDay(periodo.dal)}</span>
                                  <span>Scadenza {formatDay(periodo.al)}</span>
                                  <span>
                                    {periodo.dataPagamento
                                      ? `Pagata il ${formatDay(periodo.dataPagamento)}`
                                      : "Non pagata"}
                                  </span>
                                  <span>{periodo.modalita || "Modalità non indicata"}</span>
                                  <span className="tabular-nums">{periodo.premio}</span>
                                  <span>{periodo.incasso}</span>
                                  {quietanza ? (
                                    <PdfLink id={quietanza.id} etichetta="PDF quietanza" />
                                  ) : (
                                    <span className="text-[11px] text-[#8a6a4a]">PDF non archiviato</span>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => setScheda({ dati: periodo.modifica, ridotta: true })}
                                    className="font-semibold text-[#8a3d16] underline-offset-2 hover:underline"
                                  >
                                    Dati
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {scheda ? <PolicySheet dati={scheda.dati} ridotta={scheda.ridotta} onClose={() => setScheda(null)} /> : null}
    </div>
  );
}

function CampoFiltro({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  return (
    <label className="flex flex-col gap-1 text-sm text-[#14222e]">
      <span className="font-medium">{label}</span>
      <input
        type="search"
        value={value}
        placeholder={placeholder}
        onChange={(evento) => onChange(evento.target.value)}
        className="rounded-xl border border-[#14222e]/15 bg-white px-3 py-2 text-sm"
      />
    </label>
  );
}

/** Tutti i PDF legati alla polizza (contratto, quietanze, libretto, …) sulla riga principale. */
function documentiPolizza(ids: string[], files: Record<string, ArchiveGroup[]>) {
  const merged = new Map<string, ArchiveGroup>();
  for (const id of ids) {
    for (const group of files[id] ?? []) {
      if (!group.files.length && !group.nota) continue;
      const current = merged.get(group.titolo);
      if (!current) {
        merged.set(group.titolo, { titolo: group.titolo, nota: group.nota, files: [...group.files] });
        continue;
      }
      const seen = new Set(current.files.map((file) => file.id));
      for (const file of group.files) {
        if (seen.has(file.id)) continue;
        current.files.push(file);
      }
    }
  }
  return [...merged.values()];
}

function pdfConEtichetta(groups: ArchiveGroup[] | undefined, etichetta: string) {
  for (const group of groups ?? []) {
    const file = group.files.find((item) => item.etichetta === etichetta);
    if (file) return file;
  }
  return null;
}

function PdfLink({ id, etichetta }: { id: string; etichetta: string }) {
  return (
    <a
      className="font-semibold text-[#c45c26] underline-offset-2 hover:underline"
      href={`/api/documento/${id}`}
      target="_blank"
      rel="noopener"
    >
      {etichetta}
    </a>
  );
}

function PalliniRete({ rete }: { rete: PolicyRow["rete"] }) {
  return (
    <div className="flex items-center gap-1.5" role="list" aria-label="Collaborazioni in rete">
      <Pallino attivo={rete.subagente} colore="#c45c26" etichetta="Subagente" dettaglio={rete.subagenteDettaglio} />
      <Pallino attivo={rete.monte} colore="#2f5d8a" etichetta="Collaboratore a monte" dettaglio={rete.monteDettaglio} />
      <Pallino attivo={rete.valle} colore="#6b5344" etichetta="Collaboratore a valle" dettaglio={rete.valleDettaglio} />
    </div>
  );
}

function Pallino({
  attivo,
  colore,
  etichetta,
  dettaglio,
}: {
  attivo: boolean;
  colore: string;
  etichetta: string;
  dettaglio: string;
}) {
  const stato = attivo ? "presente" : "assente";
  return (
    <span role="listitem" className="group relative inline-flex">
      <span
        aria-label={`${etichetta}: ${stato}${dettaglio ? `. ${dettaglio}` : ""}`}
        className="inline-block h-2.5 w-2.5 rounded-full"
        style={{
          backgroundColor: attivo ? colore : "transparent",
          boxShadow: attivo ? undefined : `inset 0 0 0 1.5px ${colore}`,
          opacity: attivo ? 1 : 0.35,
        }}
      />
      <span
        className="pointer-events-none absolute bottom-[calc(100%+8px)] left-1/2 z-20 hidden w-max max-w-[220px] -translate-x-1/2 rounded-xl bg-[#14222e] px-3 py-2 text-left text-[11px] leading-snug text-[#f6f1e8] shadow-lg group-hover:block"
        role="tooltip"
      >
        <span className="block font-semibold">{etichetta}</span>
        <span className="mt-0.5 block opacity-90">{attivo ? dettaglio || "Presente" : "Assente"}</span>
      </span>
    </span>
  );
}

function formatDay(value: string) {
  const [year, month, day] = value.slice(0, 10).split("-");
  if (!year || !month || !day) return value;
  return `${day}/${month}/${year}`;
}
