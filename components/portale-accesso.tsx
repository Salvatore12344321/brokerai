import Image from "next/image";
import { CaroselloFonte } from "@/components/carosello-fonte";
import { LoginForm } from "@/components/login-form";
import { TickerNotizie } from "@/components/ticker-notizie";
import { leggiNotizieTicker } from "@/lib/notizie-motore";
import { NOTIZIE_PORTALE_VISIBILI, RIVISTE_PORTALE_VISIBILI } from "@/lib/portale-visibilita";
import { leggiFontiPortale, leggiRivistePortale, type RivistaPortale, type VocePortale } from "@/lib/portale-fonti";

export async function PortaleAccesso({
  notice,
  error,
}: {
  notice?: string | null;
  error?: string | null;
}) {
  const [notizie, fonti, riviste] = await Promise.all([
    NOTIZIE_PORTALE_VISIBILI ? leggiNotizieTicker() : Promise.resolve([]),
    NOTIZIE_PORTALE_VISIBILI ? leggiFontiPortale() : Promise.resolve({ ivass: [], ania: [] }),
    RIVISTE_PORTALE_VISIBILI ? leggiRivistePortale() : Promise.resolve([]),
  ]);
  const agente = riviste.find((rivista) => rivista.sezione === "SNA") ?? riviste[0];
  const aiba = riviste.find((rivista) => rivista.sezione === "AIBA") ?? riviste[1];
  const colonneLaterali = NOTIZIE_PORTALE_VISIBILI || RIVISTE_PORTALE_VISIBILI;

  return (
    <div className="min-h-screen bg-gradient-to-br from-stone-50 to-blue-50/30 text-[#0a192f]">
      <div className="mx-auto flex w-full max-w-6xl flex-col px-5 py-8 sm:px-8 sm:py-10">
        <header className="text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#0a192f] shadow-lg">
            <span className="font-serif text-xl text-[#fcfaf6]">B</span>
          </div>
          <p className="mt-3 text-3xl font-semibold tracking-tight text-[#0a192f]">BrokerAI</p>
          <p className="mt-2 text-xs uppercase tracking-[0.22em] text-[#8a8175]">Gestionale di agenzia</p>
          {NOTIZIE_PORTALE_VISIBILI ? (
            <TickerNotizie
              notizie={notizie.map((notizia) => ({
                id: notizia.id,
                titolo: notizia.titolo,
                url: notizia.url,
              }))}
            />
          ) : null}
        </header>

        <div
          className={
            colonneLaterali
              ? "mt-8 grid items-stretch gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(380px,460px)_minmax(0,1fr)]"
              : "mx-auto mt-8 w-full max-w-[460px]"
          }
        >
          {colonneLaterali ? (
            <div className="order-2 flex flex-col gap-5 lg:order-1">
              {NOTIZIE_PORTALE_VISIBILI ? (
                <ColonnaFonte
                  titolo="IVASS - Ultimi 10 giorni"
                  voci={fonti.ivass}
                  vuoto="Nessuna pubblicazione negli ultimi 10 giorni."
                  hrefVuoto="https://www.ivass.it/media/comunicati/"
                  etichettaVuoto="Apri i comunicati IVASS"
                />
              ) : null}
              {RIVISTE_PORTALE_VISIBILI && agente ? <SchedaRivista rivista={agente} /> : null}
            </div>
          ) : null}

          <section
            className={`flex flex-col rounded-2xl border-2 border-[#0a192f]/20 bg-white p-2 shadow-xl ${
              colonneLaterali ? "order-1 lg:order-2" : ""
            }`}
          >
            <LoginForm notice={notice} error={error} />
          </section>

          {colonneLaterali ? (
            <div className="order-3 flex flex-col gap-5">
              {NOTIZIE_PORTALE_VISIBILI ? (
                <ColonnaFonte
                  titolo="ANIA - Ultimi 10 giorni"
                  voci={fonti.ania}
                  vuoto="Nessuna pubblicazione negli ultimi 10 giorni."
                  hrefVuoto="https://www.ania.it/news/"
                  etichettaVuoto="Apri le news ANIA"
                />
              ) : null}
              {RIVISTE_PORTALE_VISIBILI && aiba ? <SchedaRivista rivista={aiba} /> : null}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function PortaleAccessoSkeleton() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-stone-50 to-blue-50/30 px-4">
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

function ColonnaFonte({
  titolo,
  voci,
  vuoto,
  hrefVuoto,
  etichettaVuoto,
}: {
  titolo: string;
  voci: VocePortale[];
  vuoto: string;
  hrefVuoto: string;
  etichettaVuoto: string;
}) {
  return (
    <section className="flex h-[312px] flex-col rounded-2xl border border-[#0a192f]/15 bg-white px-5 py-5 shadow-lg">
      <h2 className="text-base font-semibold text-[#0a192f]">{titolo}</h2>
      <span className="mt-2 block h-0.5 w-12 rounded-full bg-[#c4a46a]" aria-hidden="true" />
      {voci.length === 0 ? (
        <div className="mt-4">
          <p className="text-sm leading-6 text-[#5c6b7a]">{vuoto}</p>
          <a
            href={hrefVuoto}
            target="_blank"
            rel="noreferrer"
            className="mt-3 inline-flex text-sm font-semibold text-[#0a192f] underline-offset-4 hover:underline"
          >
            {etichettaVuoto}
          </a>
        </div>
      ) : (
        <CaroselloFonte voci={voci} />
      )}
    </section>
  );
}

function SchedaRivista({ rivista }: { rivista: RivistaPortale }) {
  return (
    <article className="mt-auto flex items-center gap-3 rounded-2xl border border-[#0a192f]/15 bg-white p-2.5 shadow-lg transition-all hover:scale-105">
      <div className="relative aspect-[723/1024] w-[86px] shrink-0 overflow-hidden rounded-lg bg-[#f4f1ea]">
        <Image
          src={rivista.copertina}
          alt={`Copertina di ${rivista.nome}`}
          fill
          sizes="172px"
          quality={90}
          unoptimized
          className="object-cover object-center"
        />
      </div>
      <div className="flex min-w-0 flex-1 flex-col justify-center">
        <h2 className="text-sm font-semibold leading-4 text-[#0a192f]">{rivista.sezione}</h2>
        <span className="mt-1 block h-0.5 w-10 shrink-0 rounded-full bg-[#c4a46a]" aria-hidden="true" />
        <p className="mt-1.5 text-[13px] font-semibold leading-4 text-[#0a192f]">{rivista.nome}</p>
        <p className="mt-0.5 text-xs leading-4 text-[#5c6b7a]">{rivista.numero}</p>
        <a
          href={rivista.url}
          target="_blank"
          rel="noreferrer"
          className="mt-1 inline-flex w-fit text-[13px] font-semibold leading-4 text-[#0a192f] underline-offset-4 hover:underline"
        >
          Leggi l&apos;ultimo numero
        </a>
      </div>
    </article>
  );
}
