import { Suspense } from "react";
import Script from "next/script";
import { io } from "next/cache";
import { AnagraficheBoard } from "@/components/anagrafiche-board";
import { AppShell } from "@/components/app-shell";
import { AuthGate, AuthGateSkeleton } from "@/components/auth-gate";
import { SectionHeading } from "@/components/section-heading";
import { VetrinaShell } from "@/components/vetrina-shell";
import { loadAnagrafiche } from "@/lib/anagrafiche";
import { orphanAccessError, requireStudioAccess } from "@/lib/studio-session";
import { vetrinaPubblica } from "@/lib/vetrina";

const attesaImportaRete = `
document.addEventListener("submit", function (event) {
  var form = event.target;
  if (!form || !form.getAttribute || form.getAttribute("action") !== "/api/rui-setup") return;
  var layer = document.getElementById("attesa-rui");
  if (!layer) {
    layer = document.createElement("div");
    layer.id = "attesa-rui";
    layer.setAttribute("role", "status");
    layer.setAttribute("aria-live", "polite");
    layer.innerHTML = '<div style="width:min(440px,calc(100% - 32px));border-radius:28px;background:#fff;padding:36px 28px;text-align:center;box-shadow:0 24px 60px rgba(20,34,46,.08)"><div style="width:56px;height:56px;margin:0 auto 18px;border-radius:50%;border:3px solid #f3e6dc;border-top-color:#c45c26;animation:attesa-rui-giro .85s linear infinite"></div><p style="margin:0;font-family:Georgia,Times New Roman,serif;font-size:30px;line-height:1.25;color:#14222e">Sto importando la rete dal registro RUI</p><p style="margin:12px 0 0;color:#5e584f;font-size:15px">L\\'operazione può richiedere qualche secondo.</p></div>';
    layer.style.cssText = "position:fixed;inset:0;z-index:80;display:flex;align-items:center;justify-content:center;background:rgba(243,239,230,.94)";
    document.body.appendChild(layer);
  }
  var bottone = form.querySelector("button");
  if (bottone) bottone.disabled = true;
}, true);
`;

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
  if (!accesso.ok) return <AuthGate error={accesso.orphan ? orphanAccessError : null} />;

  const params = await searchParams;
  const avviso = typeof params.avviso === "string" ? params.avviso : "";
  const importatiTesto = typeof params.importati === "string" ? params.importati : "";
  const importati = /^\d+$/.test(importatiTesto) ? Number(importatiTesto) : null;
  const anagrafiche = await loadAnagrafiche();

  const contenuto = (
      <div className="flex flex-col gap-8">
        <SectionHeading
          title="La tua anagrafica"
          text="I dati dell'agenzia, delle mandanti e dei collaboratori arrivano dal registro RUI, senza ricopiarli a mano."
        />
        {importati !== null ? (
          <p className="rounded-2xl bg-[#e7f2ea] px-4 py-3 text-sm font-medium text-[#1f6b4a]" role="status">
            {importati === 1
              ? "Dal registro RUI è stata importata 1 anagrafica."
              : `Dal registro RUI sono state importate ${importati} anagrafiche.`}
          </p>
        ) : null}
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
        <style>{`@keyframes attesa-rui-giro { to { transform: rotate(360deg); } }`}</style>
        <Script id="attesa-importa-rete" strategy="afterInteractive">
          {attesaImportaRete}
        </Script>
      </div>
  );

  if (vetrinaPubblica) return <VetrinaShell>{contenuto}</VetrinaShell>;
  return <AppShell>{contenuto}</AppShell>;
}
