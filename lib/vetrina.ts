/** Sito pubblico: vetrina, registrazione e sola anagrafica RUI. */
export const vetrinaPubblica = true;


export const EMAIL_CONTATTO =
  process.env.NEXT_PUBLIC_CONTATTO_EMAIL?.trim() || "salvatore.mangone1@gmail.com";

export const testoVetrina =
  "Le informazioni non vanno scritte a mano: BrokerAI le acquisisce dal registro RUI e, nel gestionale completo, direttamente dai documenti.";

export function hrefPrenotaAppuntamento() {
  const oggetto = encodeURIComponent("Prenotazione appuntamento BrokerAI");
  const corpo = encodeURIComponent(
    "Buongiorno, vorrei prenotare un appuntamento per vedere BrokerAI.",
  );
  return `mailto:${EMAIL_CONTATTO}?subject=${oggetto}&body=${corpo}`;
}

export function percorsoVetrinaConsentito(pathname: string) {
  if (
    pathname === "/" ||
    pathname === "/anagrafiche" ||
    pathname.startsWith("/anagrafiche/") ||
    pathname === "/registra" ||
    pathname === "/recupero" ||
    pathname.startsWith("/auth/") ||
    pathname === "/revisione" ||
    pathname.startsWith("/revisione/")
  ) {
    return true;
  }
  if (
    pathname === "/api/rui-setup" ||
    pathname === "/api/rui-lookup" ||
    pathname === "/api/email-check"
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
    pathname.startsWith("/api/chiedi")
  );
}
