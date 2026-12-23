import { Suspense } from "react";
import { notFound } from "next/navigation";
import { io } from "next/cache";
import { AnagraficaScheda } from "@/components/anagrafica-scheda";
import { AppShell } from "@/components/app-shell";
import { AuthGate, AuthGateSkeleton } from "@/components/auth-gate";
import { VetrinaShell } from "@/components/vetrina-shell";
import { isSoggettoTipo, loadSchedaSoggetto } from "@/lib/anagrafiche-soggetto";
import { idDaParametroSoggetto } from "@/lib/anagrafiche-soggetto-shared";
import { orphanAccessError, requireStudioAccess } from "@/lib/studio-session";
import { vetrinaPubblica } from "@/lib/vetrina";

export default function AnagraficaSoggettoPage({
  params,
}: {
  params: Promise<{ kind: string; id: string }>;
}) {
  return (
    <Suspense fallback={<AuthGateSkeleton />}>
      <SchedaLive params={params} />
    </Suspense>
  );
}

async function SchedaLive({ params }: { params: Promise<{ kind: string; id: string }> }) {
  await io();
  const { kind, id: rawId } = await params;
  if (!isSoggettoTipo(kind)) notFound();
  const id = idDaParametroSoggetto(rawId);

  const accesso = await requireStudioAccess();
  if (!accesso.ok) return <AuthGate error={accesso.orphan ? orphanAccessError : null} />;

  const scheda = await loadSchedaSoggetto(kind, id);
  if (!scheda) notFound();

  if (vetrinaPubblica) {
    return (
      <VetrinaShell mostraTesto={false}>
        <AnagraficaScheda scheda={scheda} />
      </VetrinaShell>
    );
  }

  return (
    <AppShell>
      <AnagraficaScheda scheda={scheda} />
    </AppShell>
  );
}
