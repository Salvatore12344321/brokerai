"use client";

import dynamic from "next/dynamic";
import type { NodoProvvigionaleAlbero } from "@/lib/nodi-provvigionali-shared";

const ProvvigioniMappaCompagnia = dynamic(
  () => import("@/components/provvigioni-mappa").then((m) => m.ProvvigioniMappaCompagnia ?? m.default),
  {
    ssr: false,
    loading: () => (
      <p className="rounded-[28px] border border-[#14222e]/10 bg-white px-6 py-8 text-sm text-[#5e584f]">
        Caricamento albero provvigioni…
      </p>
    ),
  },
);

export function ProvvigioniMappaLoader({ radiceIniziale }: { radiceIniziale: NodoProvvigionaleAlbero }) {
  return <ProvvigioniMappaCompagnia radiceIniziale={radiceIniziale} />;
}
