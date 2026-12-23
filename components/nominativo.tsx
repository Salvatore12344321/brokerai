"use client";

import { useState } from "react";
import type { VoceScheda } from "@/lib/catalog";

export function Nominativo({ nome, voci }: { nome: string; voci: VoceScheda[] }) {
  const [aperto, setAperto] = useState(false);
  const [punto, setPunto] = useState({ x: 0, y: 0, sopra: false });

  function mostra(evento: { currentTarget: HTMLElement }) {
    const rect = evento.currentTarget.getBoundingClientRect();
    const sopra = rect.bottom + 230 > window.innerHeight;
    setPunto({ x: Math.min(rect.left, window.innerWidth - 304), y: sopra ? rect.top - 8 : rect.bottom + 8, sopra });
    setAperto(true);
  }

  return (
    <button
      type="button"
      className="cursor-help text-left font-medium text-[#14222e] underline decoration-dotted underline-offset-4"
      onMouseEnter={mostra}
      onFocus={mostra}
      onMouseLeave={() => setAperto(false)}
      onBlur={() => setAperto(false)}
    >
      {nome}
      {aperto ? (
        <span
          role="tooltip"
          className="fixed z-50 w-72 rounded-2xl border border-[#14222e]/10 bg-white p-4 text-left shadow-xl"
          style={{ left: punto.x, top: punto.y, transform: punto.sopra ? "translateY(-100%)" : undefined }}
        >
          <span className="block font-serif text-lg text-[#14222e]">{nome}</span>
          {voci.length ? (
            <span className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
              {voci.map((voce) => (
                <span key={voce.etichetta} className="contents">
                  <span className="text-xs text-[#6d655c]">{voce.etichetta}</span>
                  <span className="text-sm text-[#14222e]">{voce.valore}</span>
                </span>
              ))}
            </span>
          ) : (
            <span className="mt-2 block text-sm text-[#5e584f]">In anagrafica non ci sono altri dati.</span>
          )}
        </span>
      ) : null}
    </button>
  );
}
