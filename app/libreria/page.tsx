import { Suspense } from "react";
import { io } from "next/cache";
import { AuthGate, AuthGateSkeleton } from "@/components/auth-gate";
import { AppShell } from "@/components/app-shell";
import { LibraryBoard } from "@/components/library-board";
import { SectionHeading } from "@/components/section-heading";
import { companiesMatch, loadInformativeSets } from "@/lib/set-informativi";
import { createServerSupabase } from "@/lib/supabase-server";

export default function LibreriaPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  return (
    <Suspense fallback={<AuthGateSkeleton />}>
      <LibreriaLive searchParams={searchParams} />
    </Suspense>
  );
}

async function LibreriaLive({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  await io();
  const supabase = await createServerSupabase();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) return <AuthGate />;

  const params = await searchParams;
  const raw = params.compagnia;
  const compagnia = typeof raw === "string" ? raw.trim() : Array.isArray(raw) ? String(raw[0] || "").trim() : "";
  const { rows, error } = await loadInformativeSets();
  const filtrate = compagnia ? rows.filter((row) => companiesMatch(row.compagnia, compagnia)) : rows;

  return (
    <AppShell>
      <div className="flex flex-col gap-8">
        <SectionHeading
          title="Libreria Prodotti / Fascicoli"
          text={
            compagnia
              ? `Mostra solo i fascicoli della compagnia ${compagnia}. Prodotto e validità si leggono dal DIP aggiuntivo.`
              : "Prodotto e validità si leggono dal DIP aggiuntivo. Il set resta in libreria una sola volta, per quella data."
          }
        />
        {error ? (
          <p className="rounded-2xl bg-[#fdecec] px-4 py-3 text-sm font-medium text-[#9f1d1d]" role="alert">
            {error}
          </p>
        ) : (
          <LibraryBoard rows={filtrate} compagniaFiltro={compagnia || undefined} />
        )}
      </div>
    </AppShell>
  );
}
