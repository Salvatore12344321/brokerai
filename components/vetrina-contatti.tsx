import { EMAIL_CONTATTO, hrefPrenotaAppuntamento, testoVetrina } from "@/lib/vetrina";

export function VetrinaContatti({ compatta = false }: { compatta?: boolean }) {
  return (
    <section
      className={
        compatta
          ? "rounded-[24px] border border-[#14222e]/10 bg-white px-5 py-5"
          : "rounded-[28px] border border-[#14222e]/10 bg-white px-6 py-6"
      }
    >
      <p className="text-xs font-semibold tracking-[0.16em] text-[#c45c26]">CONTATTO</p>
      <p className={`mt-3 leading-7 text-[#3f3a34] ${compatta ? "text-sm" : "text-base"}`}>{testoVetrina}</p>
      <p className="mt-4 text-sm text-[#5e584f]">
        Per parlare con l&apos;agente scrivi a{" "}
        <a className="font-semibold text-[#14222e] underline-offset-2 hover:underline" href={`mailto:${EMAIL_CONTATTO}`}>
          {EMAIL_CONTATTO}
        </a>
        .
      </p>
      <a
        href={hrefPrenotaAppuntamento()}
        className="mt-5 inline-flex rounded-full bg-[#c45c26] px-5 py-3 text-sm font-semibold text-white"
      >
        Prenota appuntamento
      </a>
    </section>
  );
}
