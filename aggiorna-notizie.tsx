"use client";

import { useState } from "react";
import { aggiornaNotizie } from "@/lib/notizie";

export function AggiornaNotizie() {
  const [pending, setPending] = useState(false);
  const [messaggio, setMessaggio] = useState("");

  return (
    <div className="rounded-3xl border border-[#14222e]/10 bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-serif text-2xl text-[#14222e]">Notizie della vetrina</h2>
          <p className="mt-1 text-sm text-[#6b5344]">
            Una sola chiamata Gemini per aggiornamento. Il pulsante resta bloccato per 30 minuti.
          </p>
        </div>
        <button
          type="button"
          disabled={pending}
          className="rounded-full bg-[#14222e] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
          onClick={async () => {
            setPending(true);
            setMessaggio("");
            const esito = await aggiornaNotizie();
            setMessaggio(esito.ok ? esito.message : esito.error);
            setPending(false);
          }}
        >
          {pending ? "Aggiorno…" : "Aggiorna Notizie"}
        </button>
      </div>
      {messaggio ? <p className="mt-3 text-sm text-[#6b5344]">{messaggio}</p> : null}
    </div>
  );
}
