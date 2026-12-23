export type SedeCard = {
  indirizzo: string;
  cap: string;
  comune: string;
  provincia: string;
};

export type AnagraficaCard = {
  denominazione: string;
  titolare: string;
  sezione: string;
  rui: string;
  natura: string;
  codiceFiscale: string;
  partitaIva: string;
  dataNascitaTitolare: string;
  indirizzo: string;
  cap: string;
  comune: string;
  provincia: string;
  sedi: SedeCard[];
  accesso?: string | null;
};

export function testoSede(sede: SedeCard) {
  const luogo = [sede.cap, sede.comune, sede.provincia].filter(Boolean).join(" ");
  return [sede.indirizzo, luogo].filter(Boolean).join(", ");
}

export type CollaboratoreCard = {
  id: string;
  denominazione: string;
  nome: string;
  cognome: string;
  rui: string;
  sezione: string;
  natura: string;
  codiceFiscale: string;
  partitaIva: string;
  dataNascita: string;
  email: string;
  indirizzo: string;
  cap: string;
  comune: string;
  provincia: string;
};

export type MandanteCard = {
  id: string;
  denominazione: string;
  tipo: "compagnia" | "agente" | "broker";
  rui: string;
  nome?: string;
  cognome?: string;
  ruiIntermediario?: string;
  individuale?: boolean;
  indirizzo?: string;
  cap?: string;
  comune?: string;
  provincia?: string;
};

export type AnagraficheData = {
  agenzia: AnagraficaCard | null;
  mandanti: MandanteCard[];
  collaborazioni: MandanteCard[];
  collaboratori: CollaboratoreCard[];
  notice: string | null;
};

const sezioneLabel: Record<string, string> = {
  A: "Agenti",
  B: "Broker",
  C: "Produttori",
  D: "Banche e intermediari finanziari",
  E: "Collaboratori",
};

export function sezioneTesto(sezione: string) {
  const code = sezione.trim().toUpperCase();
  return sezioneLabel[code] ? `${code} · ${sezioneLabel[code]}` : code;
}
