"use client";

import type { ClientRow } from "@/lib/catalog";
import type { ArchiveFile } from "@/lib/archive";
import { Fascicolo } from "@/components/archive-files";
import { Nominativo } from "@/components/nominativo";

export function ClientList({ rows, files }: { rows: ClientRow[]; files: Record<string, ArchiveFile[]> }) {
  if (rows.length === 0) {
    return (
      <p className="rounded-[28px] border border-[#14222e]/10 bg-white px-6 py-10 text-sm text-[#5e584f]">
        Nessun cliente in rubrica.
      </p>
    );
  }

  return (
    <div className="overflow-x-auto rounded-[28px] border border-[#14222e]/10 bg-white">
      <table className="w-full min-w-[1100px] border-collapse text-left text-sm">
        <caption className="sr-only">Rubrica clienti dell&apos;agenzia</caption>
        <thead className="bg-[#f7f3eb] text-xs tracking-wide text-[#5e584f] uppercase">
          <tr>
            <th className="px-4 py-3 font-semibold">Cognome e nome / Denominazione</th>
            <th className="px-4 py-3 font-semibold">Codice Fiscale / P.IVA</th>
            <th className="px-4 py-3 font-semibold">Telefono</th>
            <th className="px-4 py-3 font-semibold">Email</th>
            <th className="px-4 py-3 font-semibold">Anagrafica</th>
            <th className="px-4 py-3 font-semibold">Documento</th>
            <th className="px-4 py-3 font-semibold">Veicoli</th>
            <th className="px-4 py-3 font-semibold">Polizze Attive</th>
            <th className="px-4 py-3 font-semibold">Fascicolo</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="border-t border-[#14222e]/8">
              <td className="px-4 py-3"><Nominativo nome={row.nominativo} voci={row.anagrafica} /></td>
              <td className="px-4 py-3">{row.codice}</td>
              <td className="px-4 py-3">{row.telefono}</td>
              <td className="px-4 py-3">{row.email}</td>
              <td className={`px-4 py-3 ${row.incompleta ? "font-medium text-[#8a3d16]" : "text-[#1f6b4a]"}`}>
                {row.statoAnagrafica}
              </td>
              <td
                className={`px-4 py-3 ${
                  row.scadenzaUrgenza === "scaduto"
                    ? "font-medium text-[#9f1d1d]"
                    : row.scadenzaUrgenza === "in_scadenza"
                      ? "font-medium text-[#8a3d16]"
                      : ""
                }`}
              >
                {row.scadenzaTesto}
              </td>
              <td className="px-4 py-3">{row.targhe}</td>
              <td className="px-4 py-3">{row.polizzeAttive}</td>
              <td className="px-4 py-3">
                <Fascicolo files={files[row.id] ?? []} empty="Nessun documento" />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
