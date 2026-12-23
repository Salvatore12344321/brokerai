import { checkEmail } from "@/lib/email-address";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { email?: unknown } | null;
  const email = typeof body?.email === "string" ? body.email : "";
  const problem = await checkEmail(email);
  if (problem) return Response.json({ ok: false, reason: problem }, { status: problem === "verifica" ? 503 : 422 });
  return Response.json({ ok: true });
}
