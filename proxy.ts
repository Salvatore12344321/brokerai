import { type NextRequest, NextResponse } from "next/server";
import { createClient } from "@/utils/supabase/middleware";
import { apiDocumentoBloccata, percorsoVetrinaConsentito } from "@/lib/vetrina";

function risorsaPubblica(pathname: string) {
  return /\.[a-z0-9]+$/i.test(pathname);
}

export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  if (pathname === "/api/cron/aggiorna-notizie") return NextResponse.next();
  const risposta = await createClient(request);
  if (risorsaPubblica(pathname) || pathname.startsWith("/_next/")) return risposta;

  if (apiDocumentoBloccata(pathname)) {
    return NextResponse.json(
      { ok: false, error: "In questa vetrina non si inseriscono documenti." },
      { status: 403 },
    );
  }
  if (pathname.startsWith("/api/") && !percorsoVetrinaConsentito(pathname)) {
    return NextResponse.json(
      { ok: false, error: "In questa vetrina questa funzione non è disponibile." },
      { status: 403 },
    );
  }
  if (!percorsoVetrinaConsentito(pathname)) {
    const url = request.nextUrl.clone();
    url.pathname = "/anagrafiche";
    url.search = "";
    return NextResponse.redirect(url);
  }
  return risposta;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
