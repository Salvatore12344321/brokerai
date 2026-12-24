import { Suspense } from "react";
import { io } from "next/cache";
import { AuthGate, AuthGateSkeleton } from "@/components/auth-gate";
import { AppShell } from "@/components/app-shell";
import { SectionHeading } from "@/components/section-heading";
import { AggiornaNotizie } from "@/components/aggiorna-notizie";
import { caricaRevisione, type RevisioneVoce } from "@/app/actions/revisione";
import { createServerSupabase } from "@/lib/supabase-server";

const VOCI = [
  ["compagnia", "Compagnia"],
  ["prodotto", "Prodotto"],
  ["ramo", "Linea prodotto"],
  ["numeroPolizza", "Numero"],
  ["contraente", "Contraente"],
  ["codiceFiscale", "C.F./P.IVA"],
  ["targa", "Targa"],
  ["frazionamento", "Frazionamento"],
  ["decorrenza", "Decorrenza"],
  ["prossimaScadenza", "Prossima scadenza"],
  ["scadenza", "Scadenza"],
  ["decorrenzaOriginaria", "Validità CGA"],
  ["codiceModelloCga", "Codice modello"],
  ["premioNetto", "Premio netto"],
  ["premioNettoRca", "Premio netto RCA"],
  ["premioNettoAccessorie", "Accessorie"],
  ["imposte", "Imposte"],
  ["contributoSsn", "Contributo SSN"],
  ["premioLordo", "Premio lordo"],
  ["note", "Note"],
] as const;

export default function RevisionePage() {
  return (
    <Suspense fallback={<AuthGateSkeleton />}>
      <RevisioneLive />
    </Suspense>
  );
}

async function RevisioneLive() {
  await io();
  const supabase = await createServerSupabase();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) return <AuthGate />;
  const revisione = await caricaRevisione();

  return (
    <AppShell>
      <div className="flex flex-col gap-8">
        <SectionHeading
          title="Revisioni"
          text="Per ogni polizza salvata: a sinistra i campi letti dal PDF, a destra quelli confermati dal broker. I file restano apribili."
        />
        {revisione.ok ? <AggiornaNotizie /> : null}
        {!revisione.ok ? (
          <p className="rounded-2xl border border-[#c45c26]/30 bg-white px-5 py-4 text-sm text-[#6b5344]">{revisione.error}</p>
        ) : revisione.righe.length === 0 ? (
          <p className="rounded-2xl border border-[#14222e]/10 bg-white px-5 py-4 text-sm text-[#6b5344]">
            Nessuna registrazione visibile. Se hai appena eseguito lo script, inserisci il tuo utente in private.progettisti. Le polizze salvate dopo l’aggiornamento mostrano anche la lettura originale.
          </p>
        ) : (
          <div className="flex flex-col gap-6">
            {revisione.righe.map((voce) => (
              <Scheda key={voce.id} voce={voce} />
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}

function Scheda({ voce }: { voce: RevisioneVoce }) {
  const quando = voce.creatoIl ? new Date(voce.creatoIl).toLocaleString("it-IT", { dateStyle: "short", timeStyle: "short" }) : "";
  const chi = [voce.broker, voce.email].filter(Boolean).join(" · ");
  return (
    <article className="rounded-3xl border border-[#14222e]/10 bg-white p-5 shadow-sm">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="font-serif text-2xl text-[#14222e]">{voce.compagnia || "Polizza"} · {voce.prodotto || "Prodotto"}</h2>
          <p className="mt-1 text-sm text-[#6b5344]">
            {[voce.numero, voce.agenzia, chi, quando].filter(Boolean).join(" · ")}
          </p>
        </div>
      </header>
      {voce.documenti.length ? (
        <ul className="mt-4 flex flex-wrap gap-2">
          {voce.documenti.map((documento) => (
            <li key={documento.id}>
              <a
                className="inline-flex rounded-full border border-[#14222e]/15 px-3 py-1 text-sm text-[#14222e] hover:bg-[#f3efe6]"
                href={`/api/documento/${documento.id}`}
                target="_blank"
                rel="noreferrer"
              >
                {documento.nome}
              </a>
            </li>
          ))}
        </ul>
      ) : null}
      {voce.letto && voce.registrato ? (
        <div className="mt-5 overflow-x-auto">
          <table className="w-full min-w-[36rem] text-left text-sm">
            <thead className="text-xs uppercase tracking-wide text-[#8a7564]">
              <tr>
                <th className="py-2 pr-3 font-medium">Campo</th>
                <th className="py-2 pr-3 font-medium">Letto dal PDF</th>
                <th className="py-2 font-medium">Confermato dal broker</th>
              </tr>
            </thead>
            <tbody>
              {VOCI.map(([key, label]) => {
                const letto = voce.letto?.[key] ?? "";
                const registrato = voce.registrato?.[key] ?? "";
                const diverso = !uguali(letto, registrato);
                return (
                  <tr key={key} className={diverso ? "bg-[#f8e7d8]" : "border-t border-[#14222e]/10"}>
                    <th className="py-2 pr-3 font-medium text-[#14222e]">{label}</th>
                    <td className="py-2 pr-3 text-[#3d342c]">{letto || "—"}</td>
                    <td className="py-2 text-[#3d342c]">{registrato || "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="mt-4 text-sm text-[#6b5344]">Lettura originale non conservata: la polizza è stata salvata prima di questo aggiornamento.</p>
      )}
    </article>
  );
}

function uguali(letto: string, registrato: string) {
  const left = letto.trim();
  const right = registrato.trim();
  if (left === right) return true;
  const a = Number(left.replace(/\./g, "").replace(",", "."));
  const b = Number(right.replace(/\./g, "").replace(",", "."));
  return left !== "" && right !== "" && Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) < 0.001;
}
