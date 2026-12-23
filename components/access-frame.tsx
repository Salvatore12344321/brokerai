import type { ReactNode } from "react";
import { VetrinaContatti } from "@/components/vetrina-contatti";

export function AccessFrame({
  title,
  text,
  children,
}: {
  title: string;
  text?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#f3efe6] px-4 py-12">
      <div className="flex w-full max-w-lg flex-col gap-6">
        <div className="mb-8 text-center">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-[22px] bg-[#14222e] shadow-[0_16px_40px_rgba(20,34,46,0.18)]">
            <span className="font-serif text-3xl text-[#f6f1e8]">B</span>
          </div>
          <p className="mt-5 font-serif text-4xl tracking-tight text-[#14222e]">BrokerAI</p>
          <p className="mt-2 text-xs uppercase tracking-[0.22em] text-[#8a8175]">Sito per intermediari</p>
        </div>
        <div className="rounded-[28px] border border-[#14222e]/10 bg-white px-6 py-8 sm:px-8">
          <h2 className="font-serif text-3xl text-[#14222e]">{title}</h2>
          {text ? <p className="mt-3 text-base leading-7 text-[#5e584f]">{text}</p> : null}
          {children}
        </div>
        <VetrinaContatti compatta />
      </div>
    </div>
  );
}
