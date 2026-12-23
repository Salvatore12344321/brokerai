import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { io } from "next/cache";
import { caricaTabellaMandatoCompagniaAction } from "@/app/actions/nodi-provvigionali";
import { AppShell } from "@/components/app-shell";
import { AuthGate, AuthGateSkeleton } from "@/components/auth-gate";
import { ProvvigioniRimuoviImport } from "@/components/provvigioni-rimuovi-import";
import { ProvvigioniTabellaMandato } from "@/components/provvigioni-tabella";
import { createServerSupabase } from "@/lib/supabase-server";

export default function ProvvigioniCompagniaPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<AuthGateSkeleton />}>
      <ProvvigioniCompagniaLive params={params} />
    </Suspense>
  );
}

async function ProvvigioniCompagniaLive({ params }: { params: Promise<{ id: string }> }) {
  await io();
  const { id: rawId } = await params;
  const id = decodeURIComponent(rawId);
  if (!id) notFound();

  const supabase = await createServerSupabase();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) return <AuthGate />;

  const tabella = await caricaTabellaMandatoCompagniaAction(id);

  return (
    <AppShell wide>
      {!tabella.ok ? (
        <div className="rounded-[28px] border border-[#14222e]/10 bg-white px-6 py-8">
          <Link href="/provvigioni" className="text-sm font-semibold text-[#c45c26]">
            ← Compagnie
          </Link>
          <h1 className="mt-3 font-serif text-3xl text-[#14222e]">Provvigioni</h1>
          <p className="mt-3 rounded-2xl bg-[#f8ece4] px-4 py-3 text-sm text-[#8a3d16]" role="alert">
            {tabella.error}
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <Link href="/provvigioni" className="text-sm font-semibold text-[#c45c26]">
                ← Mandati Diretti
              </Link>
              <p className="mt-3 text-xs font-semibold tracking-[0.16em] text-[#c45c26]">MANDATO DIRETTO</p>
              <h1 className="mt-1 font-serif text-3xl text-[#14222e]">{tabella.compagnia}</h1>
              <p className="mt-1 text-sm text-[#5e584f]">
                Tabella diretta del PDF, nell&apos;ordine originale.
                {tabella.fonteDocumento ? (
                  <>
                    {" "}
                    Fonte: <span className="font-medium text-[#14222e]">{tabella.fonteDocumento}</span>
                  </>
                ) : null}
              </p>
            </div>
            <ProvvigioniRimuoviImport ambito="mandato_diretto" compagnia={tabella.compagnia} />
          </div>
          <ProvvigioniTabellaMandato
            righe={tabella.righe}
            mostraCompagnia={false}
            titolo={
              tabella.fonteDocumento
                ? `Tabella Provvigioni · ${tabella.fonteDocumento}`
                : "Tabella Provvigioni del Mandato"
            }
          />
        </div>
      )}
    </AppShell>
  );
}
