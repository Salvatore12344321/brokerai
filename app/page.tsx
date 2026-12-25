import { Suspense } from "react";
import { io } from "next/cache";
import { AnagraficheBoard } from "@/components/anagrafiche-board";
import { AppShell } from "@/components/app-shell";
import { AuthGate, AuthGateSkeleton } from "@/components/auth-gate";
import { NotizieBanner } from "@/components/NotizieBanner";
import { SectionHeading } from "@/components/section-heading";
import { loadAnagrafiche } from "@/lib/anagrafiche";
import { orphanAccessError, requireStudioAccess } from "@/lib/studio-session";

export default function AnagrafichePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <Suspense fallback={<AuthGateSkeleton />}>
      <AnagraficheLive searchParams={searchParams} />
    </Suspense>
  );
}

async function AnagraficheLive({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await io();
  const accesso = await requireStudioAccess();
  if (!accesso.ok) return <AuthGate error={accesso.orphan ? orphanAccessError : null} banner={<NotizieBanner />} />;

  const params = await searchParams;
  const avviso = typeof params.avviso === "string" ? params.avviso : "";
  const anagrafiche = await loadAnagrafiche();

  return (
    <AppShell banner={<NotizieBanner />}>
      <div className="flex flex-col gap-8">
        <SectionHeading
          title="La tua anagrafica"
          text="Agenzia, collaboratori e compagnie. Le altre voci del menu mostrano la struttura del gestionale."
        />
        {avviso ? (
          <p className="rounded-2xl bg-[#f8ece4] px-4 py-3 text-sm text-[#8a3d16]" role="alert">
            {avviso === "registro"
              ? "Il registro RUI non è raggiungibile in questo momento. Riprova tra poco."
              : avviso === "nessuna"
                ? "Nessuna corrispondenza trovata nel registro RUI per il nominativo indicato."
                : avviso === "schema"
                  ? "Esegui supabase_migration_rui_motore.sql nel SQL Editor di Supabase e riprova."
                  : "L'importazione non è riuscita. Riprova."}
          </p>
        ) : null}
        <AnagraficheBoard data={anagrafiche} />
      </div>
    </AppShell>
  );
}
