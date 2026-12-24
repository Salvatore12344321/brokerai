/** Vetrina pubblica: accesso, registrazione e anagrafica. */
export function percorsoVetrinaConsentito(pathname: string) {
  if (
    pathname === "/" ||
    pathname === "/anagrafiche" ||
    pathname.startsWith("/anagrafiche/") ||
    pathname === "/registra" ||
    pathname === "/recupero" ||
    pathname === "/revisione" ||
    pathname.startsWith("/auth/")
  ) {
    return true;
  }
  if (
    pathname === "/api/rui-setup" ||
    pathname === "/api/rui-lookup" ||
    pathname === "/api/email-check" ||
    pathname === "/api/cron/aggiorna-notizie"
  ) {
    return true;
  }
  return false;
}

export function apiDocumentoBloccata(pathname: string) {
  return (
    pathname.startsWith("/api/archivia-documento") ||
    pathname.startsWith("/api/conferma-documento") ||
    pathname.startsWith("/api/parse-policy") ||
    pathname.startsWith("/api/leggi-fascicolo") ||
    pathname.startsWith("/api/documento/") ||
    pathname.startsWith("/api/fascicolo/") ||
    pathname.startsWith("/api/chiedi") ||
    pathname.startsWith("/api/provvigione-collaborazione")
  );
}
