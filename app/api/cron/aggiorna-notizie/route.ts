import { timingSafeEqual } from "node:crypto";
import { revalidatePath, revalidateTag } from "next/cache";
import { eseguiAggiornamentoNotizie, TAG_NOTIZIE_WEB } from "@/lib/notizie-motore";
import { leggiFontiPortale, TAG_FONTI_PORTALE } from "@/lib/portale-fonti";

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

  const fonti = await aggiornaFontiPortale();
  revalidateTag(TAG_NOTIZIE_WEB, { expire: 0 });
  const esito = await eseguiAggiornamentoNotizie(segreto);
  if (!esito.ok) {
    console.error("notizie cron: aggiornamento non riuscito", esito.error);
    if (fonti.ok) revalidatePath("/");
    return Response.json({ ...esito, fonti }, { status: 502 });
  }

  if (esito.saltato) {
    console.log(`notizie cron: ${esito.saltato}`);
  } else {
    console.log(`notizie cron: aggiornamento riuscito, salvate ${esito.salvate}`);
    revalidatePath("/anagrafiche");
    revalidatePath("/revisione");
  }
  if (fonti.ok || !esito.saltato) revalidatePath("/");
  return Response.json({ ...esito, fonti }, { status: 200 });
}

async function aggiornaFontiPortale() {
  try {
    revalidateTag(TAG_FONTI_PORTALE, { expire: 0 });
    const dati = await leggiFontiPortale();
    console.log(`fonti portale: IVASS ${dati.ivass.length}, ANIA ${dati.ania.length}`);
    return { ok: true as const, ivass: dati.ivass.length, ania: dati.ania.length };
  } catch (errore) {
    const messaggio = errore instanceof Error ? errore.message : "Aggiornamento IVASS e ANIA non riuscito.";
    console.error("fonti portale: aggiornamento non riuscito", messaggio);
    return { ok: false as const, error: messaggio };
  }
}

export async function GET(request: Request) {
  return aggiorna(request);
}

export async function POST(request: Request) {
  return aggiorna(request);
}
