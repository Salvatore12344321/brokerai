import { findCollaborationRate } from "@/app/actions/portfolio";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const rate = await findCollaborationRate(
    url.searchParams.get("compagnia")?.trim() ?? "",
    url.searchParams.get("prodotto")?.trim() ?? "",
    url.searchParams.get("intermediario")?.trim() ?? "",
  );
  if (!rate) return Response.json({ aliquotaRca: null, aliquotaAccessorie: null });
  return Response.json(rate);
}
