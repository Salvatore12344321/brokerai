import type { DashboardStats } from "@/lib/dashboard";

function formatCount(value: number) {
  return String(Math.trunc(value));
}

function formatEuro(value: number) {
  const negative = value < 0;
  const [whole, cents] = Math.abs(value).toFixed(2).split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${negative ? "-" : ""}${grouped},${cents} €`;
}

export function StatGrid({ stats }: { stats: DashboardStats }) {
  const cards = [
    {
      label: "Polizze Attive",
      value: formatCount(stats.polizzeAttive),
      hint: "Polizze in stato attiva",
    },
    {
      label: "Totale Premi Incassati",
      value: formatEuro(stats.premiIncassati),
      hint: "Somma di quanto è entrato in cassa. Il pagamento diretto al fornitore a monte non entra. Con pagamento rateale conta solo la prima rata.",
    },
    {
      label: "Sinistri Aperti",
      value: formatCount(stats.sinistriAperti),
      hint: "Pratiche in stato aperto",
    },
    {
      label: "Provvigioni del mese",
      value: formatEuro(stats.provvigioniMese),
      hint: "Decorrenza nel mese, su RCA e garanzie accessorie",
    },
  ];

  return (
    <section aria-label="Riepilogo">
      <h2 className="sr-only">Riepilogo</h2>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map((card) => (
          <article
            key={card.label}
            className="rounded-2xl border border-[#14222e]/10 bg-white px-5 py-5 shadow-[0_1px_0_rgba(20,34,46,0.04)]"
          >
            <p className="text-sm font-medium text-[#5e584f]">{card.label}</p>
            <p className="mt-3 text-3xl font-semibold tabular-nums tracking-tight text-[#14222e]">
              {card.value}
            </p>
            <p className="mt-2 text-xs leading-5 text-[#6d655c]">{card.hint}</p>
          </article>
        ))}
      </div>
    </section>
  );
}

export function StatGridFallback() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-hidden="true">
      {Array.from({ length: 4 }, (_, index) => (
        <div key={index} className="h-32 rounded-2xl border border-[#14222e]/10 bg-white/70" />
      ))}
    </div>
  );
}
