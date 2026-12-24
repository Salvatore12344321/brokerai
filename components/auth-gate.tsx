"use client";

import { useRouter } from "next/navigation";
import { AuthLink } from "@/components/auth-link";
import { StudioAccess } from "@/components/studio-access";
import type { StudioState } from "@/lib/dashboard";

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
      <div className="w-full max-w-lg">
        <Brand />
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
      <p className="mt-2 text-xs uppercase tracking-[0.22em] text-[#8a8175]">Vetrina per intermediari</p>
    </div>
  );
}
