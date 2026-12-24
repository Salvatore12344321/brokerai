import { Suspense } from "react";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { AuthGate, AuthGateSkeleton } from "@/components/auth-gate";
import { RuiWelcome } from "@/components/rui-welcome";
import { loadDashboard } from "@/lib/dashboard";
import { lookupRui } from "@/lib/rui";
import { requireStudioAccess } from "@/lib/studio-session";

const accessErrors: Record<string, string> = {
  accesso: "Accesso non riuscito. Controlla email e password.",
  agenzia: "Questo accesso non è collegato a un'agenzia. Registrati di nuovo oppure entra con l'email dell'agenzia.",
  link: "Il link è scaduto oppure è già stato usato. Chiedine un altro da Password dimenticata.",
};

export default function HomePage({ searchParams }: PageProps<"/">) {
  return (
    <Suspense fallback={<AuthGateSkeleton />}>
      <HomeLive searchParams={searchParams} />
    </Suspense>
  );
}

async function HomeLive({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await io();
  const params = await searchParams;
  const sessione = await requireStudioAccess();
  const { studio } = await loadDashboard();
  if (!sessione.ok || !studio.signedIn) {
    const code = sessione.orphan ? "agenzia" : typeof params.errore === "string" ? params.errore : "";
    const notice =
      params.inviata === "1"
        ? "Email inviata. Aprilo e clicca il link, una sola volta: la pagina che si apre ti fa scrivere la nuova password."
        : null;
    return <AuthGate notice={notice} error={accessErrors[code] ?? null} />;
  }
  if (studio.setupCompletato === false) {
    const profilo = studio.rui ? await lookupRui(studio.rui).catch(() => null) : null;
    const importatiTesto = typeof params.importati === "string" ? params.importati : "";
    const importati = /^\d+$/.test(importatiTesto) ? Number(importatiTesto) : null;
    const avviso = typeof params.avviso === "string" ? params.avviso : "";
    return (
      <AppShell>
        <RuiWelcome profilo={profilo} importati={importati} avviso={avviso} />
      </AppShell>
    );
  }
  redirect("/anagrafiche");
}
