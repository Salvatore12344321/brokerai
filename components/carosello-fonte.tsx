"use client";

import { useEffect, useState } from "react";
import type { VocePortale } from "@/lib/portale-fonti";

export function CaroselloFonte({ voci }: { voci: VocePortale[] }) {
  const [indice, setIndice] = useState(0);
  const [visibile, setVisibile] = useState(true);

  useEffect(() => {
    if (voci.length <= 3) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    let dissolvenza = 0;
    const giro = window.setInterval(() => {
      setVisibile(false);
      dissolvenza = window.setTimeout(() => {
        setIndice((corrente) => (corrente + 1) % voci.length);
        setVisibile(true);
      }, 280);
    }, 3000);

    return () => {
      window.clearInterval(giro);
      window.clearTimeout(dissolvenza);
    };
  }, [voci.length]);

  const visibili = Array.from({ length: 3 }, (_, posizione) => {
    if (voci.length === 0) return null;
    if (voci.length <= 3) return voci[posizione] ?? null;
    return voci[(indice + posizione) % voci.length] ?? null;
  });

  return (
    <ul
      className={`mt-4 grid h-[216px] grid-rows-3 gap-2 transition-opacity duration-300 ${visibile ? "opacity-100" : "opacity-40"}`}
      aria-live="polite"
    >
      {visibili.map((voce, posizione) => (
        <li key={`${voce?.url ?? "vuoto"}-${indice}-${posizione}`} className="flex min-h-0 gap-2 overflow-hidden text-sm leading-5 text-[#0a192f]">
          {voce ? (
            <>
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#0a192f]" aria-hidden="true" />
              <a href={voce.url} target="_blank" rel="noreferrer" className="min-w-0 flex-1 self-start underline-offset-2 hover:underline">
                <span className="line-clamp-3">{voce.titolo}</span>
              </a>
            </>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
