import { timingSafeEqual } from "node:crypto";
import { revalidatePath } from "next/cache";
import { eseguiAggiornamentoNotizie } from "@/lib/notizie-motore";

function segretoRicevuto(request: Request) {
  const autorizzazione = request.headers.get("authorization")?.trim() ?? "";
  const bearer = autorizzazione.match(/^Bearer\s+(.+)$/i);
  if (bearer?.[1]) return bearer[1].trim();
  return request.headers.get("x-cron-secret")?.trim() ?? "";
}

function segretoCorretto(ricevuto: string, atteso: string) {
  const a = Buffer.from(ricevuto);
  const b = Buffer.from(atteso);
  if (a.length === 0 || a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

async function aggiorna(request: Request) {
  const segreto = process.env.CRON_SECRET?.trim() ?? "";
  if (!segreto || !segretoCorretto(segretoRicevuto(request), segreto)) {
    console.error("notizie cron: chiamata rifiutata");
    return Response.json({ ok: false, error: "Non autorizzato" }, { status: 401 });
  }

  const esito = await eseguiAggiornamentoNotizie(segreto);
  if (!esito.ok) {
    console.error("notizie cron: aggiornamento non riuscito", esito.error);
    return Response.json(esito, { status: 502 });
  }

  if (esito.saltato) {
    console.log(`notizie cron: ${esito.saltato}`);
  } else {
    console.log(`notizie cron: aggiornamento riuscito, salvate ${esito.salvate}`);
    revalidatePath("/");
    revalidatePath("/anagrafiche");
    revalidatePath("/revisione");
  }
  return Response.json(esito, { status: 200 });
}

export async function GET(request: Request) {
  return aggiorna(request);
}

export async function POST(request: Request) {
  return aggiorna(request);
}
