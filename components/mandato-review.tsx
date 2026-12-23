"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { importaTabellaProvvigioni } from "@/app/actions/importa-tabella-provvigioni";
import { elencoMandantiImportAction } from "@/app/actions/nodi-provvigionali";
import type { MandatoDraft } from "@/lib/document-intake";

type MandanteOpt = { id: string; denominazione: string; chiaveDocumenti: string };

export function MandatoReview({
  file,
  previewUrl,
  draft,
  onCancel,
  onSaved,
}: {
  file: File;
  previewUrl: string;
  draft: MandatoDraft;
  onCancel: () => void;
  onSaved: (message: string) => void;
}) {
  const [mandanti, setMandanti] = useState<MandanteOpt[]>([]);
  const [mandanteId, setMandanteId] = useState("");
  const [busy, setBusy] = useState(false);
  const [errore, setErrore] = useState("");
  const [esito, setEsito] = useState("");

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const list = await elencoMandantiImportAction();
      if (cancelled || !list.ok) return;
      setMandanti(list.mandanti);
      const focus = draft.compagnia.trim().toLocaleLowerCase("it-IT");
      const daFile = /rsa/i.test(file.name) ? "rsa" : "";
      const chiave = focus || daFile;
      const hit =
        (chiave && list.mandanti.find((m) => m.denominazione.toLocaleLowerCase("it-IT") === chiave)) ||
        (chiave &&
          list.mandanti.find((m) => {
            const d = m.denominazione.toLocaleLowerCase("it-IT");
            return d.includes(chiave) || (chiave.length >= 3 && chiave.includes(d.slice(0, Math.min(8, d.length))));
          }));
      if (hit) setMandanteId(hit.id);
    })();
    return () => {
      cancelled = true;
    };
  }, [draft.compagnia, file.name]);

  const selezionato = mandanti.find((m) => m.id === mandanteId) ?? null;

  async function importa() {
    if (!selezionato) {
      setErrore("Scegli la compagnia del PDF (es. RSA).");
      return;
    }
    setBusy(true);
    setErrore("");
    setEsito("");
    try {
      const form = new FormData();
      form.set("file", file);
      form.set("mandanteId", selezionato.id);
      form.set("compagniaNome", selezionato.denominazione);
      const result = await importaTabellaProvvigioni(form);
      if (!result.ok) {
        setErrore(result.error);
        return;
      }
      setEsito(result.message);
      onSaved(result.message);
    } catch {
      setErrore("Import non riuscito. Riprova tra un minuto.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="grid gap-4 lg:grid-cols-2" aria-labelledby="mandato-titolo">
      <div className="overflow-hidden rounded-3xl border border-[#14222e]/10 bg-[#14222e]">
        <div className="px-4 py-3 text-[#f6f1e8]">
          <h2 id="mandato-titolo" className="font-serif text-2xl">
            Documento
          </h2>
          <p className="text-xs text-[#d7cec2]">{file.name}</p>
        </div>
        {file.type.startsWith("image/") ? (
          <img src={previewUrl} alt={`Anteprima di ${file.name}`} className="max-h-[72vh] w-full bg-white object-contain" />
        ) : (
          <object data={previewUrl} type="application/pdf" className="h-[72vh] w-full bg-white">
            <iframe title={`Anteprima di ${file.name}`} src={previewUrl} className="h-[72vh] w-full bg-white" />
          </object>
        )}
      </div>

      <div className="flex max-h-[78vh] flex-col gap-4 overflow-y-auto rounded-3xl border border-[#14222e]/10 bg-white p-5">
        <div>
          <p className="text-xs font-semibold tracking-[0.14em] text-[#c45c26] uppercase">Tabella provvigioni</p>
          <h2 className="mt-1 font-serif text-2xl text-[#14222e]">Importa le %</h2>
          <p className="mt-2 text-sm leading-6 text-[#5e584f]">
            1) Scegli la compagnia del documento · 2) Gemini legge le aliquote · 3) Le scrive sull&apos;albero Provvigioni.
          </p>
        </div>

        <label className="text-sm font-medium text-[#14222e]">
          Compagnia
          <select
            value={mandanteId}
            onChange={(e) => setMandanteId(e.target.value)}
            className="mt-1 w-full rounded-xl border border-[#14222e]/15 px-3 py-2 font-normal"
          >
            <option value="">— Scegli —</option>
            {mandanti.map((m) => (
              <option key={m.id} value={m.id}>
                {m.denominazione}
              </option>
            ))}
          </select>
        </label>

        {errore ? (
          <p className="rounded-2xl bg-[#fdecec] px-4 py-3 text-sm text-[#9f1d1d]" role="alert">
            {errore}
          </p>
        ) : null}
        {esito ? (
          <p className="rounded-2xl bg-[#e7f2ea] px-4 py-3 text-sm text-[#1f6b4a]" role="status">
            {esito}
          </p>
        ) : null}

        <div className="mt-auto flex flex-wrap gap-2 pt-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void importa()}
            className="rounded-full bg-[#14222e] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
          >
            {busy ? "Lettura Gemini… 30–60s" : "Importa le %"}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="rounded-full bg-white px-4 py-2 text-sm font-semibold text-[#14222e] ring-1 ring-[#14222e]/15"
          >
            Annulla
          </button>
          <Link href="/anagrafiche" className="rounded-full px-4 py-2 text-sm font-semibold text-[#c45c26]">
            Anagrafiche
          </Link>
        </div>
      </div>
    </section>
  );
}
