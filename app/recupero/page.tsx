import { Suspense } from "react";
import { sendPasswordReset } from "@/app/actions/auth";
import { AccessFrame } from "@/components/access-frame";

const errors: Record<string, string> = {
  email: "Indica l'email dell'agenzia.",
  attendi: "Troppe email in poco tempo. Attendi qualche minuto e riprova.",
  indirizzo: "Il link di ritorno non è autorizzato. Riprova tra poco.",
  invio: "Non sono riuscito a inviare la mail. Riprova tra poco.",
};

export default function RecuperoPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <Suspense fallback={<AccessFrame title="Recupera la password" text="Preparazione del modulo…">{null}</AccessFrame>}>
      <RecuperoForm searchParams={searchParams} />
    </Suspense>
  );
}

async function RecuperoForm({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const code = typeof params.errore === "string" ? params.errore : "";
  const error = errors[code];

  return (
    <AccessFrame
      title="Recupera la password"
      text="Scrivi l'email dell'agenzia. Ti arriva un link: aprendolo puoi scegliere la nuova password."
    >
      <form action={sendPasswordReset} className="mt-6 flex flex-col gap-3">
        <label className="text-sm font-medium text-[#14222e]">
          Email
          <input
            required
            type="email"
            name="email"
            autoComplete="username"
            className="mt-1 w-full rounded-xl border border-[#14222e]/15 px-3 py-2 font-normal"
          />
        </label>
        <button
          type="submit"
          className="mt-2 rounded-full bg-[#14222e] px-4 py-3 text-sm font-semibold tracking-wide text-white"
        >
          INVIA IL LINK
        </button>
        <a href="/" className="text-sm font-medium text-[#c45c26] underline-offset-2 hover:underline">
          Torna all&apos;accesso
        </a>
        {error ? (
          <p className="rounded-2xl bg-[#fdecec] px-4 py-3 text-sm font-medium text-[#9f1d1d]" role="alert">
            {error}
          </p>
        ) : null}
      </form>
    </AccessFrame>
  );
}
