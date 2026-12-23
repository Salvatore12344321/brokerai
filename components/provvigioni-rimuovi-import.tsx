"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { eliminaRegoleAmbitoAction } from "@/app/actions/nodi-provvigionali";
import type { AmbitoProvvigioni } from "@/lib/anagrafiche-soggetto-shared";

/** Azione per rimuovere voci di un import di test errato. */
export function ProvvigioniRimuoviImport({
  ambito,
  compagnia,
  intermediario,
  collaboratoreId,
}: {
  ambito: AmbitoProvvigioni;
  compagnia: string;
  intermediario?: string;
  collaboratoreId?: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [msg, setMsg] = useState("");
  const [errore, setErrore] = useState("");

  function onClick() {
    if (!window.confirm(`Rimuovere le voci importate di «${compagnia}»?`)) return;
    setMsg("");
    setErrore("");
    startTransition(async () => {
      const result = await eliminaRegoleAmbitoAction({
        ambito,
        compagnia,
        intermediario,
        collaboratoreId,
        ancheNodiCompagnia: ambito === "mandato_diretto",
      });
      if (!result.ok) {
        setErrore(result.error);
        return;
      }
      setMsg(result.message);
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        disabled={pending}
        onClick={onClick}
        className="self-start rounded-full bg-white px-4 py-2 text-sm font-semibold text-[#8a3d16] ring-1 ring-[#c45c26]/30 disabled:opacity-60"
      >
        {pending ? "Rimozione…" : "Rimuovi import di test"}
      </button>
      {errore ? (
        <p className="text-sm text-[#8a3d16]" role="alert">
          {errore}
        </p>
      ) : null}
      {msg ? (
        <p className="text-sm text-[#1f6b4a]" role="status">
          {msg}
        </p>
      ) : null}
    </div>
  );
}
