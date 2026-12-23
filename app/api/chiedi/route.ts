import { askPolicy } from "@/app/actions/polizza-domanda";

export async function POST(request: Request) {
  let body: { polizzaId?: string; question?: string } = {};
  try {
    body = await request.json();
  } catch {
    return Response.json({ ok: false, error: "Domanda non valida." }, { status: 400 });
  }
  const result = await askPolicy(typeof body.polizzaId === "string" ? body.polizzaId : "", typeof body.question === "string" ? body.question : "");
  return Response.json(result, { status: result.ok ? 200 : 400 });
}
