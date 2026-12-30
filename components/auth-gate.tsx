import type { ReactNode } from "react";
import { LoginForm } from "@/components/login-form";

export function AuthGate({
  notice,
  error,
}: {
  notice?: string | null;
  error?: string | null;
  banner?: ReactNode;
}) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#fcfaf6] px-4 py-12 text-[#0a192f]">
      <div className="w-full max-w-lg">
        <div className="mb-8 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#0a192f] shadow-lg">
            <span className="font-serif text-2xl text-[#fcfaf6]">B</span>
          </div>
          <p className="mt-4 text-3xl font-semibold tracking-tight text-[#0a192f]">BrokerAI</p>
          <p className="mt-2 text-xs uppercase tracking-[0.22em] text-[#8a8175]">Gestionale di agenzia</p>
        </div>
        <div className="rounded-2xl border border-[#0a192f]/15 bg-white p-2 shadow-lg">
          <LoginForm notice={notice} error={error} />
        </div>
      </div>
    </div>
  );
}

export function AuthGateSkeleton() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#fcfaf6] px-4">
      <div className="text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#0a192f]">
          <span className="font-serif text-2xl text-[#fcfaf6]">B</span>
        </div>
        <p className="mt-4 text-3xl font-semibold tracking-tight text-[#0a192f]">BrokerAI</p>
        <p className="mt-2 text-xs uppercase tracking-[0.22em] text-[#8a8175]">Gestionale di agenzia</p>
      </div>
    </div>
  );
}
