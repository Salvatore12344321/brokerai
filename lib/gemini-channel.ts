/** Modelli non più disponibili a nuovi account (API 404). */
const RITIRATI = new Set([
  "gemini-2.5-flash",
  "gemini-2.5-flash-lite",
  "gemini-2.0-flash",
  "gemini-2.0-flash-lite",
]);

/**
 * Default e fallback verificati con generateContent sulla chiave del progetto:
 * - gemini-3.5-flash-lite → 200
 * - gemini-3.8-flash → esiste (può rispondere 503 sotto carico)
 * - gemini-2.5-* / 2.0-* → 404 per nuovi utenti
 */
export const GEMINI_MODEL_DEFAULT = "gemini-3.5-flash-lite";
export const GEMINI_MODEL_FALLBACK = "gemini-3.8-flash";

export function geminiModels(preferred?: string) {
  const scritto = preferred?.trim() || "";
  const primo = !scritto || RITIRATI.has(scritto) ? GEMINI_MODEL_DEFAULT : scritto;
  return [primo, GEMINI_MODEL_FALLBACK].filter(
    (model, index, all) => Boolean(model) && all.indexOf(model) === index,
  );
}
