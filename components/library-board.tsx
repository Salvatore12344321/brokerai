"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { saveInformativeSet } from "@/app/actions/set-informativi";
import type { InformativeSet } from "@/lib/set-informativi";

export function LibraryBoard({
  rows,
  compagniaFiltro,
}: {
  rows: InformativeSet[];
  compagniaFiltro?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function onCreate(formData: FormData) {
    setPending(true);
    setError(null);
    setMessage(null);
    const result = await saveInformativeSet(formData);
    setPending(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setMessage(result.message);
    setOpen(false);
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <button
          type="button"
          className="rounded-full bg-[#c45c26] px-5 py-2.5 text-sm font-semibold text-white"
          onClick={() => setOpen((value) => !value)}
        >
          {open ? "Chiudi" : "Nuovo Set Informativo"}
        </button>
      </div>
      {open ? (
        <form
          className="grid gap-3 rounded-[28px] border border-[#14222e]/10 bg-white p-5"
          action={(formData) => void onCreate(formData)}
        >
          <label className="flex flex-col gap-1 text-sm text-[#14222e]">
            <span className="font-medium">Set informativo</span>
            <input className="text-sm" type="file" name="file" accept="application/pdf,.pdf" required />
          </label>
          <label className="flex flex-col gap-1 text-sm text-[#14222e]">
            <span className="font-medium">Condizioni di assicurazione, se è un file a parte</span>
            <input className="text-sm" type="file" name="contratto" accept="application/pdf,.pdf" />
          </label>
          <label className="flex flex-col gap-1 text-sm text-[#14222e]">
            <span className="font-medium">Note</span>
            <textarea className="min-h-20 rounded-xl border border-[#14222e]/15 px-3 py-2" name="note" />
          </label>
          <p className="text-sm text-[#5e584f]">
            Compagnia, prodotto e validità si leggono dal DIP aggiuntivo.
          </p>
          <div>
            <button
              type="submit"
              disabled={pending}
              className="rounded-full bg-[#14222e] px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
            >
              {pending ? "Archiviazione…" : "Archivia fascicolo"}
            </button>
          </div>
        </form>
      ) : null}
      {error ? (
        <p className="rounded-2xl bg-[#fdecec] px-4 py-3 text-sm font-medium text-[#9f1d1d]" role="alert">
          {error}
        </p>
      ) : null}
      {message ? (
        <p className="rounded-2xl bg-[#e7f2ea] px-4 py-3 text-sm font-medium text-[#1f6b4a]" role="status">
          {message}
        </p>
      ) : null}
      {compagniaFiltro ? (
        <p className="text-sm text-[#5e584f]">
          Filtro compagnia: <span className="font-semibold text-[#14222e]">{compagniaFiltro}</span>
          {" · "}
          <Link className="font-medium text-[#c45c26] underline-offset-2 hover:underline" href="/libreria">
            Mostra tutte
          </Link>
        </p>
      ) : null}
      {rows.length === 0 ? (
        <p className="rounded-[28px] border border-[#14222e]/10 bg-white px-6 py-10 text-sm text-[#5e584f]">
          {compagniaFiltro
            ? "Nessun fascicolo di questa compagnia in libreria."
            : "Nessun fascicolo master in libreria."}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-[28px] border border-[#14222e]/10 bg-white">
          <table className="w-full min-w-[640px] border-collapse text-left text-sm">
            <caption className="sr-only">Fascicoli informativi dell&apos;agenzia</caption>
            <thead className="bg-[#f7f3eb] text-xs tracking-wide text-[#5e584f] uppercase">
              <tr>
                <th className="px-4 py-3 font-semibold">Compagnia</th>
                <th className="px-4 py-3 font-semibold">Prodotto</th>
                <th className="px-4 py-3 font-semibold">Validità</th>
                <th className="px-4 py-3 font-semibold">PDF</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-t border-[#14222e]/8">
                  <td className="px-4 py-3 font-medium text-[#14222e]">{row.compagnia}</td>
                  <td className="px-4 py-3">{row.prodotto}</td>
                  <td className="px-4 py-3">{row.periodo}</td>
                  <td className="px-4 py-3">
                    <a
                      className="font-medium text-[#c45c26] underline-offset-2 hover:underline"
                      href={`/api/fascicolo/${row.id}`}
                      target="_blank"
                      rel="noopener"
                    >
                      Set informativo
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function MasterLink({ id, titolo }: { id: string; titolo: string }) {
  return (
    <span className="mt-1 block max-w-xs text-xs leading-5 text-[#5e584f]">
      Fascicolo Master collegato: {titolo}{" "}
      <a className="font-medium text-[#c45c26] underline-offset-2 hover:underline" href={`/api/fascicolo/${id}`} target="_blank" rel="noopener">
        Visualizza
      </a>
    </span>
  );
}
