import { saveAltro, saveIdentita, saveLibretto } from "@/app/actions/documenti";
import { findAcquisitionMemory, lookupAgencyCodes, savePortfolio } from "@/app/actions/portfolio";
import type { IntakeResult } from "@/lib/document-intake";
import { isAutoBranch, isSedeDiretta, MODALITA_PAGAMENTO, parseItalianNumber, type PolicyDraft } from "@/lib/policy";

const MODALITA = new Set<string>(MODALITA_PAGAMENTO.map((item) => item.value));

export async function archiveIntake(
  file: File,
  intake: IntakeResult,
  rates?: { rca?: string; accessorie?: string },
) {
  if (intake.tipo === "polizza") return archivePolicy(file, intake.draft, rates);
  if (intake.tipo === "mandato") {
    return { ok: false as const, error: "Lo schema provvigioni va importato a mano sulla compagnia." };
  }
  const form = new FormData();
  form.set("file", file);
  if (intake.tipo === "libretto") {
    const vehicle = intake.libretto;
    if (!vehicle.targa.trim() || !(vehicle.intestatario.nome.trim() || vehicle.intestatario.cognome.trim())) {
      return {
        ok: false as const,
        error: "Mancano targa o intestatario. Il libretto va confermato a mano.",
        manuale: "revisione" as const,
      };
    }
    form.set("targa", vehicle.targa);
    form.set("marca", vehicle.marca);
    form.set("modello", vehicle.modello);
    form.set("cilindrata", vehicle.cilindrata);
    form.set("potenzaKw", vehicle.potenzaKw);
    form.set("dataImmatricolazione", vehicle.dataImmatricolazione);
    form.set("proprietarioCognome", vehicle.intestatario.cognome);
    form.set("proprietarioNome", vehicle.intestatario.nome);
    form.set("proprietarioCodiceFiscale", vehicle.intestatario.codiceFiscale);
    form.set("proprietarioIndirizzo", vehicle.intestatario.indirizzo);
    if (vehicle.cointestatario) {
      form.set("secondoCognome", vehicle.cointestatario.cognome);
      form.set("secondoNome", vehicle.cointestatario.nome);
      form.set("secondoCodiceFiscale", vehicle.cointestatario.codiceFiscale);
    }
    return saveLibretto(form);
  }
  if (intake.tipo === "identita") {
    const identity = intake.identita;
    if (!identity.nome.trim() && !identity.cognome.trim()) {
      return {
        ok: false as const,
        error: "Mancano nome o cognome. Il documento d'identità va confermato a mano.",
        manuale: "revisione" as const,
      };
    }
    form.set("identitaCognome", identity.cognome);
    form.set("identitaNome", identity.nome);
    form.set("identitaCodiceFiscale", identity.codiceFiscale);
    form.set("identitaIndirizzo", identity.residenza);
    form.set("dataNascita", identity.dataNascita);
    form.set("comuneNascita", identity.comuneNascita);
    form.set("numeroDocumento", identity.numeroDocumento);
    form.set("scadenzaDocumento", identity.scadenzaDocumento);
    form.set("tipoDocumento", identity.tipoDocumento);
    return saveIdentita(form);
  }
  const other = intake.altro;
  if (!other || (!other.nome.trim() && !other.cognome.trim() && !other.codiceFiscale.trim())) {
    return {
      ok: false as const,
      error: "Manca il cliente a cui archiviare il documento. Va confermato a mano.",
      manuale: "revisione" as const,
    };
  }
  if (other.archivio === "stato_famiglia" && !other.secondo) {
    return {
      ok: false as const,
      error: "Manca la seconda persona dello stato di famiglia. Va confermato a mano.",
      manuale: "revisione" as const,
    };
  }
  form.set("altroCognome", other.cognome);
  form.set("altroNome", other.nome);
  form.set("altroCodiceFiscale", other.codiceFiscale);
  form.set("archivio", other.archivio);
  if (other.secondo) {
    form.set("famigliaCognome", other.secondo.cognome);
    form.set("famigliaNome", other.secondo.nome);
    form.set("famigliaCodiceFiscale", other.secondo.codiceFiscale);
  }
  return saveAltro(form);
}

async function archivePolicy(file: File, draft: PolicyDraft, rates?: { rca?: string; accessorie?: string }) {
  const memory = await findAcquisitionMemory(draft.compagnia, draft.prodotto, {
    tipoVeicolo: draft.tipoVeicolo,
    ramo: draft.ramo,
  });
  const ramo = draft.ramo || memory.ramo || "";
  const auto = isAutoBranch(ramo);
  const indicata = parseItalianNumber(rates?.rca ?? "");
  const indicataAccessorie = parseItalianNumber(rates?.accessorie ?? "") ?? indicata;
  const aliquotaRca = memory.aliquotaRca ?? indicata;
  const aliquotaAccessorie = memory.aliquotaAccessorie ?? memory.aliquotaRca ?? indicataAccessorie;
  if (aliquotaRca === null || (auto && aliquotaAccessorie === null)) {
    return {
      ok: false as const,
      error: "Aliquota non memorizzata. Indicala per archiviare la polizza: verrà ricordata.",
      manuale: "aliquota" as const,
      auto,
    };
  }
  const codes = await lookupAgencyCodes(draft.compagnia, draft.codiceAgenzia, draft.codiceSubagenzia);
  const sede = isSedeDiretta(draft.codiceSubagenzia);
  const sub = codes.subagenzia?.known ? codes.subagenzia : null;
  if (!sede && draft.codiceSubagenzia && !sub?.collaboratoreId && !sub?.collaboratoreReteId && !sub?.denominazione) {
    return { ok: false as const, error: "Il codice subagenzia non è ancora abbinato a un collaboratore.", manuale: "subagente" as const };
  }
  const canaleGrezzo = codes.agenzia?.known ? codes.agenzia.canale || "" : draft.codiceAgenzia ? "mandato_diretto" : "";
  const fornitoreAssociato = String(codes.agenzia?.denominazione || "").trim();
  const fornitoreUtile =
    fornitoreAssociato && !/^\d{2,6}$/.test(fornitoreAssociato) && /[A-Za-zÀ-ÿ]/.test(fornitoreAssociato)
      ? fornitoreAssociato
      : "";
  // Senza denominazione intermediario non creare collaborazioni fantasma dal solo codice agenzia.
  const canale =
    canaleGrezzo && canaleGrezzo !== "mandato_diretto" && !fornitoreUtile ? "mandato_diretto" : canaleGrezzo;
  const modalita = MODALITA.has(draft.modalitaPagamento) ? draft.modalitaPagamento : "";
  const incassa = /^\d{4}-\d{2}-\d{2}$/.test(draft.dataIncasso) && modalita !== "rateale";
  if (!sede && sub?.collaboratoreId && !sub.luogoIncasso) {
    return { ok: false as const, error: "Manca il luogo di incasso del collaboratore. La polizza va confermata a mano." };
  }
  const form = new FormData();
  form.set("file", file);
  form.set("compagnia", draft.compagnia);
  form.set("ramo", ramo);
  form.set("prodotto", draft.prodotto);
  form.set("tipoVeicolo", draft.tipoVeicolo || "");
  form.set("targa", draft.targa);
  form.set("numeroPolizza", draft.numeroPolizza);
  form.set("contraente", draft.contraente);
  form.set("codiceFiscale", draft.codiceFiscale);
  form.set("frazionamento", draft.frazionamento);
  form.set("decorrenza", draft.decorrenza);
  form.set("prossimaScadenza", draft.prossimaScadenza);
  form.set("scadenza", draft.scadenza);
  form.set("premioNetto", String(draft.premioNetto));
  form.set("premioNettoRca", String(draft.premioNettoRca || draft.premioNetto));
  form.set("premioNettoAccessorie", String(draft.premioNettoAccessorie));
  form.set("imposte", String(draft.imposte));
  form.set("contributoSsn", String(draft.contributoSsn));
  form.set("premioLordo", String(draft.premioLordo));
  form.set("canale", canale);
  form.set("codiceRamo", draft.codiceRamo || memory.codiceRamo || "");
  form.set("codiceAgenzia", draft.codiceAgenzia);
  form.set("codiceSubagenzia", draft.codiceSubagenzia);
  form.set("codiceModelloCga", draft.codiceModelloCga);
  form.set("decorrenzaOriginaria", draft.decorrenzaOriginaria);
  form.set("note", draft.note);
  form.set("fornitoreMonte", canale === "mandato_diretto" ? draft.compagnia : fornitoreUtile);
  if (auto) {
    form.set("aliquotaRca", String(aliquotaRca));
    form.set("aliquotaAccessorie", String(aliquotaAccessorie));
  } else {
    form.set("aliquota", String(aliquotaRca));
  }
  form.set("incassata", incassa ? "1" : "0");
  form.set("dataIncasso", incassa ? draft.dataIncasso : "");
  form.set("modalita", incassa ? modalita : "");
  form.set("modalitaPrimaRata", "");
  form.set("importoPrimaRata", "");
  form.set("importoQuietanza", draft.importoRata ? String(draft.importoRata) : "");
  form.set("confermaDuplicato", "0");
  form.set("diCollaboratore", !sede && sub ? "1" : "0");
  form.set("collaboratoreId", !sede && sub?.collaboratoreId ? sub.collaboratoreId : "");
  form.set("collaboratoreReteId", !sede && sub?.collaboratoreReteId ? sub.collaboratoreReteId : "");
  form.set("produttoreEsterno", !sede && sub?.denominazione ? sub.denominazione : "");
  form.set("luogoIncasso", !sede && sub?.collaboratoreId ? sub.luogoIncasso || "" : "");
  return savePortfolio(form);
}
