import { saveAltro, saveIdentita, saveLibretto } from "@/app/actions/documenti";
import { savePortfolio } from "@/app/actions/portfolio";

export async function POST(request: Request) {
  const form = await request.formData();
  const tipo = String(form.get("tipo") ?? "polizza");
  const saved =
    tipo === "libretto"
      ? await saveLibretto(form)
      : tipo === "identita"
        ? await saveIdentita(form)
        : tipo === "altro"
          ? await saveAltro(form)
          : await savePortfolio(form);
  if (!saved.ok) {
    const code = "code" in saved && saved.code ? saved.code : "rifiutata";
    console.error("conferma-documento", code, saved.error);
  }
  return Response.json(saved, { status: saved.ok ? 200 : 422 });
}
