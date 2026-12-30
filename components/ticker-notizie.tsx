"use client";

export type VoceTicker = {
  id: number;
  titolo: string;
  url: string;
};

export function TickerNotizie({ notizie }: { notizie: VoceTicker[] }) {
  const voci = notizie.length > 0 ? notizie : [{ id: 0, titolo: "Notizie assicurative in aggiornamento.", url: "" }];
  const giro = [...voci, ...voci];
  const durata = Math.max(42, voci.length * 7);

  return (
    <section className="ticker-notizie mt-6 overflow-hidden rounded-2xl border border-[#0a192f]/15 bg-white/80 px-4 py-3 text-left shadow-lg">
      <p className="text-[11px] font-semibold tracking-[0.16em] text-[#0a192f]">NOTIZIE ASSICURATIVE IN TEMPO REALE</p>
      <span className="mt-2 block h-0.5 w-12 rounded-full bg-[#c4a46a]" aria-hidden="true" />
      <div className="ticker-finestra relative mt-3 h-[60px] overflow-hidden">
        <ul className="ticker-pista flex h-full w-max items-center" style={{ animationDuration: `${durata}s` }}>
          {giro.map((voce, posizione) => {
            const copia = posizione >= voci.length;
            return (
              <li key={`${voce.id}-${posizione}`} aria-hidden={copia || undefined} className="flex h-full w-[280px] shrink-0 items-center border-r border-[#0a192f]/10 px-4">
                {voce.url ? (
                  <a
                    href={voce.url}
                    target="_blank"
                    rel="noreferrer"
                    tabIndex={copia ? -1 : undefined}
                    className="line-clamp-3 text-sm leading-5 text-[#0a192f] hover:underline"
                  >
                    {voce.titolo}
                  </a>
                ) : (
                  <span className="line-clamp-3 text-sm leading-5 text-[#0a192f]">{voce.titolo}</span>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
