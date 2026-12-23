import { testoSede } from "@/lib/anagrafiche-shared";
import type { RuiAnagrafica } from "@/lib/rui";

const avvisi: Record<string, string> = {
  registro: "Il registro RUI non è raggiungibile in questo momento. Riprova tra poco.",
  nessuna: "Nessuna corrispondenza trovata nel registro RUI per il nominativo indicato",
  accesso: "Accedi all'agenzia per completare il setup.",
  rui: "Sull'agenzia non c'è un numero RUI. L'anagrafica che hai salvato resta com'è.",
  schema: "Esegui supabase_migration_rui_motore.sql nel SQL Editor di Supabase e riprova.",
  altro: "L'importazione non è riuscita. Riprova.",
};

export function RuiWelcome({
  profilo,
  importati = null,
  avviso = "",
}: {
  profilo: RuiAnagrafica | null;
  importati?: number | null;
  avviso?: string;
}) {
  const sedi = (profilo?.sedi ?? []).map((sede) => testoSede(sede)).filter(Boolean);
  const errore = avviso ? (avvisi[avviso] ?? avvisi.altro) : profilo ? null : avvisi.registro;

  return (
    <section className="mx-auto flex w-full max-w-3xl flex-col gap-6 rounded-[28px] border border-[#14222e]/10 bg-white px-6 py-8 sm:px-10 sm:py-10">
      <p className="text-xs font-semibold tracking-[0.18em] text-[#c45c26]">PRIMO ACCESSO</p>
      <h1 className="font-serif text-4xl leading-tight text-[#14222e]">Dati ufficiali Rui della tua Agenzia</h1>
      {profilo ? (
        <dl className="grid gap-4 rounded-3xl bg-[#f7f3ea] px-5 py-5 sm:grid-cols-2">
          <Item label="Denominazione" value={profilo.denominazione} />
          <Item label="Titolare" value={[profilo.nome, profilo.cognome].filter(Boolean).join(" ")} />
          <Item label="Sezione" value={profilo.sezione} />
          {sedi.length > 1 ? (
            <div className="sm:col-span-2">
              <dt className="text-xs font-semibold tracking-wide text-[#8a8175]">Sedi operative</dt>
              <dd>
                <ul className="mt-2 flex flex-col gap-3">
                  {sedi.map((riga) => (
                    <li key={riga} className="font-serif text-lg text-[#9a4e22]">
                      {riga}
                    </li>
                  ))}
                </ul>
              </dd>
            </div>
          ) : (
            <>
              <Item label="Sede" value={[profilo.cap, profilo.comune, profilo.provincia].filter(Boolean).join(" ")} />
              <Item label="Indirizzo" value={profilo.indirizzo} wide />
            </>
          )}
        </dl>
      ) : null}

      {importati === null ? (
        <form method="post" action="/api/rui-setup">
          <input type="hidden" name="azione" value="importa" />
          <button
            type="submit"
            disabled={!profilo}
            className="w-full rounded-full bg-[#14222e] px-5 py-3 text-sm font-semibold text-white disabled:opacity-60"
          >
            Importa la mia Rete Collaboratori dal RUI
          </button>
        </form>
      ) : (
        <p className="rounded-2xl bg-[#e7f2ea] px-4 py-3 text-sm text-[#1f6b4a]" role="status">
          {importati === 0
            ? "Nel registro non risultano collaboratori di sezione E."
            : `Rete importata: ${importati} collaboratori di sezione E.`}
        </p>
      )}

      {importati !== null || !profilo ? (
        <form method="post" action="/api/rui-setup">
          <input type="hidden" name="azione" value="dashboard" />
          <button
            type="submit"
            className="w-full rounded-full border border-[#14222e] px-5 py-3 text-sm font-semibold text-[#14222e]"
          >
            Vai alla Dashboard
          </button>
        </form>
      ) : null}

      {errore ? (
        <p className="rounded-2xl bg-[#f8ece4] px-4 py-3 text-sm text-[#8a3d16]" role="alert">
          {errore}
        </p>
      ) : null}
    </section>
  );
}

function Item({ label, value, wide = false }: { label: string; value: string; wide?: boolean }) {
  return (
    <div className={wide ? "sm:col-span-2" : ""}>
      <dt className="text-xs font-semibold tracking-wide text-[#8a8175]">{label}</dt>
      <dd className="mt-1 text-base text-[#14222e]">{value || "—"}</dd>
    </div>
  );
}
