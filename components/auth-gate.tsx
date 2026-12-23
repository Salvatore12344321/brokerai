"use client";

import { useRouter } from "next/navigation";
import { AuthLink } from "@/components/auth-link";
import { StudioAccess } from "@/components/studio-access";
import { VetrinaContatti } from "@/components/vetrina-contatti";
import type { StudioState } from "@/lib/dashboard";
import { testoVetrina } from "@/lib/vetrina";

const loggedOut: StudioState = {
  signedIn: false,
  email: null,
  organizzazione: null,
};

export function AuthGate({ notice, error }: { notice?: string | null; error?: string | null }) {
  const router = useRouter();

  function onAuthenticated(message?: string, destinazione?: string) {
    if (message) sessionStorage.setItem("brokerai-agenzia", message);
    router.push(destinazione || "/anagrafiche");
    router.refresh();
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#f3efe6] px-4 py-12">
      <div className="grid w-full max-w-5xl gap-8 lg:grid-cols-[1.05fr_0.95fr] lg:items-start">
        <div>
          <Brand />
          <p className="mx-auto mt-6 max-w-xl text-center text-base leading-7 text-[#3f3a34] lg:text-left">
            Registrati con il numero RUI, leggi come BrokerAI acquisisce i dati e mettiti in contatto per un
            appuntamento.
          </p>
          <div className="mt-6">
            <VetrinaContatti />
          </div>
        </div>
        <AuthLink
          fallback={<StudioAccess studio={loggedOut} onAuthenticated={onAuthenticated} notice={notice} initialError={error} />}
        />
      </div>
    </div>
  );
}

export function AuthGateSkeleton() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#f3efe6] px-4">
      <Brand />
    </div>
  );
}

function Brand() {
  return (
    <div className="mb-8 text-center">
      <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-[22px] bg-[#14222e] shadow-[0_16px_40px_rgba(20,34,46,0.18)]">
        <span className="font-serif text-3xl text-[#f6f1e8]">B</span>
      </div>
      <p className="mt-5 font-serif text-4xl tracking-tight text-[#14222e]">BrokerAI</p>
      <p className="mt-2 text-xs uppercase tracking-[0.22em] text-[#8a8175]">Sito per intermediari</p>
    </div>
  );
}
