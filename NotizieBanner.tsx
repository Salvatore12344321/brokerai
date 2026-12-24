import { leggiUltimeNotizie } from "@/lib/notizie-motore";

export async function NotizieBanner() {
  const notizie = await leggiUltimeNotizie();
  if (notizie.length === 0) return null;
  const fascia = [...notizie, ...notizie];

  return (
    <div className="border-b border-[#14222e]/10 bg-[#14222e] text-[#f6f1e8]">
      <div className="flex items-stretch">
        <p className="hidden shrink-0 items-center bg-[#c45c26] px-4 text-xs font-semibold uppercase tracking-[0.16em] sm:flex">
          Notizie
        </p>
        <div className="notizie-scorrevoli min-w-0 flex-1 overflow-hidden py-2.5">
          <div className="notizie-pista flex w-max gap-10 px-4">
            {fascia.map((notizia, index) => (
              <a
                key={`${notizia.id}-${index}`}
                href={notizia.url}
                target="_blank"
                rel="noreferrer"
                className="flex max-w-[36rem] items-baseline gap-3 text-sm leading-5 hover:underline"
              >
                <span className="font-semibold">{notizia.titolo}</span>
                <span className="hidden text-[#e7d3c4] md:inline">{notizia.sommario}</span>
              </a>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function NotizieBannerSkeleton() {
  return <div className="h-10 border-b border-[#14222e]/10 bg-[#14222e]" aria-hidden="true" />;
}
