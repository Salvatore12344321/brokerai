"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { cercaCollaborazioneRui, salvaCollaborazioneRui } from "@/app/actions/rui";
import { hrefSoggetto, type SoggettoTipo } from "@/lib/anagrafiche-soggetto-shared";
import { sezioneTesto, testoSede, type AnagraficheData, type MandanteCard, type SedeCard } from "@/lib/anagrafiche-shared";
import type { RicercaCollaborazione } from "@/lib/rui";

const filtri = [
  { id: "tutte", label: "Tutte" },
  { id: "compagnia", label: "Compagnie" },
  { id: "agente", label: "Agenti" },
  { id: "broker", label: "Broker" },
] as const;

const tipoLabel: Record<MandanteCard["tipo"], string> = {
  compagnia: "Compagnia",
  agente: "Agente",
  broker: "Broker",
};

export function AnagraficheBoard({ data }: { data: AnagraficheData }) {
  const [filtro, setFiltro] = useState<(typeof filtri)[number]["id"]>("tutte");
  const [ricerca, setRicerca] = useState("");
  const mostraMandanti = filtro === "tutte" || filtro === "compagnia";
  const collaborazioni = data.collaborazioni.filter((item) => filtro === "tutte" || item.tipo === filtro);
  const query = ricerca.trim().toLowerCase();
  const collaboratori = useMemo(
    () =>
      data.collaboratori.filter((person) => {
        if (!query) return true;
        return `${person.denominazione} ${person.rui}`.toLowerCase().includes(query);
      }),
    [data.collaboratori, query],
  );
  const sedi = data.agenzia?.sedi ?? [];

  return (
    <div className="flex flex-col gap-10">
      {data.notice ? (
        <p
          className={`rounded-2xl px-4 py-3 text-sm ${
            /inoperativ/i.test(data.notice) ? "bg-[#fdecec] font-semibold text-[#9f1d1d]" : "bg-[#f8ece4] text-[#8a3d16]"
          }`}
          role="status"
        >
          {data.notice}
        </p>
      ) : null}

      <section className="flex flex-col gap-4">
        <h2 className="font-serif text-2xl text-[#14222e]">La tua anagrafica</h2>
        {data.agenzia ? (
          <article className="rounded-[28px] border border-[#14222e]/10 bg-white px-6 py-6">
            <p className="text-xs font-semibold tracking-[0.16em] text-[#c45c26]">AGENZIA</p>
            <h3 className="mt-2 font-serif text-3xl text-[#14222e]">{data.agenzia.denominazione || "Agenzia"}</h3>
            <dl className="mt-5 grid gap-4 sm:grid-cols-2">
              <Item label="Accesso" value={data.agenzia.accesso ?? ""} />
              <Item label="Titolare" value={data.agenzia.titolare} />
              <Item label="Sezione RUI" value={sezioneTesto(data.agenzia.sezione)} />
              <Item label="Numero RUI" value={data.agenzia.rui} />
              <Sedi sedi={sedi} />
            </dl>
            <p className="mt-6 border-t border-[#14222e]/10 pt-4 text-sm text-[#9a4e22]">
              {data.mandanti.length} {data.mandanti.length === 1 ? "Compagnia mandante" : "Compagnie mandanti"}
              {" · "}
              {data.collaboratori.length} {data.collaboratori.length === 1 ? "collaboratore" : "collaboratori"}
              {" · "}
              {data.collaborazioni.length}{" "}
              {data.collaborazioni.length === 1 ? "collaborazione orizzontale" : "collaborazioni orizzontali"}
            </p>
          </article>
        ) : (
          <Empty text="L'anagrafica dell'agenzia non è ancora disponibile." />
        )}
      </section>

      <section className="flex flex-col gap-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 className="font-serif text-2xl text-[#14222e]">Mandanti e collaborazioni</h2>
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Mandanti e collaborazioni">
            {filtri.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={filtro === item.id}
                onClick={() => setFiltro(item.id)}
                className={`rounded-full px-3 py-1.5 text-sm font-semibold ${
                  filtro === item.id ? "bg-[#14222e] text-white" : "bg-white text-[#14222e]"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
        {mostraMandanti ? (
          <div className="flex flex-col gap-3">
            <h3 className="font-serif text-xl text-[#14222e]">Mandanti</h3>
            <p className="text-sm text-[#5e584f]">Compagnie con mandato diretto.</p>
            {data.mandanti.length === 0 ? (
              <Empty text="Nessuna mandante letta dal RUI." />
            ) : (
              <Elenco voci={data.mandanti} tipo="mandante" />
            )}
          </div>
        ) : null}
        {filtro !== "compagnia" ? (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <h3 className="font-serif text-xl text-[#14222e]">Collaborazioni</h3>
              <AggiungiCollaborazione />
            </div>
            <p className="text-sm text-[#5e584f]">Collaborazione orizzontale</p>
            {collaborazioni.length === 0 ? (
              <Empty text="Nessuna collaborazione. Aggiungila dal RUI con il numero di iscrizione dell'agente o del broker." />
            ) : (
              <Elenco voci={collaborazioni} tipo="collaborazione" />
            )}
          </div>
        ) : null}
      </section>

      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="font-serif text-2xl text-[#14222e]">Collaboratori</h2>
            <p className="mt-1 text-sm text-[#5e584f]">Subagenti e dipendenti</p>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-sm font-medium text-[#14222e]">
              Cerca
              <input
                value={ricerca}
                onChange={(event) => setRicerca(event.target.value)}
                className="mt-1 block w-64 rounded-xl border border-[#14222e]/15 bg-white px-3 py-2 font-normal"
              />
            </label>
          </div>
        </div>
        {collaboratori.length === 0 ? (
          <Empty text="Nessun collaboratore di sezione E. La rete viene recuperata dal RUI al momento della registrazione." />
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {collaboratori.map((person) => (
              <Link
                key={person.id}
                href={hrefSoggetto("collaboratore", person.id)}
                className="rounded-[24px] border border-[#14222e]/10 bg-white px-5 py-5 transition-colors hover:border-[#c45c26]/40 hover:bg-[#fbf8f2]"
              >
                <p className="text-xs font-semibold tracking-[0.16em] text-[#c45c26]">
                  {sezioneTesto(person.sezione || "E").toUpperCase()}
                </p>
                <h3 className="mt-2 font-serif text-xl text-[#14222e]">{person.denominazione}</h3>
                {person.rui ? <p className="mt-2 text-sm text-[#5e584f]">RUI {person.rui}</p> : null}
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function AggiungiCollaborazione() {
  const router = useRouter();
  const [aperta, setAperta] = useState(false);
  const [nome, setNome] = useState("");
  const [cognome, setCognome] = useState("");
  const [rui, setRui] = useState("");
  const [attesa, setAttesa] = useState<"" | "cerca" | "salva">("");
  const [errore, setErrore] = useState("");
  const [profilo, setProfilo] = useState<RicercaCollaborazione | null>(null);
  const [scelta, setScelta] = useState("");

  async function cerca() {
    setErrore("");
    setProfilo(null);
    setScelta("");
    setAttesa("cerca");
    const result = await cercaCollaborazioneRui(rui, nome, cognome);
    setAttesa("");
    if (!result.ok) {
      setErrore(result.error);
      return;
    }
    setProfilo(result.profilo);
    const libere = result.profilo.societa.filter((item) => !item.giaCensita);
    if (libere.length === 1) setScelta(libere[0].rui);
  }

  function rinuncia() {
    setErrore("");
    setProfilo(null);
    setScelta("");
    setNome("");
    setCognome("");
    setRui("");
    setAperta(false);
  }

  async function conferma() {
    const societa = profilo?.societa.find((item) => item.rui === scelta);
    if (!societa || societa.giaCensita) {
      setErrore(
        societa?.giaCensita
          ? societa.individuale
            ? "Questo intermediario a titolo individuale è già in anagrafica."
            : "Questa società è già censita per questo intermediario."
          : profilo && profilo.societa.some((item) => !item.individuale)
            ? "Seleziona la società."
            : "Conferma l'iscrizione.",
      );
      return;
    }
    setErrore("");
    setAttesa("salva");
    const result = await salvaCollaborazioneRui({
      nome: profilo?.nome ?? "",
      cognome: profilo?.cognome ?? "",
      ruiIntermediario: profilo?.rui ?? societa.rui,
      denominazione: societa.denominazione,
      rui: societa.rui,
      tipo: societa.tipo,
      individuale: societa.individuale,
      indirizzo: societa.indirizzo,
      cap: societa.cap,
      comune: societa.comune,
      provincia: societa.provincia,
    });
    setAttesa("");
    if (!result.ok) {
      setErrore(result.error);
      return;
    }
    setAperta(false);
    setNome("");
    setCognome("");
    setRui("");
    setProfilo(null);
    setScelta("");
    router.refresh();
  }

  return (
    <div className="flex flex-col items-stretch gap-3 sm:items-end">
      <button
        type="button"
        onClick={() => {
          setAperta((value) => !value);
          setErrore("");
        }}
        className="rounded-full border border-[#14222e] px-4 py-2 text-sm font-semibold text-[#14222e]"
      >
        Aggiungi collaborazione orizzontale
      </button>
      {aperta ? (
        <div className="w-full max-w-xl rounded-[24px] border border-[#14222e]/10 bg-white px-5 py-5 text-left">
          <p className="text-sm text-[#5e584f]">
            Indica nome, cognome e numero RUI. Se coincidono con il registro, parte la ricerca. Poi confermi se aggiungere la
            collaborazione.
          </p>
          <label className="mt-4 block text-sm font-medium text-[#14222e]">
            Nome
            <input
              value={nome}
              onChange={(event) => {
                setNome(event.target.value);
                setProfilo(null);
                setScelta("");
              }}
              className="mt-1 block w-full rounded-xl border border-[#14222e]/15 px-3 py-2 font-normal"
            />
          </label>
          <label className="mt-3 block text-sm font-medium text-[#14222e]">
            Cognome
            <input
              value={cognome}
              onChange={(event) => {
                setCognome(event.target.value);
                setProfilo(null);
                setScelta("");
              }}
              className="mt-1 block w-full rounded-xl border border-[#14222e]/15 px-3 py-2 font-normal"
            />
          </label>
          <label className="mt-3 block text-sm font-medium text-[#14222e]">
            Numero iscrizione RUI
            <input
              value={rui}
              onChange={(event) => {
                setRui(event.target.value.toUpperCase());
                setProfilo(null);
                setScelta("");
              }}
              placeholder="es. A000123456"
              className="mt-1 block w-full rounded-xl border border-[#14222e]/15 px-3 py-2 font-normal"
            />
          </label>
          <button
            type="button"
            onClick={() => void cerca()}
            disabled={attesa !== ""}
            className="mt-3 rounded-full bg-[#14222e] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
          >
            {attesa === "cerca" ? "Accesso al RUI…" : "Verifica e cerca"}
          </button>
          {attesa === "cerca" ? (
            <p className="mt-3 text-sm text-[#5e584f]" role="status">
              Stiamo verificando nome, cognome e RUI sul registro.
            </p>
          ) : null}
          {profilo ? (
            <div className="mt-4 flex flex-col gap-3">
              <div
                className={`rounded-2xl px-4 py-3 text-sm text-[#14222e] ${profilo.inoperativo ? "bg-[#fdecec]" : "bg-[#f7f3ea]"}`}
              >
                <p className="text-xs font-semibold tracking-wide text-[#8a8175]">Intermediario</p>
                <p className="mt-1 font-medium">{[profilo.cognome, profilo.nome].filter(Boolean).join(" ") || "—"}</p>
                <p className="mt-1">RUI {profilo.rui}</p>
                {profilo.inoperativo ? (
                  <p className="mt-2 text-sm font-semibold text-[#9f1d1d]">
                    {profilo.nome || profilo.cognome ? "Inoperativo" : "Inoperativa"}
                  </p>
                ) : null}
              </div>
              {profilo.societa.length === 1 && profilo.societa[0].individuale ? (
                <p className={`text-sm ${profilo.societa[0].inoperativo ? "font-semibold text-[#9f1d1d]" : "text-[#14222e]"}`}>
                  A titolo individuale
                  {profilo.societa[0].inoperativo ? ", inoperativo" : ""}.
                  {rigaIndirizzo(profilo.societa[0]) ? ` Indirizzo: ${rigaIndirizzo(profilo.societa[0])}.` : ""}
                </p>
              ) : (
                <fieldset className="flex flex-col gap-2">
                  <legend className="text-sm font-medium text-[#14222e]">
                    {profilo.societa.length > 1 ? "Scegli la società" : "Società"}
                  </legend>
                  {profilo.societa.map((item) => (
                    <label
                      key={item.rui}
                      className={`flex items-start gap-3 rounded-xl text-sm text-[#14222e] ${item.giaCensita ? "px-3 py-2 opacity-60" : ""} ${item.inoperativo ? "bg-[#fdecec] px-3 py-2" : ""}`}
                    >
                      <input
                        type="radio"
                        name="societa-collaborazione"
                        className="mt-1 accent-[#9a4e22]"
                        checked={scelta === item.rui}
                        disabled={item.giaCensita}
                        onChange={() => setScelta(item.rui)}
                      />
                      <span>
                        <span className="font-semibold">{item.denominazione}</span>
                        {" · "}
                        {item.rui}
                        {rigaIndirizzo(item) ? ` · ${rigaIndirizzo(item)}` : ""}
                        {item.giaCensita ? (
                          <span className="mt-1 block font-semibold text-[#14222e]">Già censita</span>
                        ) : null}
                        {item.inoperativo ? (
                          <span className="mt-1 block font-semibold text-[#9f1d1d]">Inoperativa</span>
                        ) : null}
                      </span>
                    </label>
                  ))}
                </fieldset>
              )}
              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => void conferma()}
                  disabled={attesa !== "" || !scelta}
                  className="rounded-full bg-[#14222e] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
                >
                  {attesa === "salva" ? "Salvo…" : "Aggiungi questa collaborazione"}
                </button>
                <button
                  type="button"
                  onClick={rinuncia}
                  disabled={attesa === "salva"}
                  className="rounded-full border border-[#14222e] px-4 py-2 text-sm font-semibold text-[#14222e] disabled:opacity-60"
                >
                  Rinuncia
                </button>
              </div>
            </div>
          ) : null}
          {errore ? (
            <p className="mt-3 rounded-2xl bg-[#fdecec] px-4 py-3 text-sm font-medium text-[#9f1d1d]" role="alert">
              {errore}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function rigaIndirizzo(item: { indirizzo?: string; cap?: string; comune?: string; provincia?: string }) {
  const luogo = [item.cap, item.comune, item.provincia].filter(Boolean).join(" ");
  return [item.indirizzo, luogo].filter(Boolean).join(", ");
}

function Elenco({ voci, tipo }: { voci: MandanteCard[]; tipo: SoggettoTipo }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {voci.map((item) => (
        <Link
          key={item.id}
          href={hrefSoggetto(tipo, item.id)}
          prefetch={false}
          className="block cursor-pointer rounded-[24px] border border-[#14222e]/10 bg-white px-5 py-5 transition-colors hover:border-[#c45c26]/40 hover:bg-[#fbf8f2]"
        >
          <p className="text-xs font-semibold tracking-[0.16em] text-[#c45c26]">{tipoLabel[item.tipo].toUpperCase()}</p>
          {tipo === "collaborazione" && (item.nome || item.cognome || item.ruiIntermediario) ? (
            <>
              <h3 className="mt-2 font-serif text-2xl text-[#9a4e22]">
                {item.individuale ? [item.cognome, item.nome].filter(Boolean).join(" ") || item.denominazione : item.denominazione}
              </h3>
              <p className="mt-1 text-sm tracking-wide text-[#9a4e22]/80">RUI {item.individuale ? item.ruiIntermediario || item.rui : item.rui}</p>
              <div className="mt-4 border-t border-[#14222e]/10 pt-3 text-sm text-[#5e584f]">
                {item.individuale ? null : (
                  <p>{[item.cognome, item.nome].filter(Boolean).join(" ")}{item.ruiIntermediario ? ` · RUI ${item.ruiIntermediario}` : ""}</p>
                )}
                {rigaIndirizzo(item) ? <p className={item.individuale ? "" : "mt-1"}>{rigaIndirizzo(item)}</p> : null}
              </div>
            </>
          ) : (
            <>
              <h3 className="mt-2 font-serif text-2xl text-[#14222e]">{item.denominazione}</h3>
              {item.rui ? <p className="mt-2 text-sm text-[#5e584f]">RUI {item.rui}</p> : null}
            </>
          )}
        </Link>
      ))}
    </div>
  );
}

function Sedi({ sedi }: { sedi: SedeCard[] }) {
  const righe = (sedi ?? []).map((sede) => testoSede(sede)).filter(Boolean);
  if (righe.length <= 1) return <Item label="Sede" value={righe[0] ?? ""} />;
  return (
    <div className="sm:col-span-2">
      <dt className="text-xs font-semibold tracking-wide text-[#8a8175]">Sedi operative</dt>
      <dd>
        <ul className="mt-2 flex flex-col gap-3">
          {righe.map((riga) => (
            <li key={riga} className="text-base text-[#14222e]">
              {riga}
            </li>
          ))}
        </ul>
      </dd>
    </div>
  );
}

function Item({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs font-semibold tracking-wide text-[#8a8175]">{label}</dt>
      <dd className="mt-1 text-base text-[#14222e]">{value || "—"}</dd>
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="rounded-[24px] border border-dashed border-[#14222e]/15 bg-white px-5 py-6 text-sm text-[#5e584f]">{text}</p>;
}
