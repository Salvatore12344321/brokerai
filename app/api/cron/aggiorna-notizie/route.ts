import { revalidatePath } from "next/cache";
import { eseguiAggiornamentoNotizie } from "@/lib/notizie-motore";

export async function GET(request: Request) {
  const segreto = process.env.CRON_SECRET;
  const autorizzazione = request.headers.get("authorization");
  if (!segreto || autorizzazione !== `Bearer ${segreto}`) {
    return Response.json({ ok: false, error: "Non autorizzato" }, { status: 401 });
  }

  const esito = await eseguiAggiornamentoNotizie(segreto);
  if (esito.ok && !esito.saltato) {
    revalidatePath("/");
    revalidatePath("/anagrafiche");
    revalidatePath("/revisione");
  }
  return Response.json(esito, { status: esito.ok ? 200 : 502 });
}
