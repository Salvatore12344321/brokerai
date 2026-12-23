import { signOutFromForm } from "@/app/actions/auth";
import { VetrinaContatti } from "@/components/vetrina-contatti";
import { testoVetrina } from "@/lib/vetrina";

export function VetrinaShell({
  children,
  mostraTesto = true,
}: {
  children: React.ReactNode;
  mostraTesto?: boolean;
}) {
  return (
    <div className="min-h-full bg-[#f3efe6] text-[#1c1915]">
      <header className="border-b border-[#14222e]/10 bg-[#f7f3eb]">
        <div className="mx-auto flex w-full max-w-5xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div>
            <p className="font-serif text-2xl tracking-tight text-[#14222e]">BrokerAI</p>
            <p className="mt-1 text-xs uppercase tracking-[0.18em] text-[#8a8175]">Sito per intermediari</p>
          </div>
          <form action={signOutFromForm}>
            <button type="submit" className="rounded-full bg-[#c45c26] px-4 py-2 text-sm font-semibold text-white">
              Esci
            </button>
          </form>
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-4 py-8 sm:px-6 sm:py-10">
        {mostraTesto ? (
          <section className="rounded-[28px] border border-[#14222e]/10 bg-white px-6 py-6">
            <p className="text-xs font-semibold tracking-[0.16em] text-[#c45c26]">BROKERAI</p>
            <h1 className="mt-3 font-serif text-3xl tracking-tight text-[#14222e] sm:text-4xl">
              Registrati, leggi e mettiti in contatto
            </h1>
            <p className="mt-4 max-w-3xl text-base leading-7 text-[#3f3a34]">{testoVetrina}</p>
          </section>
        ) : null}
        <VetrinaContatti />
        {children}
      </main>
    </div>
  );
}
