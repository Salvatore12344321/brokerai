import type { ReactNode } from "react";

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
    <div className="flex min-h-screen items-center justify-center bg-[#fcfaf6] px-4 py-12">
      <div className="w-full max-w-4xl">
        <div className="mb-8 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#0a192f] shadow-[0_14px_32px_rgba(10,25,47,0.16)]">
            <span className="font-serif text-2xl text-[#fcfaf6]">B</span>
          </div>
          <p className="mt-4 text-3xl font-semibold tracking-tight text-[#0a192f]">BrokerAI</p>
          <p className="mt-2 text-xs uppercase tracking-[0.22em] text-[#8a8175]">Gestionale di agenzia</p>
        </div>
        <div className="mx-auto mt-4 w-full max-w-lg rounded-[28px] border border-[#14222e]/10 bg-white px-6 py-8 sm:px-8">
          <h2 className="font-serif text-3xl text-[#14222e]">{title}</h2>
          {text ? <p className="mt-3 text-base leading-7 text-[#5e584f]">{text}</p> : null}
          {children}
        </div>
      </div>
    </div>
  );
}
