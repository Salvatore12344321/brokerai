import { Suspense } from "react";
import { setNewPassword } from "@/app/actions/auth";
import { AccessFrame } from "@/components/access-frame";
import { CampoPassword } from "@/components/campo-password";

const errors: Record<string, string> = {
  corta: "La password deve avere almeno 6 caratteri.",
  sessione: "La password non è stata aggiornata. Chiedi un nuovo link dalla pagina di accesso.",
};

export default function PasswordPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <Suspense fallback={<AccessFrame title="Nuova password" text="Preparazione del modulo…">{null}</AccessFrame>}>
      <PasswordForm searchParams={searchParams} />
    </Suspense>
  );
}

async function PasswordForm({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const code = typeof params.errore === "string" ? params.errore : "";
  const error = errors[code];

  return (
    <AccessFrame
      title="Nuova password"
      text="Il link è valido. Scrivi la password con cui entrerai in BrokerAI."
    >
      <form action={setNewPassword} className="mt-6 flex flex-col gap-3">
        <div className="text-sm font-medium text-[#14222e]">
          <label htmlFor="nuova-password">Password</label>
          <CampoPassword id="nuova-password" name="password" autoComplete="new-password" minLength={6} />
        </div>
        <button
          type="submit"
          className="mt-2 rounded-full bg-[#14222e] px-4 py-3 text-sm font-semibold tracking-wide text-white"
        >
          SALVA E ENTRA
        </button>
        {error ? (
          <p className="rounded-2xl bg-[#fdecec] px-4 py-3 text-sm font-medium text-[#9f1d1d]" role="alert">
            {error}
          </p>
        ) : null}
      </form>
    </AccessFrame>
  );
}
