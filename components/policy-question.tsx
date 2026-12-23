"use client";

import { useState } from "react";
import { askPolicy } from "@/app/actions/polizza-domanda";
import { ASSISTENTE_ASSENTE, type PolicyAnswer } from "@/lib/policy-question";

export function PolicyQuestion({
  polizzaId,
  numero,
  disponibile,
}: {
  polizzaId: string;
  numero: string;
  disponibile: boolean;
}) {
  const [question, setQuestion] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(disponibile ? null : ASSISTENTE_ASSENTE);
  const [answer, setAnswer] = useState<PolicyAnswer | null>(null);
  const [fonti, setFonti] = useState<string | null>(null);

  async function onAsk() {
    if (!disponibile) return;
    setPending(true);
    setError(null);
    const result = await askPolicy(polizzaId, question);
    setPending(false);
    if (!result.ok) {
      setAnswer(null);
      setFonti(null);
      setError(result.error);
      return;
    }
    setAnswer(result.answer);
    setFonti(result.fonti);
  }

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        void onAsk();
      }}
    >
      <label className="flex flex-col gap-1 text-sm text-[#14222e]">
        <span className="font-medium">Domanda sul DIP del contratto {numero}</span>
        <textarea
          className="min-h-24 rounded-xl border border-[#14222e]/15 px-3 py-2"
          value={question}
          maxLength={2000}
          disabled={!disponibile || pending}
          placeholder="Cosa dice il DIP aggiuntivo sui danni da abbassamento di tensione?"
          onChange={(event) => setQuestion(event.target.value)}
        />
      </label>
      <p className="text-sm text-[#5e584f]">
        Puoi chiedere cosa prevedono il DIP e il DIP aggiuntivo, oppure se questa polizza copre un evento e con quale franchigia.
      </p>
      <div>
        <button
          type="submit"
          disabled={!disponibile || pending}
          className="rounded-full bg-[#c45c26] px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
        >
          {pending ? "Lettura del DIP…" : "Chiedi al DIP"}
        </button>
      </div>
      {error ? (
        <p className="rounded-2xl bg-[#fdecec] px-4 py-3 text-sm font-medium text-[#9f1d1d]" role="alert">
          {error}
        </p>
      ) : null}
      {answer ? (
        <div className="flex flex-col gap-3">
          {fonti ? (
            <p className="rounded-2xl border-2 border-[#c45c26] bg-[#f8ece4] px-4 py-3 text-sm font-semibold leading-6 text-[#14222e]">
              {fonti}
            </p>
          ) : null}
          <div className="rounded-2xl bg-[#f7f3eb] px-4 py-4 text-sm leading-6 text-[#14222e]">
            {answer.importo ? <p className="font-serif text-3xl">{answer.importo}</p> : null}
            <p className={answer.importo ? "mt-2" : ""}>{answer.risposta}</p>
            {answer.garanzia ? <p className="mt-3 text-[#5e584f]">Garanzia: {answer.garanzia}</p> : null}
            {answer.variante ? <p className="text-[#5e584f]">Condizione: {answer.variante}</p> : null}
          </div>
        </div>
      ) : null}
    </form>
  );
}
