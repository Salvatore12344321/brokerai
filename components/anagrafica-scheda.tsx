"use client";

import { useRef, useState, type DragEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  archiviaDocumentoRete,
  confermaImportMultiMandato,
  urlDocumentoRete,
  type CompagniaAnteprima,
} from "@/app/actions/anagrafiche-documenti";
import { apriAlberoDaSchedaCompagnia, rielaboraMandatoDocumento } from "@/app/actions/nodi-provvigionali";
import { ProvvigioniTabellaMandato } from "@/components/provvigioni-tabella";
import type {
  AmbitoProvvigioni,
  DocumentoRete,
  ProvvigioneRiga,
  SchedaSoggetto,
} from "@/lib/anagrafiche-soggetto-shared";
import { vetrinaPubblica } from "@/lib/vetrina";

const tipiDocumento = [
  { value: "mandato", label: "Mandato" },
  { value: "schema_provvigioni", label: "Schema provvigioni" },
  { value: "altro", label: "Altro documento" },
] as const;

type ModalitaImport = "singola_compagnia" | "multi_compagnia";

const etichettaDoc: Record<DocumentoRete["tipo"], string> = {
  mandato: "Mandato",
  schema_provvigioni: "Schema provvigioni",
  altro: "Altro",
};

export function AnagraficaScheda({ scheda }: { scheda: SchedaSoggetto }) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [tipo, setTipo] = useState<(typeof tipiDocumento)[number]["value"]>(
    scheda.tipo === "collaboratore" ? "schema_provvigioni" : "mandato",
  );
  const [modalitaImport, setModalitaImport] = useState<ModalitaImport>(
    scheda.tipo === "collaborazione" ? "multi_compagnia" : "singola_compagnia",
  );
  const [attesa, setAttesa] = useState(false);
  const [errore, setErrore] = useState("");
  const [esito, setEsito] = useState("");
  const [sopra, setSopra] = useState(false);
  const [mismatch, setMismatch] = useState<File | null>(null);
  const [apriAlberoBusy, setApriAlberoBusy] = useState(false);
  const [rielaboraBusy, setRielaboraBusy] = useState<string | null>(null);
  const [previewMulti, setPreviewMulti] = useState<{
    documentoId: string;
    compagnie: CompagniaAnteprima[];
    estrazioneJson: string;
    ambito: AmbitoProvvigioni;
    soggettoNome: string;
    soggettoId: string;
  } | null>(null);
  const [canaliScelti, setCanaliScelti] = useState<Record<string, string>>({});

  async function vaiAlleProvvigioni() {
    setApriAlberoBusy(true);
    setErrore("");
    try {
      const result = await apriAlberoDaSchedaCompagnia({
        denominazione: scheda.identita.denominazione || scheda.titolo,
        mandanteId: scheda.tipo === "mandante" ? scheda.id : null,
      });
      if (!result.ok) {
        setErrore(result.error);
        return;
      }
      router.push(`/provvigioni/${encodeURIComponent(result.id)}`);
    } catch {
      setErrore("Non riesco ad aprire l'albero provvigioni.");
    } finally {
      setApriAlberoBusy(false);
    }
  }

  async function invia(file: File, confermaMismatch = false) {
    setAttesa(true);
    setErrore("");
    setEsito("");
    // Chiudi subito la mascherina (anche su «Sì»), così non resta bloccata se l'archivio fallisce.
    setMismatch(null);
    try {
      const form = new FormData();
      form.set("soggettoTipo", scheda.tipo);
      form.set("soggettoId", scheda.id);
      form.set("soggettoChiave", scheda.chiaveDocumenti || scheda.id);
      form.set("soggettoNome", scheda.identita.denominazione || scheda.titolo);
      form.set("soggettoTitolare", scheda.identita.titolare);
      form.set("soggettoNomePersona", scheda.identita.nome);
      form.set("soggettoCognome", scheda.identita.cognome);
      form.set("soggettoRui", scheda.identita.rui || scheda.rui);
      form.set("soggettoCf", scheda.identita.codiceFiscale);
      form.set("soggettoPiva", scheda.identita.partitaIva);
      form.set("soggettoNascita", scheda.identita.dataNascita);
      form.set("tipo", tipo);
      form.set("modalitaImport", modalitaImport);
      form.set("file", file);
      if (confermaMismatch) form.set("confermaMismatch", "1");
      const result = await archiviaDocumentoRete(form);
      if (!result.ok) {
        if ("mismatch" in result && result.mismatch && !confermaMismatch) {
          setMismatch(file);
          return;
        }
        setErrore(result.error);
        return;
      }
      if ("previewMulti" in result && result.previewMulti) {
        const defaults: Record<string, string> = {};
        for (const c of result.compagnie) {
          defaults[c.nome] = c.canaleDefault || "diretto";
        }
        setCanaliScelti(defaults);
        setPreviewMulti({
          documentoId: result.documentoId,
          compagnie: result.compagnie,
          estrazioneJson: result.estrazioneJson,
          ambito: result.ambito,
          soggettoNome: result.soggettoNome,
          soggettoId: result.soggettoId,
        });
        setEsito(result.message);
        router.refresh();
        return;
      }
      setEsito(result.message);
      router.refresh();
    } catch {
      setErrore("Archiviazione non riuscita. Riprova.");
    } finally {
      setAttesa(false);
    }
  }

  async function confermaMulti() {
    if (!previewMulti) return;
    setAttesa(true);
    setErrore("");
    try {
      const result = await confermaImportMultiMandato({
        documentoId: previewMulti.documentoId,
        estrazioneJson: previewMulti.estrazioneJson,
        ambito: previewMulti.ambito,
        soggettoNome: previewMulti.soggettoNome,
        soggettoId: previewMulti.soggettoId,
        canaliPerCompagnia: canaliScelti,
      });
      if (!result.ok) {
        setErrore(result.error);
        return;
      }
      setPreviewMulti(null);
      setCanaliScelti({});
      setEsito(result.message);
      router.refresh();
    } catch {
      setErrore("Import multi-compagnia non riuscito.");
    } finally {
      setAttesa(false);
    }
  }

  function onDrop(evento: DragEvent<HTMLDivElement>) {
    evento.preventDefault();
    setSopra(false);
    const file = evento.dataTransfer.files?.[0];
    if (file) void invia(file);
  }

  async function apriPdf(id: string) {
    const result = await urlDocumentoRete(id);
    if (!result.ok) {
      setErrore(result.error);
      return;
    }
    window.open(result.url, "_blank", "noopener,noreferrer");
  }

  async function rielaboraDoc(id: string) {
    setRielaboraBusy(id);
    setErrore("");
    setEsito("");
    try {
      const result = await rielaboraMandatoDocumento(id);
      if (!result.ok) {
        setErrore(result.error);
        return;
      }
      setEsito(result.message);
      router.refresh();
    } catch {
      setErrore("Rielaborazione non riuscita. Riprova tra un minuto.");
    } finally {
      setRielaboraBusy(null);
    }
  }

  return (
    <div className="flex flex-col gap-8">
      {mismatch ? (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-[rgba(243,239,230,0.94)] p-4"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="mismatch-titolo"
          aria-describedby="mismatch-nota"
        >
          <div className="w-full max-w-[440px] rounded-[28px] bg-white px-7 py-9 text-center shadow-[0_24px_60px_rgba(20,34,46,0.08)]">
            <svg
              className="mx-auto h-14 w-14 text-[#c45c26]"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M12 3.2 22 20.5H2L12 3.2Z"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinejoin="round"
              />
              <path d="M12 9.2v5.2" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              <circle cx="12" cy="17.2" r="1.05" fill="currentColor" />
            </svg>
            <h2 id="mismatch-titolo" className="mt-5 font-serif text-3xl leading-tight text-[#14222e]">
              Attenzione
            </h2>
            <p id="mismatch-nota" className="mt-3 text-[15px] leading-6 text-[#5e584f]">
              Il documento non è riferito a questo intermediario.
              <br />
              Vuoi proseguire lo stesso?
            </p>
            <div className="mt-7 flex flex-wrap justify-center gap-3">
              <button
                type="button"
                disabled={attesa}
                onClick={() => setMismatch(null)}
                className="rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-[#14222e] shadow-[inset_0_0_0_1px_rgba(20,34,46,0.15)] disabled:opacity-60"
              >
                No
              </button>
              <button
                type="button"
                disabled={attesa}
                onClick={() => {
                  const file = mismatch;
                  setMismatch(null);
                  void invia(file, true);
                }}
                className="rounded-full bg-[#14222e] px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
              >
                Sì, prosegui
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {attesa ? (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-[rgba(243,239,230,0.94)] p-4"
          role="status"
          aria-live="polite"
        >
          <div className="w-full max-w-[400px] rounded-[28px] bg-white px-7 py-9 text-center shadow-[0_24px_60px_rgba(20,34,46,0.08)]">
            <div
              className="mx-auto h-14 w-14 animate-spin rounded-full border-[3px] border-[#f3e6dc] border-t-[#c45c26]"
              aria-hidden="true"
            />
            <p className="mt-5 font-serif text-3xl leading-tight text-[#14222e]">Archivio in corso</p>
            <p className="mt-3 text-[15px] text-[#5e584f]">Un attimo…</p>
          </div>
        </div>
      ) : null}

      <div>
        <Link href="/anagrafiche" className="text-sm font-medium text-[#c45c26] underline-offset-2 hover:underline">
          ← Anagrafiche
        </Link>
        <p className="mt-4 text-xs font-semibold tracking-[0.16em] text-[#c45c26] uppercase">{scheda.sottotitolo}</p>
        <h1 className={`mt-2 font-serif text-4xl ${scheda.tipo === "collaborazione" ? "text-[#9a4e22]" : "text-[#14222e]"}`}>
          {scheda.titolo}
        </h1>
        {scheda.rui ? (
          <p className={`mt-1 ${scheda.tipo === "collaborazione" ? "tracking-wide text-[#9a4e22]/80" : "text-sm text-[#5e584f]"}`}>
            RUI {scheda.rui}
          </p>
        ) : null}
        {scheda.notice ? (
          <p
            className={`mt-4 rounded-2xl px-4 py-3 text-sm ${
              /inoperativ/i.test(scheda.notice) ? "bg-[#fdecec] font-semibold text-[#9f1d1d]" : "bg-[#f8ece4] text-[#8a3d16]"
            }`}
            role="status"
          >
            {scheda.notice}
          </p>
        ) : null}
      </div>

      {scheda.campi.length > 0 ? (
        <section className="flex flex-col gap-3">
          <h2 className="font-serif text-2xl text-[#14222e]">Anagrafica</h2>
          <p className="text-sm text-[#5e584f]">
            {vetrinaPubblica
              ? "Questi dati arrivano dal registro RUI, senza ricopiarli a mano."
              : "Dati locali da RUI in registrazione o dall'accordo. Il confronto con i PDF usa questi campi, senza ricontattare il registro."}
          </p>
          <dl className="grid gap-3 rounded-[28px] border border-[#14222e]/10 bg-white px-5 py-5 sm:grid-cols-2">
            {scheda.campi.map((campo) => (
              <div key={`${campo.etichetta}-${campo.valore}`}>
                <dt className="text-xs font-semibold tracking-wide text-[#8a8175]">{campo.etichetta}</dt>
                <dd className="mt-1 text-base text-[#14222e]">{campo.valore}</dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}

      {vetrinaPubblica ? null : (
      <section className="flex flex-col gap-4">
        <div>
          <h2 className="font-serif text-2xl text-[#14222e]">Documenti</h2>
          <p className="mt-1 text-sm text-[#5e584f]">
            Trascina qui mandato, schema provvigioni o un altro PDF. Puoi farlo anche dalla schermata principale quando
            arriverà l&apos;abbinamento automatico.
          </p>
        </div>

        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Tipo documento">
          {tipiDocumento.map((voce) => (
            <button
              key={voce.value}
              type="button"
              role="radio"
              aria-checked={tipo === voce.value}
              onClick={() => setTipo(voce.value)}
              className={`rounded-full px-3 py-1.5 text-sm font-semibold ${
                tipo === voce.value ? "bg-[#14222e] text-white" : "bg-white text-[#14222e] ring-1 ring-[#14222e]/15"
              }`}
            >
              {voce.label}
            </button>
          ))}
        </div>

        {scheda.tipo === "mandante" ? (
          <div className="flex flex-col gap-2">
            <p className="text-xs font-semibold tracking-wide text-[#8a8175] uppercase">Modalità import mandato</p>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Modalità import">
              <button
                type="button"
                role="radio"
                aria-checked={modalitaImport === "singola_compagnia"}
                onClick={() => setModalitaImport("singola_compagnia")}
                className={`rounded-full px-3 py-1.5 text-sm font-semibold ${
                  modalitaImport === "singola_compagnia"
                    ? "bg-[#c45c26] text-white"
                    : "bg-white text-[#14222e] ring-1 ring-[#14222e]/15"
                }`}
              >
                Singola compagnia
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={modalitaImport === "multi_compagnia"}
                onClick={() => setModalitaImport("multi_compagnia")}
                className={`rounded-full px-3 py-1.5 text-sm font-semibold ${
                  modalitaImport === "multi_compagnia"
                    ? "bg-[#c45c26] text-white"
                    : "bg-white text-[#14222e] ring-1 ring-[#14222e]/15"
                }`}
              >
                Multi-compagnia
              </button>
            </div>
            <p className="text-xs text-[#5e584f]">
              {modalitaImport === "singola_compagnia"
                ? `Gemini estrae le provvigioni di «${scheda.identita.denominazione || scheda.titolo}» (mandato diretto).`
                : "Gemini rileva più compagnie nello stesso PDF; conferma per importare i mandati diretti."}
            </p>
          </div>
        ) : null}
        {scheda.tipo === "collaborazione" || scheda.tipo === "collaboratore" ? (
          <p className="text-xs text-[#5e584f]">
            {scheda.tipo === "collaborazione"
              ? "Gemini legge le tabelle dell'accordo: le compagnie rilevate restano nell'accordo partner (nessuna nuova Compagnia mandante)."
              : "Gemini legge le aliquote assegnate al subagente. In anteprima associ ogni compagnia al canale Diretto o via Partner."}
          </p>
        ) : null}

        <p className="text-xs text-[#5e584f]">
          Per l&apos;accordo di subagenzia scegli <span className="font-semibold text-[#14222e]">Schema provvigioni</span> o{" "}
          <span className="font-semibold text-[#14222e]">Mandato</span>: oltre al PDF vengono lette le aliquote dell&apos;Allegato A.
        </p>

        {previewMulti ? (
          <div className="rounded-[28px] border border-[#14222e]/10 bg-white px-5 py-5">
            <h3 className="font-serif text-xl text-[#14222e]">Anteprima compagnie</h3>
            <p className="mt-1 text-sm text-[#5e584f]">
              {previewMulti.ambito === "mandato_diretto"
                ? "Conferma per aggiornare i mandati diretti delle compagnie rilevate."
                : previewMulti.ambito === "collaborazione"
                  ? "Conferma per salvare le aliquote sull'accordo (nessuna nuova Compagnia mandante)."
                  : "Associa ogni compagnia al canale disponibile, poi conferma (nessuna nuova Compagnia)."}
            </p>
            <ul className="mt-4 divide-y divide-[#14222e]/8">
              {previewMulti.compagnie.map((c) => (
                <li key={c.nome} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                  <div>
                    <span className="font-medium text-[#14222e]">{c.nome}</span>
                    <span className="ml-2 text-[#5e584f]">
                      {c.nodiFoglia} voci
                      {previewMulti.ambito === "mandato_diretto"
                        ? c.matchSchedaNome
                          ? ` · scheda: ${c.matchSchedaNome}`
                          : " · nuova compagnia"
                        : c.matchSchedaNome
                          ? ` · già in rete: ${c.matchSchedaNome}`
                          : " · solo tabella accordo"}
                    </span>
                  </div>
                  {previewMulti.ambito === "subagente" ? (
                    <label className="flex items-center gap-2 text-[#5e584f]">
                      <span className="text-xs font-semibold tracking-wide uppercase">Canale</span>
                      <select
                        className="rounded-lg border border-[#14222e]/15 bg-white px-2 py-1.5 text-sm text-[#14222e]"
                        value={canaliScelti[c.nome] || c.canaleDefault || "diretto"}
                        onChange={(e) =>
                          setCanaliScelti((prev) => ({ ...prev, [c.nome]: e.target.value }))
                        }
                      >
                        {(c.canali?.length ? c.canali : ["diretto"]).map((canale) => (
                          <option key={canale} value={canale}>
                            {!canale || canale.toLowerCase() === "diretto" ? "Diretto" : `via ${canale}`}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : null}
                </li>
              ))}
            </ul>
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={attesa}
                onClick={() => void confermaMulti()}
                className="rounded-full bg-[#14222e] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
              >
                {attesa
                  ? "Salvataggio…"
                  : previewMulti.ambito === "mandato_diretto"
                    ? "Importa mandati"
                    : "Conferma e salva"}
              </button>
              <button
                type="button"
                disabled={attesa}
                onClick={() => {
                  setPreviewMulti(null);
                  setCanaliScelti({});
                }}
                className="rounded-full bg-white px-4 py-2 text-sm font-semibold text-[#14222e] ring-1 ring-[#14222e]/15"
              >
                Annulla
              </button>
            </div>
          </div>
        ) : null}

        <div
          onDragEnter={(evento) => {
            evento.preventDefault();
            setSopra(true);
          }}
          onDragOver={(evento) => {
            evento.preventDefault();
            setSopra(true);
          }}
          onDragLeave={() => setSopra(false)}
          onDrop={onDrop}
          className={`rounded-[28px] border border-dashed px-6 py-10 text-center transition-colors ${
            sopra ? "border-[#c45c26] bg-[#f8ece4]" : "border-[#14222e]/20 bg-white"
          }`}
        >
          <p className="font-medium text-[#14222e]">
            {attesa
              ? modalitaImport === "multi_compagnia"
                ? "Lettura Gemini (multi-compagnia)… può richiedere 30–60s"
                : "Lettura Gemini del mandato… può richiedere 30–60s"
              : `Trascina il PDF (${etichettaDoc[tipo].toLowerCase()})`}
          </p>
          <p className="mt-2 text-sm text-[#5e584f]">oppure</p>
          <button
            type="button"
            disabled={attesa}
            onClick={() => inputRef.current?.click()}
            className="mt-3 rounded-full bg-[#c45c26] px-5 py-2 text-sm font-semibold text-white disabled:opacity-60"
          >
            Scegli file
          </button>
          <input
            ref={inputRef}
            type="file"
            accept="application/pdf,.pdf"
            className="sr-only"
            onChange={(evento) => {
              const file = evento.target.files?.[0];
              evento.target.value = "";
              if (file) void invia(file);
            }}
          />
        </div>

        {errore ? (
          <p className="rounded-2xl bg-[#fdecec] px-4 py-3 text-sm font-medium text-[#9f1d1d]" role="alert">
            {errore}
          </p>
        ) : null}
        {esito ? (
          <p className="rounded-2xl bg-[#e7f2ea] px-4 py-3 text-sm font-medium text-[#1f6b4a]" role="status">
            {esito}
          </p>
        ) : null}

        <ElencoDocumenti
          documenti={scheda.documenti}
          onOpen={(id) => void apriPdf(id)}
          onRielabora={(id) => void rielaboraDoc(id)}
          rielaboraBusy={rielaboraBusy}
        />
      </section>
      )}

      {vetrinaPubblica ? null : (
      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="font-serif text-2xl text-[#14222e]">Provvigioni</h2>
            <p className="mt-1 text-sm text-[#5e584f]">
              {scheda.tipo === "collaboratore"
                ? "Aliquote assegnate al subagente (canale Diretto o via Partner), ordine PDF."
                : scheda.tipo === "collaborazione"
                  ? "Aliquote dell'accordo con l'intermediario partner, raggruppate per compagnia."
                  : "Tabella del mandato diretto fedele al PDF (sezione, ordine, N/R)."}
            </p>
          </div>
          {scheda.tipo === "mandante" ? (
            <button
              type="button"
              disabled={apriAlberoBusy}
              onClick={() => void vaiAlleProvvigioni()}
              className="rounded-full bg-[#14222e] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
            >
              {apriAlberoBusy ? "Apertura…" : "Apri tabella"}
            </button>
          ) : null}
        </div>
        {scheda.tipo === "collaborazione" ? (
          <ProvvigioniPerCompagnia righe={scheda.provvigioni} />
        ) : (
          <ProvvigioniTabellaMandato
            righe={scheda.provvigioni}
            mostraCompagnia={scheda.tipo === "collaboratore"}
            mostraCanale={scheda.tipo === "collaboratore"}
            titolo={
              scheda.tipo === "collaboratore"
                ? "Tabella Provvigioni Subagente"
                : "Tabella Provvigioni del Mandato"
            }
          />
        )}
      </section>
      )}
    </div>
  );
}

function ElencoDocumenti({
  documenti,
  onOpen,
  onRielabora,
  rielaboraBusy,
}: {
  documenti: DocumentoRete[];
  onOpen: (id: string) => void;
  onRielabora: (id: string) => void;
  rielaboraBusy: string | null;
}) {
  if (documenti.length === 0) {
    return (
      <p className="rounded-[24px] border border-[#14222e]/10 bg-white px-5 py-6 text-sm text-[#5e584f]">
        Nessun documento in questa scheda.
      </p>
    );
  }
  return (
    <ul className="overflow-hidden rounded-[28px] border border-[#14222e]/10 bg-white">
      {documenti.map((doc) => {
        const schema = doc.tipo === "mandato" || doc.tipo === "schema_provvigioni";
        return (
          <li
            key={doc.id}
            className="flex flex-wrap items-center justify-between gap-3 border-t border-[#14222e]/8 px-5 py-4 first:border-t-0"
          >
            <div>
              <p className="text-xs font-semibold tracking-wide text-[#8a6a4a] uppercase">{etichettaDoc[doc.tipo]}</p>
              <p className="mt-1 font-medium text-[#14222e]">{doc.nomeFile}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {schema ? (
                <button
                  type="button"
                  disabled={rielaboraBusy === doc.id}
                  onClick={() => onRielabora(doc.id)}
                  className="rounded-full bg-[#14222e] px-4 py-1.5 text-sm font-semibold text-white disabled:opacity-60"
                >
                  {rielaboraBusy === doc.id ? "Lettura Gemini…" : "Rielabora %"}
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => onOpen(doc.id)}
                className="rounded-full bg-white px-4 py-1.5 text-sm font-semibold text-[#14222e] ring-1 ring-[#14222e]/15"
              >
                Apri PDF
              </button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** Accordo collaborazione: filtro/raggruppamento per compagnia dell'accordo. */
function ProvvigioniPerCompagnia({ righe }: { righe: ProvvigioneRiga[] }) {
  const compagnie = [...new Set(righe.map((r) => r.compagnia).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, "it"),
  );
  const [filtro, setFiltro] = useState<string>("tutte");

  if (righe.length === 0) {
    return (
      <ProvvigioniTabellaMandato
        righe={[]}
        mostraCompagnia
        titolo="Tabella Accordo di Collaborazione"
      />
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <label className="flex flex-wrap items-center gap-2 text-sm text-[#5e584f]">
        <span className="text-xs font-semibold tracking-wide uppercase">Compagnia accordo</span>
        <select
          className="rounded-lg border border-[#14222e]/15 bg-white px-3 py-1.5 text-sm text-[#14222e]"
          value={filtro}
          onChange={(e) => setFiltro(e.target.value)}
        >
          <option value="tutte">Tutte ({compagnie.length})</option>
          {compagnie.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </label>
      <ProvvigioniTabellaMandato
        righe={righe}
        mostraCompagnia={filtro === "tutte"}
        filtroCompagnia={filtro === "tutte" ? null : filtro}
        titolo={
          filtro === "tutte"
            ? "Tabella Accordo di Collaborazione"
            : `Accordo · ${filtro}`
        }
      />
    </div>
  );
}
