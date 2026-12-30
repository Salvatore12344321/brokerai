import { indirizzoUltimoBroker } from "@/lib/portale-fonti";
import { RIVISTE_PORTALE_VISIBILI } from "@/lib/portale-visibilita";

export async function GET() {
  if (!RIVISTE_PORTALE_VISIBILI) {
    return new Response("Rivista non disponibile.", { status: 404 });
  }

  const indirizzo = await indirizzoUltimoBroker();
  const risposta = await fetch(indirizzo, {
    headers: {
      Accept: "application/pdf",
      "User-Agent": "BrokerAI/1.0 (portale informativo)",
    },
    signal: AbortSignal.timeout(60_000),
    cache: "no-store",
  });

  if (!risposta.ok) {
    return new Response("Ultimo numero non disponibile.", { status: 502 });
  }

  const pdf = await risposta.arrayBuffer();
  return new Response(pdf, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": 'inline; filename="Broker.pdf"',
      "Cache-Control": "public, max-age=86400",
    },
  });
}
