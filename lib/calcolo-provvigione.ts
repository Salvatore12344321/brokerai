/** Calcolo quote provvigionali in euro da premio + aliquote. */

export type BaseCalcoloProvvigione = "premio_netto" | "premio_lordo";

export type InputCalcoloProvvigione = {
  auto: boolean;
  premioNetto: number;
  premioNettoRca: number;
  premioNettoAccessorie: number;
  premioLordo: number;
  base?: BaseCalcoloProvvigione | null;
  aliquotaAgenzia: number;
  aliquotaAgenziaAccessorie?: number | null;
  aliquotaCollaboratore?: number | null;
  aliquotaCollaboratoreAccessorie?: number | null;
};

export type EsitoCalcoloProvvigione = {
  base: BaseCalcoloProvvigione;
  baseRca: number;
  baseAccessorie: number;
  baseTotale: number;
  provvigioneAgenzia: number;
  provvigioneCollaboratore: number;
  /** Quota agenzia netta dopo eventuale valle (max 0). */
  margineAgenzia: number;
};

function round2(n: number) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function calcolaProvvigioniEuro(input: InputCalcoloProvvigione): EsitoCalcoloProvvigione {
  const base: BaseCalcoloProvvigione = input.base === "premio_lordo" ? "premio_lordo" : "premio_netto";
  const aliA = Number(input.aliquotaAgenzia) || 0;
  const aliAcc =
    input.aliquotaAgenziaAccessorie == null || !Number.isFinite(Number(input.aliquotaAgenziaAccessorie))
      ? aliA
      : Number(input.aliquotaAgenziaAccessorie) || 0;

  let baseRca: number;
  let baseAccessorie: number;
  if (base === "premio_lordo") {
    // Su lordo: ripartisci proporzionalmente ai netti se auto, altrimenti usa lordo intero.
    if (input.auto) {
      const netto = Math.max(0, Number(input.premioNettoRca) || 0) + Math.max(0, Number(input.premioNettoAccessorie) || 0);
      const lordo = Math.max(0, Number(input.premioLordo) || 0);
      if (netto > 0 && lordo > 0) {
        const shareRca = Math.max(0, Number(input.premioNettoRca) || 0) / netto;
        baseRca = round2(lordo * shareRca);
        baseAccessorie = round2(lordo - baseRca);
      } else {
        baseRca = lordo;
        baseAccessorie = 0;
      }
    } else {
      baseRca = Math.max(0, Number(input.premioLordo) || 0);
      baseAccessorie = 0;
    }
  } else if (input.auto) {
    baseRca = Math.max(0, Number(input.premioNettoRca) || 0);
    baseAccessorie = Math.max(0, Number(input.premioNettoAccessorie) || 0);
  } else {
    baseRca = Math.max(0, Number(input.premioNetto) || 0);
    baseAccessorie = 0;
  }

  const baseTotale = round2(baseRca + baseAccessorie);
  const provvigioneAgenzia = round2((baseRca * aliA + baseAccessorie * aliAcc) / 100);

  const aliV = input.aliquotaCollaboratore;
  let provvigioneCollaboratore = 0;
  if (aliV != null && Number.isFinite(Number(aliV))) {
    const aliVAcc =
      input.aliquotaCollaboratoreAccessorie == null || !Number.isFinite(Number(input.aliquotaCollaboratoreAccessorie))
        ? Number(aliV)
        : Number(input.aliquotaCollaboratoreAccessorie);
    provvigioneCollaboratore = round2((baseRca * Number(aliV) + baseAccessorie * aliVAcc) / 100);
  }

  return {
    base,
    baseRca,
    baseAccessorie,
    baseTotale,
    provvigioneAgenzia,
    provvigioneCollaboratore,
    margineAgenzia: round2(Math.max(0, provvigioneAgenzia - provvigioneCollaboratore)),
  };
}

export function formatEuroIt(value: number) {
  if (!Number.isFinite(value)) return "—";
  return value.toLocaleString("it-IT", { style: "currency", currency: "EUR" });
}
