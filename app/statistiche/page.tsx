import { Suspense } from "react";
import { io } from "next/cache";
import { AppShell } from "@/components/app-shell";
import { AuthGate, AuthGateSkeleton } from "@/components/auth-gate";
import { IncassiRiepilogo } from "@/components/incassi-riepilogo";
import { SectionHeading } from "@/components/section-heading";
import { loadIncassi } from "@/lib/incassi";
import { createServerSupabase } from "@/lib/supabase-server";

export default function StatistichePage() {
  return (
    <Suspense fallback={<AuthGateSkeleton />}>
      <StatisticheLive />
    </Suspense>
  );
}

async function StatisticheLive() {
  await io();
  const supabase = await createServerSupabase();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) return <AuthGate />;

  const incassi = await loadIncassi();

  return (
    <AppShell>
      <div className="flex flex-col gap-8">
        <SectionHeading
          title="Incassi e provvigioni"
          text="Polizze incassate con periodo, importi, metodo di pagamento e quote monte/valle. Filtra per compagnia, intermediario, subagente o periodo."
        />
        {incassi.error ? (
          <p className="rounded-2xl bg-[#fdecec] px-4 py-3 text-sm font-medium text-[#9f1d1d]" role="alert">
            {incassi.error}
          </p>
        ) : (
          <IncassiRiepilogo rows={incassi.rows} dalIniziale={incassi.dal} alIniziale={incassi.al} />
        )}
      </div>
    </AppShell>
  );
}
