import places from "@/lib/comuni-catastali.json";

const MONTHS: Record<string, number> = {
  A: 1,
  B: 2,
  C: 3,
  D: 4,
  E: 5,
  H: 6,
  L: 7,
  M: 8,
  P: 9,
  R: 10,
  S: 11,
  T: 12,
};

const PLACES = places as Record<string, string>;

export function birthFromFiscalCode(code: string, today = new Date()) {
  const fiscal = code.toUpperCase().replace(/\s+/g, "");
  if (!/^[A-Z]{6}\d{2}[A-EHLMPRST]\d{2}[A-Z]\d{3}[A-Z]$/.test(fiscal)) return null;
  const yearPart = Number(fiscal.slice(6, 8));
  const year = (yearPart > today.getFullYear() % 100 ? 1900 : 2000) + yearPart;
  const month = MONTHS[fiscal[8]];
  let day = Number(fiscal.slice(9, 11));
  if (day > 40) day -= 40;
  if (!month || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return {
    dataNascita: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
    comuneNascita: PLACES[fiscal.slice(11, 15)] ?? "",
  };
}
