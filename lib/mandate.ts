export type AgencySeat = {
  denominazione: string;
  indirizzo: string;
  cap: string;
  comune: string;
  provincia: string;
};

const ignored = new Set([
  "agenzia",
  "agenzie",
  "broker",
  "sas",
  "srl",
  "snc",
  "spa",
  "di",
  "del",
  "della",
  "dei",
  "delle",
  "via",
  "viale",
  "vle",
  "piazza",
  "pzza",
  "corso",
  "largo",
  "numero",
]);

export function foldPlace(value: string) {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function tokens(value: string) {
  return foldPlace(value)
    .split(" ")
    .filter((token) => token.length >= 4 && !ignored.has(token) && !/^\d+$/.test(token));
}

export function supplierFromDocument(denominazione: string, indirizzo: string) {
  return [denominazione.trim(), indirizzo.trim()].filter(Boolean).join(", ");
}

export function classifyPrintedAgency(
  seat: AgencySeat | null | undefined,
  denominazione: string,
  indirizzo: string,
): "mandato_diretto" | "altra_agenzia" | null {
  if (!seat) return null;
  const printed = `${denominazione} ${indirizzo}`.trim();
  if (!printed) return null;
  if (!seat.indirizzo.trim() && !seat.cap.trim() && !seat.comune.trim()) return null;

  const printedFold = foldPlace(printed);
  const streetHit = tokens(seat.indirizzo).filter((token) => token.length >= 5 && printedFold.includes(token));
  const nameHit = tokens(seat.denominazione).filter((token) => printedFold.includes(token));
  const cap = seat.cap.replace(/\D/g, "");
  const comune = foldPlace(seat.comune);
  const capHit = cap.length === 5 && printedFold.includes(cap);
  const comuneHit = comune.length >= 4 && printedFold.includes(comune);
  const addressMatch = streetHit.length > 0 || (capHit && comuneHit);
  const nameMatch = nameHit.length >= 2 || nameHit.some((token) => token.length >= 6);
  if (addressMatch || nameMatch) return "mandato_diretto";
  return "altra_agenzia";
}
