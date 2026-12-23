"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { aggiornaDatiPolizza } from "@/app/actions/polizza-dati";
import type { ModificaPolizza } from "@/lib/catalog";
import { COLLABORAZIONI, FRAZIONAMENTI, MODALITA_PAGAMENTO } from "@/lib/policy";

const PRIMA_RATA = MODALITA_PAGAMENTO;

export function PolicySheet({
  dati,
  ridotta,
  onClose,
}: {
  dati: ModificaPolizza;
  ridotta: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const [incassata, setIncassata] = useState(dati.incassata);
  const [errore, setErrore] = useState("");
  const [attesa, setAttesa] = useState(false);
  const [canale, setCanale] = useState(dati.canale === "mandato_diretto" || !dati.canale ? "mandato_diretto" : "altra_agenzia");
  const [fornitore, setFornitore] = useState(dati.fornitoreMonte);
  const [ruiNota, setRuiNota] = useState("");

  const modalitaPagamento =
    dati.modalita === "rateale"
      ? [...MODALITA_PAGAMENTO, { value: "rateale", label: "Rateale" }]
      : MODALITA_PAGAMENTO;

  useEffect(() => {
    function chiudi(evento: KeyboardEvent) {
      if (evento.key === "Escape") onClose();
    }
    const precedente = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", chiudi);
    return () => {
      document.body.style.overflow = precedente;
      document.removeEventListener("keydown", chiudi);
    };
  }, [onClose]);

  async function cercaIntermediario(rui: string) {
    const codice = rui.trim();
    if (codice.length < 4) return;
    setRuiNota("Cerco nel registro RUI…");
    try {
      const response = await fetch(`/api/rui-lookup?rui=${encodeURIComponent(codice)}`);
      const corpo = (await response.json()) as { denominazione?: string; rui?: string; error?: string };
      if (!response.ok || !corpo.denominazione) {
        setRuiNota(corpo.error || "Nessun intermediario con questo RUI.");
        return;
      }
      const etichetta = `${corpo.denominazione}${corpo.rui ? ` · ${corpo.rui}` : ""}`;
      setFornitore(etichetta);
      setRuiNota(etichetta);
    } catch {
      setRuiNota("Il registro RUI non è raggiungibile. Riprova tra poco.");
    }
  }

  async function salva(formData: FormData) {
    setAttesa(true);
    setErrore("");
    const esito = await aggiornaDatiPolizza(formData);
    setAttesa(false);
    if (!esito.ok) {
      setErrore(esito.error);
      return;
    }
    router.refresh();
    onClose();
  }

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto overscroll-contain bg-[#f3efe6]/95"
      role="presentation"
      onClick={onClose}
    >
      <div className="flex min-h-full items-start justify-center p-4 sm:items-center sm:py-6">
        <form
          action={salva}
          role="dialog"
          aria-modal="true"
          aria-labelledby="scheda-polizza-titolo"
          className="flex max-h-[min(92dvh,920px)] w-full max-w-3xl flex-col overflow-hidden rounded-[28px] bg-white shadow-xl"
          onClick={(evento) => evento.stopPropagation()}
          onKeyDown={(evento) => {
            if (evento.key !== "Enter" || evento.repeat || evento.nativeEvent.isComposing) return;
            const nodo = evento.target;
            if (!(nodo instanceof HTMLElement) || nodo.tagName === "BUTTON" || nodo.tagName === "A" || nodo.tagName === "TEXTAREA") return;
            evento.preventDefault();
          }}
        >
          <input type="hidden" name="id" value={dati.id} />
          <input type="hidden" name="ambito" value={ridotta ? "quietanza" : "completa"} />

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 pt-6 pb-2">
            <h2 id="scheda-polizza-titolo" className="font-serif text-3xl text-[#14222e]">
              {ridotta ? "Dati della quietanza" : "Dati della polizza"}
            </h2>
            <p className="mt-2 text-sm leading-6 text-[#5e584f]">
              {ridotta
                ? "Qui si modificano date, pagamento e importi di questa quietanza. Numero, codice fiscale e gli altri dati restano sulla riga della polizza."
                : "I dati immessi in emissione. Numero di polizza, codice fiscale e partita IVA restano quelli della registrazione."}
            </p>

            <div className="mt-5 rounded-2xl bg-[#f6f1e8] px-4 py-3">
              <p className="text-xs font-semibold tracking-wide text-[#8a6a4a] uppercase">Non modificabili</p>
              <dl className="mt-2 grid gap-2 sm:grid-cols-3">
                <Fisso etichetta="Numero polizza" valore={dati.numero} />
                <Fisso etichetta="Codice fiscale" valore={dati.codiceFiscale || "—"} />
                <Fisso etichetta="Partita IVA" valore={dati.partitaIva || "—"} />
              </dl>
            </div>

            {ridotta ? null : (
              <>
                <Blocco titolo="Contraente">
                  <Campo label="Nominativo" name="contraente" defaultValue={dati.contraente} />
                  <Campo label="Indirizzo in anagrafica" name="indirizzo" defaultValue={dati.indirizzo} largo />
                  <p className="sm:col-span-2 -mt-1 text-xs leading-5 text-[#5e584f]">
                    L&apos;indirizzo si aggiorna solo in anagrafica. Ogni polizza conserva l&apos;indirizzo del proprio documento.
                  </p>
                  <Campo label="Telefono" name="telefono" defaultValue={dati.telefono} />
                  <Campo label="Email" name="email" defaultValue={dati.email} />
                </Blocco>
                <Blocco titolo="Polizza">
                  <Campo label="Compagnia" name="compagnia" defaultValue={dati.compagnia} required />
                  <Campo label="Denominazione prodotto" name="prodotto" defaultValue={dati.prodotto} required />
                  <Campo label="Linea prodotto" name="ramo" defaultValue={dati.ramo} />
                  <Campo label="Codice ramo" name="codiceRamo" defaultValue={dati.codiceRamo} />
                  <Campo label="Targa" name="targa" defaultValue={dati.targa} />
                </Blocco>
              </>
            )}

            <Blocco titolo="Date">
              <Scelta label="Frazionamento" name="frazionamento" defaultValue={dati.frazionamento} opzioni={FRAZIONAMENTI} />
              <Campo label="Decorrenza" name="decorrenza" type="date" defaultValue={dati.decorrenza} required />
              <Campo label="Prossima scadenza" name="prossimaScadenza" type="date" defaultValue={dati.prossimaScadenza} required />
              <Campo label="Scadenza" name="scadenza" type="date" defaultValue={dati.scadenza} required />
            </Blocco>

            <Blocco titolo="Pagamento">
              <label className="text-sm text-[#14222e]">
                Stato
                <select
                  name="incassata"
                  defaultValue={dati.incassata ? "incassata" : "da_incassare"}
                  onChange={(evento) => setIncassata(evento.target.value === "incassata")}
                  className="mt-1 w-full rounded-xl border border-[#14222e]/15 bg-white px-3 py-2"
                >
                  <option value="incassata">Pagata</option>
                  <option value="da_incassare">Da pagare</option>
                </select>
              </label>
              <Campo label="Data pagamento" name="dataIncasso" type="date" defaultValue={dati.dataIncasso} disabled={!incassata} />
              <Scelta
                label="Modalità pagamento"
                name="modalita"
                defaultValue={dati.modalita}
                opzioni={modalitaPagamento}
                vuota="Scegli la modalità"
                disabled={!incassata}
              />
              <Scelta
                label="Modalità prima rata"
                name="modalitaPrimaRata"
                defaultValue={dati.modalitaPrimaRata}
                opzioni={PRIMA_RATA}
                vuota="Scegli la modalità"
              />
              <Campo label="Importo prima rata" name="importoPrimaRata" defaultValue={dati.importoPrimaRata} />
              <Campo label="Importo in cassa" name="importoCassa" defaultValue={dati.importoCassa} />
              <Campo label="Note" name="note" defaultValue={dati.note} largo />
            </Blocco>

            <Blocco titolo="Importi">
              <Campo label="Premio netto" name="premioNetto" defaultValue={dati.premioNetto} />
              <Campo label="Premio netto RCA" name="premioNettoRca" defaultValue={dati.premioNettoRca} />
              <Campo label="Premio netto accessorie" name="premioNettoAccessorie" defaultValue={dati.premioNettoAccessorie} />
              <Campo label="Imposte" name="imposte" defaultValue={dati.imposte} />
              <Campo label="Contributo SSN" name="contributoSsn" defaultValue={dati.contributoSsn} />
              <Campo label="Premio lordo" name="premioLordo" defaultValue={dati.premioLordo} />
            </Blocco>

            {ridotta ? null : (
              <Blocco titolo="Collaborazione">
                <label className="text-sm text-[#14222e]">
                  Collaborazione
                  <select
                    name="canale"
                    value={canale}
                    onChange={(evento) => setCanale(evento.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#14222e]/15 bg-white px-3 py-2"
                  >
                    {COLLABORAZIONI.map((voce) => (
                      <option key={voce.value} value={voce.value}>
                        {voce.label}
                      </option>
                    ))}
                  </select>
                </label>
                <Campo label="Codice agenzia" name="codiceAgenzia" defaultValue={dati.codiceAgenzia} />
                <Campo label="Codice subagenzia" name="codiceSubagenzia" defaultValue={dati.codiceSubagenzia} />
                {canale === "mandato_diretto" ? (
                  <input type="hidden" name="fornitoreMonte" value={dati.compagnia} />
                ) : (
                  <>
                    <label className="text-sm text-[#14222e]">
                      Codice RUI dell&apos;intermediario
                      <input
                        className="mt-1 w-full rounded-xl border border-[#14222e]/15 bg-white px-3 py-2"
                        placeholder="es. A000123456"
                        onBlur={(evento) => {
                          void cercaIntermediario(evento.target.value);
                        }}
                      />
                    </label>
                    <input type="hidden" name="fornitoreMonte" value={fornitore} />
                    <p className="text-sm leading-5 text-[#5e584f] sm:col-span-2">
                      {ruiNota || fornitore || "Cerca il codice RUI per assegnare l'intermediario."}
                    </p>
                  </>
                )}
                <Campo label="Collaboratore" name="produttoreEsterno" defaultValue={dati.produttoreEsterno} />
              </Blocco>
            )}

            {errore ? (
              <p className="mt-4 rounded-2xl bg-[#fdecec] px-4 py-3 text-sm font-medium text-[#9f1d1d]" role="alert">
                {errore}
              </p>
            ) : null}
          </div>

          <div className="flex shrink-0 justify-center gap-3 border-t border-[#14222e]/8 bg-white px-6 py-4">
            <button type="button" onClick={onClose} className="rounded-full bg-white px-5 py-2 font-semibold text-[#14222e] ring-1 ring-[#14222e]/15">
              Annulla
            </button>
            <button type="submit" disabled={attesa} className="rounded-full bg-[#14222e] px-5 py-2 font-semibold text-white disabled:opacity-60">
              {attesa ? "Salvo…" : "Salva"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function Blocco({ titolo, children }: { titolo: string; children: ReactNode }) {
  return (
    <section className="mt-5 rounded-2xl border border-[#14222e]/8 px-4 py-4">
      <h3 className="font-serif text-xl text-[#14222e]">{titolo}</h3>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">{children}</div>
    </section>
  );
}

function Fisso({ etichetta, valore }: { etichetta: string; valore: string }) {
  return (
    <div>
      <dt className="text-xs text-[#6d655c]">{etichetta}</dt>
      <dd className="font-medium text-[#14222e]">{valore}</dd>
    </div>
  );
}

function Campo({
  label,
  name,
  defaultValue,
  type = "text",
  required = false,
  disabled = false,
  largo = false,
}: {
  label: string;
  name: string;
  defaultValue: string;
  type?: "text" | "date";
  required?: boolean;
  disabled?: boolean;
  largo?: boolean;
}) {
  return (
    <label className={`text-sm text-[#14222e] ${largo ? "sm:col-span-2" : ""}`}>
      {label}
      <input
        name={name}
        type={type}
        required={required}
        disabled={disabled}
        defaultValue={defaultValue}
        className="mt-1 w-full rounded-xl border border-[#14222e]/15 bg-white px-3 py-2 disabled:bg-[#f6f1e8] disabled:text-[#8a7b6c]"
      />
    </label>
  );
}

function Scelta({
  label,
  name,
  defaultValue,
  opzioni,
  vuota,
  disabled = false,
}: {
  label: string;
  name: string;
  defaultValue: string;
  opzioni: readonly { value: string; label: string }[];
  vuota?: string;
  disabled?: boolean;
}) {
  return (
    <label className="text-sm text-[#14222e]">
      {label}
      <select
        name={name}
        defaultValue={defaultValue}
        disabled={disabled}
        className="mt-1 w-full rounded-xl border border-[#14222e]/15 bg-white px-3 py-2 disabled:bg-[#f6f1e8] disabled:text-[#8a7b6c]"
      >
        {vuota ? (
          <option value="" disabled>
            {vuota}
          </option>
        ) : null}
        {opzioni.map((voce) => (
          <option key={voce.value} value={voce.value}>
            {voce.label}
          </option>
        ))}
      </select>
    </label>
  );
}
