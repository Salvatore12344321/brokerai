"use client";

import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import {
  findAcquisitionMemory,
  listProduttori,
  lookupAgencyCodes,
  rememberRamo,
  savePortfolio,
  type AgencyCodes,
  type ProducerOption,
} from "@/app/actions/portfolio";
import {
  CANALI_MONTE,
  FRAZIONAMENTI,
  MODALITA_PAGAMENTO,
  MODALITA_PRIMA_RATA,
  decodeUnipolNumber,
  formatItalianNumber,
  formatPercent,
  officialBranchLabel,
  RAMI_UFFICIALI,
  isAutoBranch,
  isSedeDiretta,
  parseItalianNumber,
  romeToday,
  type PolicyDraft,
} from "@/lib/policy";
import { playCriticalAlarm, playWarningTone } from "@/lib/warning-sound";
import { classifyPrintedAgency, supplierFromDocument, type AgencySeat } from "@/lib/mandate";

const guarded = [
  { key: "compagnia", label: "Compagnia", kind: "text" },
  { key: "prodotto", label: "Prodotto", kind: "text" },
  { key: "ramo", label: "Ramo", kind: "text" },
  { key: "tipoVeicolo", label: "Tipo veicolo (RCA)", kind: "text" },
  { key: "targa", label: "Targa", kind: "text" },
  { key: "numeroPolizza", label: "Numero Polizza", kind: "text" },
  { key: "contraente", label: "Contraente", kind: "text" },
  { key: "codiceFiscale", label: "C.F./P.IVA", kind: "text" },
  { key: "decorrenza", label: "Decorrenza", kind: "date" },
  { key: "prossimaScadenza", label: "Prossima Scadenza Rata", kind: "date" },
  { key: "scadenza", label: "Scadenza Annuale", kind: "date" },
  { key: "premioNetto", label: "Premio Netto Totale", kind: "money" },
  { key: "premioNettoRca", label: "Premio Netto RCA", kind: "money" },
  { key: "premioNettoAccessorie", label: "Premio Netto Garanzie Aggiuntive", kind: "money" },
  { key: "imposte", label: "Imposte", kind: "money" },
  { key: "contributoSsn", label: "Contributo SSN", kind: "money" },
  { key: "premioLordo", label: "Premio Lordo Totale", kind: "money" },
] as const;

type FieldKey = (typeof guarded)[number]["key"];
type FieldKind = (typeof guarded)[number]["kind"];
type Values = Record<FieldKey, string> & {
  frazionamento: string;
  canale: string;
};
type RateKey = "aliquotaRca" | "aliquotaAccessorie";

type PendingEdit = {
  key: FieldKey | RateKey | "frazionamento" | "canale";
  label: string;
  previous: string;
  next: string;
  rawNext: string;
  ramoDefault: boolean;
  prodotto: string;
};

export function PolicyReview({
  file,
  previewUrl,
  draft,
  sede,
  onCancel,
  onSaved,
}: {
  file: File;
  previewUrl: string;
  draft: PolicyDraft;
  sede?: AgencySeat | null;
  onCancel: () => void;
  onSaved: (message: string) => void;
}) {
  const recognized = classifyPrintedAgency(sede, draft.agenziaEmittente, draft.indirizzoAgenzia);
  const printedSupplier = supplierFromDocument(draft.agenziaEmittente, draft.indirizzoAgenzia);
  const initial = valuesFromDraft(draft);
  if (recognized) initial.canale = recognized;
  else if (draft.codiceAgenzia && !initial.canale) initial.canale = "mandato_diretto";
  const [values, setValues] = useState<Values>(initial);
  const [drafts, setDrafts] = useState<Values>(initial);
  const [rates, setRates] = useState({ aliquotaRca: "", aliquotaAccessorie: "" });
  const [rateDrafts, setRateDrafts] = useState({ aliquotaRca: "", aliquotaAccessorie: "" });
  const [fromMemory, setFromMemory] = useState(false);
  const [rememberedRamo, setRememberedRamo] = useState<string | null>(null);
  const [producers, setProducers] = useState<ProducerOption[]>([]);
  const extractedPayment = MODALITA_PAGAMENTO.some((item) => item.value === draft.modalitaPagamento)
    ? draft.modalitaPagamento
    : "";
  const [incassare, setIncassare] = useState(extractedPayment ? "si" : "no");
  const dataDocumento = useRef(/^\d{4}-\d{2}-\d{2}$/.test(draft.dataIncasso) ? draft.dataIncasso : "");
  const [dataIncasso, setDataIncasso] = useState(dataDocumento.current);
  const [modalita, setModalita] = useState(extractedPayment);
  const [modalitaPrimaRata, setModalitaPrimaRata] = useState("pagamento_diretto");
  const [importoPrimaRata, setImportoPrimaRata] = useState(draft.importoRata ? formatItalianNumber(draft.importoRata) : "");
  const [totaleRata, setTotaleRata] = useState(draft.importoRata ? formatItalianNumber(draft.importoRata) : "");
  const [codiceRamo, setCodiceRamo] = useState("");
  const [codiceAgenzia, setCodiceAgenzia] = useState(draft.codiceAgenzia);
  const [codiceSubagenzia, setCodiceSubagenzia] = useState(draft.codiceSubagenzia);
  const [codiceModelloCga, setCodiceModelloCga] = useState(draft.codiceModelloCga);
  const [decorrenzaOriginaria, setDecorrenzaOriginaria] = useState(draft.decorrenzaOriginaria);
  const [produttoreEsterno, setProduttoreEsterno] = useState("");
  const [fornitoreTerzo, setFornitoreTerzo] = useState(recognized === "altra_agenzia" ? printedSupplier : "");
  const [note, setNote] = useState(draft.note);
  const [codes, setCodes] = useState<AgencyCodes>({ agenzia: null, subagenzia: null, fornitoriNoti: [], nominativiNoti: [], legami: [] });
  const [diCollaboratore, setDiCollaboratore] = useState(false);
  const [collaboratoreId, setCollaboratoreId] = useState("");
  const [luogoIncasso, setLuogoIncasso] = useState("");
  const [pending, setPending] = useState<PendingEdit | null>(null);
  const [duplicate, setDuplicate] = useState<{ code: "duplicate_open" | "duplicate_paid"; error: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ramoSource = useRef<"empty" | "memory" | "document">(draft.ramo ? "document" : "empty");
  const blockSave = useRef(false);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const duplicateRef = useRef<HTMLButtonElement>(null);
  const canaleManual = useRef(false);
  const collaboratoreManual = useRef(false);
  const lastCode = useRef("");
  const pendingSub = useRef<{
    code: string;
    collaboratoreId: string | null;
    collaboratoreReteId: string | null;
    denominazione: string | null;
    luogoIncasso: string | null;
  } | null>(null);

  function applyPendingSub() {
    const pending = pendingSub.current;
    if (!pending || pending.code !== codiceSubagenzia || collaboratoreManual.current || isSedeDiretta(codiceSubagenzia)) return;
    setDiCollaboratore(true);
    if (pending.collaboratoreId) {
      setCollaboratoreId(pending.collaboratoreId);
      setProduttoreEsterno("");
      setLuogoIncasso(pending.luogoIncasso === "mandante" || pending.luogoIncasso === "collaboratore" ? pending.luogoIncasso : "agenzia");
      return;
    }
    const reteId = pending.collaboratoreReteId ? `rete:${pending.collaboratoreReteId}` : "";
    const byId = reteId ? producers.find((item) => item.id === reteId) : undefined;
    const wanted = pending.denominazione?.trim().toLowerCase() ?? "";
    const byName = wanted
      ? producers.find((item) => item.nominativo?.trim().toLowerCase() === wanted)
      : undefined;
    const match = byId ?? byName;
    if (match) {
      setCollaboratoreId(match.id);
      setProduttoreEsterno("");
      if (!match.id.startsWith("rete:")) {
        setLuogoIncasso(pending.luogoIncasso === "mandante" || pending.luogoIncasso === "collaboratore" ? pending.luogoIncasso : "agenzia");
      }
      return;
    }
    if (pending.denominazione) {
      setCollaboratoreId("");
      setProduttoreEsterno(pending.denominazione);
    }
  }

  useEffect(() => {
    void listProduttori().then(setProducers);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void findAcquisitionMemory(values.compagnia, values.prodotto, {
      tipoVeicolo: values.tipoVeicolo,
      ramo: values.ramo,
    }).then((result) => {
      if (cancelled) return;
      setRememberedRamo(result.ramo);
      if (result.ramo && (ramoSource.current === "empty" || ramoSource.current === "memory")) {
        ramoSource.current = "memory";
        setValues((current) => ({ ...current, ramo: result.ramo as string }));
        setDrafts((current) => ({ ...current, ramo: result.ramo as string }));
      }
      if (result.codiceRamo) {
        const label = officialBranchLabel(result.codiceRamo);
        if (label) setCodiceRamo((current) => current || label);
      }
      if (result.aliquotaRca !== null && result.aliquotaAccessorie !== null) {
        const next = {
          aliquotaRca: formatPercent(result.aliquotaRca),
          aliquotaAccessorie: formatPercent(result.aliquotaAccessorie),
        };
        setRates(next);
        setRateDrafts(next);
        setFromMemory(true);
        return;
      }
      setFromMemory(false);
    });
    return () => {
      cancelled = true;
    };
  }, [values.compagnia, values.prodotto, values.tipoVeicolo, values.ramo]);

  useEffect(() => {
    if (incassare !== "si" || dataIncasso) return;
    setDataIncasso(dataDocumento.current || romeToday());
  }, [incassare, dataIncasso]);

  useEffect(() => {
    const decoded = decodeUnipolNumber(values.compagnia, values.numeroPolizza);
    if (!decoded) return;
    setValues((current) => ({
      ...current,
      numeroPolizza: decoded.numeroPolizza,
      ramo: decoded.ramo || current.ramo,
      prodotto: decoded.prodotto || current.prodotto,
    }));
    setDrafts((current) => ({
      ...current,
      numeroPolizza: decoded.numeroPolizza,
      ramo: decoded.ramo || current.ramo,
      prodotto: decoded.prodotto || current.prodotto,
    }));
    setNote(decoded.note);
    if (decoded.ramo) ramoSource.current = "document";
  }, [values.compagnia, values.numeroPolizza]);

  useEffect(() => {
    const codeKey = `${values.compagnia}|${codiceAgenzia}|${codiceSubagenzia}`;
    if (lastCode.current !== codeKey) {
      lastCode.current = codeKey;
      canaleManual.current = false;
      collaboratoreManual.current = false;
      pendingSub.current = null;
      setDiCollaboratore(false);
      setCollaboratoreId("");
      setProduttoreEsterno("");
      setLuogoIncasso("");
      if (!recognized && codiceAgenzia) {
        setValues((current) => ({ ...current, canale: "mandato_diretto" }));
        setDrafts((current) => ({ ...current, canale: "mandato_diretto" }));
        setFornitoreTerzo("");
      }
      if (recognized) {
        setValues((current) => ({ ...current, canale: recognized }));
        setDrafts((current) => ({ ...current, canale: recognized }));
        setFornitoreTerzo(recognized === "mandato_diretto" ? "" : printedSupplier);
      }
    }
    let cancelled = false;
    void lookupAgencyCodes(values.compagnia, codiceAgenzia, codiceSubagenzia).then((result) => {
      if (cancelled) return;
      setCodes(result);
      if (!canaleManual.current && recognized) {
        setValues((current) => ({ ...current, canale: recognized }));
        setDrafts((current) => ({ ...current, canale: recognized }));
        setFornitoreTerzo(recognized === "mandato_diretto" ? "" : printedSupplier);
      } else if (!canaleManual.current && codiceAgenzia) {
        const remembered = result.agenzia?.known ? result.agenzia.canale : null;
        const canale = remembered || "mandato_diretto";
        setValues((current) => ({ ...current, canale }));
        setDrafts((current) => ({ ...current, canale }));
        setFornitoreTerzo(canale === "mandato_diretto" ? "" : result.agenzia?.denominazione ?? "");
      }
      if (isSedeDiretta(codiceSubagenzia)) {
        pendingSub.current = null;
        setDiCollaboratore(false);
        setCollaboratoreId("");
        setLuogoIncasso("");
        setProduttoreEsterno("");
        return;
      }
      if (result.subagenzia?.known) {
        pendingSub.current = {
          code: codiceSubagenzia,
          collaboratoreId: result.subagenzia.collaboratoreId,
          collaboratoreReteId: result.subagenzia.collaboratoreReteId,
          denominazione: result.subagenzia.denominazione,
          luogoIncasso: result.subagenzia.luogoIncasso,
        };
        if (!collaboratoreManual.current) applyPendingSub();
        return;
      }
      pendingSub.current = null;
      if (codiceSubagenzia) setDiCollaboratore(true);
    });
    return () => {
      cancelled = true;
    };
  }, [values.compagnia, codiceAgenzia, codiceSubagenzia, recognized, printedSupplier]);

  useEffect(() => {
    applyPendingSub();
  }, [producers, codiceSubagenzia]);

  useEffect(() => {
    if (!pending) return;
    confirmRef.current?.focus();
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") cancelEdit();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pending]);

  useEffect(() => {
    if (!duplicate) return;
    duplicateRef.current?.focus();
  }, [duplicate]);

  function requestEdit(edit: PendingEdit) {
    blockSave.current = true;
    setPending(edit);
    playWarningTone();
  }

  function commitField(key: FieldKey, raw: string) {
    const field = guarded.find((item) => item.key === key)!;
    const next = raw.trim();
    const previous = values[key];
    if (sameValue(previous, next, field.kind)) {
      setDrafts((current) => ({ ...current, [key]: previous }));
      return;
    }
    if (key === "ramo" && values.prodotto.trim() && rememberedRamo && !sameValue(rememberedRamo, next, "text")) {
      requestEdit({
        key,
        label: field.label,
        previous: rememberedRamo,
        next,
        rawNext: next,
        ramoDefault: true,
        prodotto: values.prodotto,
      });
      return;
    }
    if (previous.trim() !== "") {
      requestEdit({
        key,
        label: field.label,
        previous: displayValue(previous, field.kind),
        next: displayValue(next, field.kind),
        rawNext: next,
        ramoDefault: false,
        prodotto: values.prodotto,
      });
      return;
    }
    if (key === "ramo") ramoSource.current = next ? "document" : "empty";
    setValues((current) => ({ ...current, [key]: next }));
    setDrafts((current) => ({ ...current, [key]: next }));
  }

  function commitChoice(key: "frazionamento" | "canale", raw: string, label: string) {
    const next = raw.trim();
    const previous = values[key];
    if (previous === next) return;
    if (key === "canale") canaleManual.current = true;
    if (previous.trim() !== "") {
      requestEdit({
        key,
        label,
        previous: choiceLabel(key, previous),
        next: choiceLabel(key, next),
        rawNext: next,
        ramoDefault: false,
        prodotto: values.prodotto,
      });
      return;
    }
    setValues((current) => ({ ...current, [key]: next }));
    setDrafts((current) => ({ ...current, [key]: next }));
  }

  function commitRate(key: RateKey, raw: string, label: string) {
    const next = raw.trim();
    if (sameValue(rates[key], next, "money")) {
      setRateDrafts((current) => ({ ...current, [key]: rates[key] }));
      return;
    }
    if (rates[key].trim() !== "") {
      requestEdit({
        key,
        label,
        previous: rates[key],
        next,
        rawNext: next,
        ramoDefault: false,
        prodotto: values.prodotto,
      });
      return;
    }
    setFromMemory(false);
    setRates((current) => ({ ...current, [key]: next }));
    setRateDrafts((current) => ({ ...current, [key]: next }));
  }

  async function confirmEdit() {
    if (!pending) return;
    if (pending.ramoDefault) {
      const saved = await rememberRamo(pending.prodotto, pending.rawNext, codiceRamo.trim());
      if (!saved.ok && saved.code !== "auth") setError(saved.error);
      setRememberedRamo(pending.rawNext);
      ramoSource.current = "memory";
    }
    if (pending.key === "aliquotaRca" || pending.key === "aliquotaAccessorie") {
      setFromMemory(false);
      setRates((current) => ({ ...current, [pending.key]: pending.rawNext }));
      setRateDrafts((current) => ({ ...current, [pending.key]: pending.rawNext }));
    } else {
      if (pending.key === "ramo" && !pending.ramoDefault) ramoSource.current = "document";
      setValues((current) => ({ ...current, [pending.key]: pending.rawNext }));
      setDrafts((current) => ({ ...current, [pending.key]: pending.rawNext }));
    }
    blockSave.current = false;
    setPending(null);
  }

  function cancelEdit() {
    if (!pending) return;
    if (pending.key === "aliquotaRca" || pending.key === "aliquotaAccessorie") {
      const key = pending.key;
      setRateDrafts((current) => ({ ...current, [key]: rates[key] }));
    } else {
      const key = pending.key;
      setDrafts((current) => ({ ...current, [key]: values[key] }));
    }
    blockSave.current = false;
    setPending(null);
  }

  function chooseCanale(next: string) {
    canaleManual.current = true;
    setValues((current) => ({ ...current, canale: next }));
    setDrafts((current) => ({ ...current, canale: next }));
    setFornitoreTerzo("");
  }

  function chooseIncasso(value: string) {
    setIncassare(value);
    if (value === "si" && !dataIncasso) setDataIncasso(dataDocumento.current || romeToday());
    if (value !== "si") {
      setModalita("");
      setModalitaPrimaRata("");
    }
  }

  function chooseCollaboratore(id: string) {
    collaboratoreManual.current = true;
    setCollaboratoreId(id);
    if (id) setProduttoreEsterno("");
    setDiCollaboratore(Boolean(id) || Boolean(produttoreEsterno.trim()));
    if (id.startsWith("rete:")) {
      setLuogoIncasso("");
      return;
    }
    if (id && !luogoIncasso) setLuogoIncasso("agenzia");
  }

  function chooseNominativo(value: string) {
    collaboratoreManual.current = true;
    setProduttoreEsterno(value);
    if (value.trim()) setCollaboratoreId("");
    setDiCollaboratore(Boolean(value.trim()) || Boolean(collaboratoreId));
  }

  async function onSave(force = false) {
    if (blockSave.current || pending || saving) return;
    const nextValues = { ...values };

    for (const field of guarded) {
      const next = drafts[field.key].trim();
      if (sameValue(values[field.key], next, field.kind)) continue;
      if (field.key === "ramo" && nextValues.prodotto.trim() && rememberedRamo && !sameValue(rememberedRamo, next, "text")) {
        requestEdit({
          key: field.key,
          label: field.label,
          previous: rememberedRamo,
          next,
          rawNext: next,
          ramoDefault: true,
          prodotto: nextValues.prodotto,
        });
        return;
      }
      if (values[field.key].trim() !== "") {
        requestEdit({
          key: field.key,
          label: field.label,
          previous: displayValue(values[field.key], field.kind),
          next: displayValue(next, field.kind),
          rawNext: next,
          ramoDefault: false,
          prodotto: nextValues.prodotto,
        });
        return;
      }
      nextValues[field.key] = next;
    }

    const nextRates = { ...rates };
    for (const key of ["aliquotaRca", "aliquotaAccessorie"] as const) {
      const next = rateDrafts[key].trim();
      if (!sameValue(rates[key], next, "money") && rates[key].trim() !== "") {
        requestEdit({
          key,
          label: key === "aliquotaRca" ? "Aliquota Provvigione RCA (%)" : "Aliquota Provvigione Accessorie (%)",
          previous: rates[key],
          next,
          rawNext: next,
          ramoDefault: false,
          prodotto: nextValues.prodotto,
        });
        return;
      }
      nextRates[key] = next || rates[key];
    }

    const auto = isAutoBranch(nextValues.ramo);
    if (auto ? !nextRates.aliquotaRca || !nextRates.aliquotaAccessorie : !nextRates.aliquotaRca) {
      setError(
        auto
          ? "Indica le due aliquote: per questa compagnia e prodotto non sono ancora memorizzate."
          : "Indica l'aliquota: per questa compagnia e prodotto non è ancora memorizzata.",
      );
      return;
    }
    if (incassare !== "si" && incassare !== "no") {
      setError("Indica se incassare la polizza.");
      return;
    }
    if (incassare === "si" && (!dataIncasso || !modalita)) {
      setError("Per incassare la polizza servono la data e la modalità di pagamento.");
      return;
    }
    if (incassare === "si" && modalita === "rateale") {
      const rata = parseItalianNumber(importoPrimaRata);
      if (!modalitaPrimaRata || rata === null || rata <= 0) {
        setError("Per il pagamento rateale indica la modalità e l'importo della prima rata.");
        return;
      }
    }
    const sedeDiretta = isSedeDiretta(codiceSubagenzia);
    const rete = producers.find((item) => item.id === collaboratoreId && item.kind === "rete");
    const collaboratoreProfilo = rete ? "" : collaboratoreId;
    const nominativoCollaboratore = rete ? produttoreEsterno.trim() || rete.nominativo || "" : produttoreEsterno.trim();
    if (!sedeDiretta && codiceSubagenzia && !collaboratoreProfilo && !nominativoCollaboratore) {
      setError(`Assegna il codice subagenzia ${codiceSubagenzia} a un collaboratore.`);
      return;
    }
    if (!sedeDiretta && !codiceSubagenzia && diCollaboratore && !collaboratoreProfilo && !nominativoCollaboratore) {
      setError("Scegli un collaboratore oppure indica il nominativo.");
      return;
    }
    if (!sedeDiretta && collaboratoreProfilo && !luogoIncasso) {
      setError("Indica se il premio è stato incassato in agenzia o dal collaboratore.");
      return;
    }
    if (!nextValues.frazionamento) {
      setError("Scegli il frazionamento.");
      return;
    }

    setValues(nextValues);
    setRates(nextRates);
    setSaving(true);
    setError(null);
    const formData = new FormData();
    formData.set("file", file);
    for (const [key, value] of Object.entries(nextValues)) formData.set(key, value);
    if (auto) {
      formData.set("aliquotaRca", nextRates.aliquotaRca);
      formData.set("aliquotaAccessorie", nextRates.aliquotaAccessorie);
    } else {
      formData.set("aliquota", nextRates.aliquotaRca);
    }
    formData.set("codiceRamo", codiceRamo.trim());
    formData.set("codiceAgenzia", codiceAgenzia.trim());
    formData.set("codiceSubagenzia", codiceSubagenzia.trim());
    formData.set("codiceModelloCga", codiceModelloCga.trim());
    formData.set("decorrenzaOriginaria", decorrenzaOriginaria.trim());
    formData.set("produttoreEsterno", isSedeDiretta(codiceSubagenzia) ? "" : nominativoCollaboratore);
    formData.set("collaboratoreReteId", rete ? collaboratoreId.slice("rete:".length) : "");
    formData.set(
      "diCollaboratore",
      isSedeDiretta(codiceSubagenzia) ? "0" : collaboratoreProfilo || nominativoCollaboratore ? "1" : "0",
    );
    formData.set("note", note.trim());
    formData.set(
      "fornitoreMonte",
      nextValues.canale === "mandato_diretto" ? nextValues.compagnia : fornitoreTerzo.trim(),
    );
    formData.set("incassata", incassare === "si" ? "1" : "0");
    formData.set("dataIncasso", dataIncasso);
    formData.set("modalita", modalita);
    formData.set("modalitaPrimaRata", modalitaPrimaRata);
    formData.set("importoPrimaRata", importoPrimaRata);
    formData.set("importoQuietanza", totaleRata);
    formData.set("confermaDuplicato", force ? "1" : "0");
    formData.set("collaboratoreId", isSedeDiretta(codiceSubagenzia) ? "" : collaboratoreProfilo);
    formData.set("luogoIncasso", luogoIncasso);
    const result = await savePortfolio(formData);
    setSaving(false);
    if (!result.ok) {
      if (result.code === "duplicate_open" || result.code === "duplicate_paid") {
        setDuplicate({ code: result.code, error: result.error });
        if (result.code === "duplicate_paid") playCriticalAlarm();
        return;
      }
      setError(result.error);
      if (result.code === "auth" || result.code === "studio") {
        document.getElementById("accesso-studio")?.scrollIntoView({ behavior: "smooth", block: "center" });
      }
      return;
    }
    onSaved(result.message);
  }

  const assignedCollaborator =
    producers.find((item) => item.id === collaboratoreId)?.nominativo || produttoreEsterno.trim();

  function incassoFields() {
    return (
      <fieldset className="text-sm text-[#14222e]">
        <legend className="font-medium">Flusso del premio nel partitario</legend>
        <label className="mt-2 flex items-start gap-2">
          <input
            type="radio"
            name="luogoIncasso"
            value="mandante"
            checked={luogoIncasso === "mandante"}
            onChange={() => setLuogoIncasso("mandante")}
          />
          <span>Pagato al mandante. Resta la provvigione, non il premio da versare.</span>
        </label>
        <label className="mt-2 flex items-start gap-2">
          <input
            type="radio"
            name="luogoIncasso"
            value="agenzia"
            checked={luogoIncasso === "agenzia"}
            onChange={() => setLuogoIncasso("agenzia")}
          />
          <span>Pagato in agenzia. Se la polizza è di un collaboratore, non entra nel suo estratto da rimettere.</span>
        </label>
        <label className="mt-2 flex items-start gap-2">
          <input
            type="radio"
            name="luogoIncasso"
            value="collaboratore"
            checked={luogoIncasso === "collaboratore"}
            onChange={() => setLuogoIncasso("collaboratore")}
          />
          <span>Pagato al collaboratore. Il collaboratore deve rimettere il premio.</span>
        </label>
      </fieldset>
    );
  }

  return (
    <section className="grid gap-4 lg:grid-cols-2" aria-labelledby="revisione-titolo">
      <div className="overflow-hidden rounded-3xl border border-[#14222e]/10 bg-[#14222e]">
        <div className="flex items-center justify-between gap-3 px-4 py-3 text-[#f6f1e8]">
          <div>
            <h2 id="revisione-titolo" className="font-serif text-2xl">
              Documento
            </h2>
            <p className="text-xs text-[#d7cec2]">
              {file.name} · {draft.pagine} {draft.pagine === 1 ? "pagina" : "pagine"} · scorri per sfogliare
            </p>
          </div>
        </div>
        {file.type.startsWith("image/") ? (
          <img src={previewUrl} alt={`Anteprima di ${file.name}`} className="max-h-[72vh] w-full bg-white object-contain" />
        ) : (
          <object data={previewUrl} type="application/pdf" className="h-[72vh] w-full bg-white">
            <iframe title={`Anteprima di ${file.name}`} src={previewUrl} className="h-[72vh] w-full bg-white" />
          </object>
        )}
      </div>

      <form
        className="max-h-[72vh] overflow-y-auto rounded-3xl border border-[#14222e]/10 bg-white p-5"
        onSubmit={(event) => {
          event.preventDefault();
          void onSave();
        }}
      >
        <h2 className="font-serif text-2xl text-[#14222e]">Dati da confermare</h2>
        <p className="mt-2 text-sm leading-6 text-[#5e584f]">{draft.lettura}</p>

        <Section title="Contratto">
          <Field label="Compagnia" value={drafts.compagnia} onChange={(value) => editDraft("compagnia", value)} onBlur={(value) => commitField("compagnia", value)} />
          <Field label="Numero Polizza" value={drafts.numeroPolizza} onChange={(value) => editDraft("numeroPolizza", value)} onBlur={(value) => commitField("numeroPolizza", value)} />
          {note ? <Field label="Note" value={note} onChange={setNote} onBlur={setNote} /> : null}
          <Field label="Contraente" value={drafts.contraente} onChange={(value) => editDraft("contraente", value)} onBlur={(value) => commitField("contraente", value)} />
          <Field label="C.F./P.IVA" value={drafts.codiceFiscale} onChange={(value) => editDraft("codiceFiscale", value)} onBlur={(value) => commitField("codiceFiscale", value)} />
        </Section>

        <Section title="Prodotto">
          <Field label="Denominazione prodotto" value={drafts.prodotto} onChange={(value) => editDraft("prodotto", value)} onBlur={(value) => commitField("prodotto", value)} />
          <Field label="Linea prodotto" value={drafts.ramo} onChange={(value) => editDraft("ramo", value)} onBlur={(value) => commitField("ramo", value)} />
          <label className="text-sm font-medium text-[#14222e]">
            Codice ramo
            <input
              value={codiceRamo}
              list="rami-ufficiali"
              onChange={(event) => setCodiceRamo(event.target.value)}
              onBlur={(event) => setCodiceRamo(officialBranchLabel(event.target.value))}
              className="mt-1 w-full rounded-xl border border-[#14222e]/15 px-3 py-2 font-normal"
            />
            <datalist id="rami-ufficiali">
              {RAMI_UFFICIALI.map((item) => (
                <option key={item[0]} value={`${item[0]} ${item[1]}`} />
              ))}
            </datalist>
          </label>
          {isAutoBranch(values.ramo) ? (
            <Field label="Targa" value={drafts.targa} onChange={(value) => editDraft("targa", value)} onBlur={(value) => commitField("targa", value)} />
          ) : null}
          <p className="text-xs leading-5 text-[#6d655c] sm:col-span-2">
            {rememberedRamo
              ? `Per questo prodotto la linea predefinita è ${rememberedRamo}${codiceRamo ? `, codice ${codiceRamo}` : ""}.`
              : "Se il prodotto è nuovo, la linea e il codice ramo che confermi diventano il predefinito dei contratti futuri."}
          </p>
        </Section>

        <Section title="Scadenze">
          <Select
            label="Frazionamento"
            value={drafts.frazionamento}
            onChange={(value) => commitChoice("frazionamento", value, "Frazionamento")}
          >
            {FRAZIONAMENTI.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </Select>
          <Field label="Decorrenza" type="date" value={drafts.decorrenza} onChange={(value) => editDraft("decorrenza", value)} onBlur={(value) => commitField("decorrenza", value)} />
          <Field label="Prossima Scadenza Rata" type="date" value={drafts.prossimaScadenza} onChange={(value) => editDraft("prossimaScadenza", value)} onBlur={(value) => commitField("prossimaScadenza", value)} />
          <Field label="Scadenza Annuale" type="date" value={drafts.scadenza} onChange={(value) => editDraft("scadenza", value)} onBlur={(value) => commitField("scadenza", value)} />
        </Section>

        <section className="mt-6 rounded-2xl border border-[#14222e]/10 p-4">
          <h3 className="text-sm font-semibold tracking-wide text-[#14222e] uppercase">Riepilogo economico</h3>
          {isAutoBranch(values.ramo) ? (
            <div className="mt-4 grid gap-4 sm:grid-cols-[1fr_8.5rem]">
              <Field label="Premio Netto RCA" inputMode="decimal" value={drafts.premioNettoRca} onChange={(value) => editDraft("premioNettoRca", value)} onBlur={(value) => commitField("premioNettoRca", value)} />
              <PercentField
                label="Aliquota RCA"
                value={rateDrafts.aliquotaRca}
                onChange={(value) => setRateDrafts((current) => ({ ...current, aliquotaRca: value }))}
                onBlur={(value) => commitRate("aliquotaRca", value, "Aliquota Provvigione RCA (%)")}
              />
              <Field label="Premio Netto Garanzie Aggiuntive" inputMode="decimal" value={drafts.premioNettoAccessorie} onChange={(value) => editDraft("premioNettoAccessorie", value)} onBlur={(value) => commitField("premioNettoAccessorie", value)} />
              <PercentField
                label="Aliquota Accessorie"
                value={rateDrafts.aliquotaAccessorie}
                onChange={(value) => setRateDrafts((current) => ({ ...current, aliquotaAccessorie: value }))}
                onBlur={(value) => commitRate("aliquotaAccessorie", value, "Aliquota Provvigione Accessorie (%)")}
              />
              <Field label="Imposte" inputMode="decimal" value={drafts.imposte} onChange={(value) => editDraft("imposte", value)} onBlur={(value) => commitField("imposte", value)} />
              <Field label="Contributo SSN" inputMode="decimal" value={drafts.contributoSsn} onChange={(value) => editDraft("contributoSsn", value)} onBlur={(value) => commitField("contributoSsn", value)} />
              <div className="sm:col-span-2">
                <Field label="Premio Lordo Totale" inputMode="decimal" value={drafts.premioLordo} onChange={(value) => editDraft("premioLordo", value)} onBlur={(value) => commitField("premioLordo", value)} />
              </div>
            </div>
          ) : (
            <div className="mt-4 grid gap-4 sm:grid-cols-[1fr_8.5rem]">
              <Field label={totaleRata ? "Premio Netto Rata" : "Premio Netto Totale"} inputMode="decimal" value={drafts.premioNetto} onChange={(value) => editDraft("premioNetto", value)} onBlur={(value) => commitField("premioNetto", value)} />
              <PercentField
                label="Aliquota Provvigionale"
                value={rateDrafts.aliquotaRca}
                onChange={(value) => setRateDrafts((current) => ({ ...current, aliquotaRca: value }))}
                onBlur={(value) => commitRate("aliquotaRca", value, "Aliquota Provvigionale (%)")}
              />
              <Field label="Imposte" inputMode="decimal" value={drafts.imposte} onChange={(value) => editDraft("imposte", value)} onBlur={(value) => commitField("imposte", value)} />
              <div className="sm:col-span-2">
                <Field label={totaleRata ? "Premio annuo" : "Premio Lordo"} inputMode="decimal" value={drafts.premioLordo} onChange={(value) => editDraft("premioLordo", value)} onBlur={(value) => commitField("premioLordo", value)} />
              </div>
              {totaleRata ? (
                <div className="sm:col-span-2">
                  <Field label="Totale Rata Lordo" inputMode="decimal" value={totaleRata} onChange={setTotaleRata} onBlur={setTotaleRata} />
                </div>
              ) : null}
            </div>
          )}
          <p className="mt-3 text-xs leading-5 text-[#6d655c]">
            {fromMemory
              ? "Aliquote già memorizzate per questa compagnia e questo prodotto."
              : isAutoBranch(values.ramo)
                ? "Prima emissione: indica le due aliquote, verranno ricordate."
                : "Prima emissione: indica l'aliquota, verrà ricordata."}
          </p>
        </section>

        <section className="mt-6">
          <h3 className="text-sm font-semibold tracking-wide text-[#14222e] uppercase">Incasso</h3>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <Select
              label="Incassare la polizza?"
              value={incassare}
              onChange={chooseIncasso}
              onKeyDown={(event) => {
                const key = event.key.toLocaleLowerCase("it-IT");
                if (key !== "s" && key !== "n") return;
                event.preventDefault();
                chooseIncasso(key === "s" ? "si" : "no");
              }}
            >
              <option value="si">Sì</option>
              <option value="no">No</option>
            </Select>
            {incassare === "si" ? (
              <Select label="Modalità di Pagamento" value={modalita} onChange={setModalita}>
                {MODALITA_PAGAMENTO.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </Select>
            ) : null}
          </div>
          {incassare === "si" ? (
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div>
                <Field label="Data di Incasso" type="date" value={dataIncasso} onChange={setDataIncasso} onBlur={setDataIncasso} />
                {dataDocumento.current && dataIncasso === dataDocumento.current ? (
                  <p className="mt-1 text-xs leading-5 text-[#6d655c]">Data letta dal documento.</p>
                ) : null}
              </div>
              {modalita === "rateale" ? (
                <>
                  <Select label="Modalità Pagamento 1ª Rata" value={modalitaPrimaRata} onChange={setModalitaPrimaRata}>
                    {MODALITA_PRIMA_RATA.map((item) => (
                      <option key={item.value} value={item.value}>
                        {item.label}
                      </option>
                    ))}
                  </Select>
                  <Field
                    label="Importo 1ª Rata in cassa"
                    inputMode="decimal"
                    value={importoPrimaRata}
                    onChange={setImportoPrimaRata}
                    onBlur={setImportoPrimaRata}
                  />
                </>
              ) : null}
            </div>
          ) : (
            <p className="mt-2 text-xs leading-5 text-[#6d655c]">
              {incassare === "no" ? "La polizza resta da incassare, senza data di incasso." : "Digita S per Sì oppure N per No."}
            </p>
          )}
          {incassare === "si" && modalita === "rateale" && modalitaPrimaRata !== "pagamento_diretto" ? (
            <p className="mt-3 text-xs leading-5 text-[#6d655c]">
              La provvigione si calcola sull&apos;intero premio annuo. In cassa e nel partitario entra solo l&apos;importo della prima rata.
            </p>
          ) : null}
        </section>

        <Section title="Canali">
          <Field label="Codice Agenzia" value={codiceAgenzia} onChange={setCodiceAgenzia} onBlur={(value) => setCodiceAgenzia(value.toUpperCase())} />
          <Field label="Codice Subagenzia" value={codiceSubagenzia} onChange={setCodiceSubagenzia} onBlur={(value) => setCodiceSubagenzia(value.toUpperCase())} />
          <Field
            label="Codice modello CGA"
            value={codiceModelloCga}
            onChange={setCodiceModelloCga}
            onBlur={(value) => setCodiceModelloCga(value.toUpperCase().replace(/[^0-9A-Z_]/g, ""))}
          />
          <Field label="Decorrenza originaria" type="date" value={decorrenzaOriginaria} onChange={setDecorrenzaOriginaria} onBlur={setDecorrenzaOriginaria} />
          <Select label="Canale a monte" value={drafts.canale} onChange={chooseCanale}>
            <option value="">Non indicato</option>
            {CANALI_MONTE.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </Select>
          {printedSupplier ? (
            <p className="text-sm leading-6 text-[#5e584f] sm:col-span-2">
              Sul documento: {printedSupplier}.
              {recognized === "mandato_diretto"
                ? " Coincide con la sede legale: Mandato Diretto."
                : recognized === "altra_agenzia"
                  ? " Non coincide con la sede legale: Altra Agenzia."
                  : ""}
            </p>
          ) : null}
          {drafts.canale === "mandato_diretto" ? (
            <Field label="Compagnia mandante" value={values.compagnia} onChange={() => undefined} onBlur={() => undefined} />
          ) : null}
          {drafts.canale === "altra_agenzia" || drafts.canale === "altro_broker" || drafts.canale === "altro" ? (
            <label className="text-sm font-medium text-[#14222e]">
              {drafts.canale === "altro_broker" ? "Broker" : "Agenzia mandataria"}
              <input
                list="fornitori-noti"
                value={fornitoreTerzo}
                onChange={(event) => {
                  canaleManual.current = true;
                  setFornitoreTerzo(event.target.value);
                }}
                className="mt-1 w-full rounded-xl border border-[#14222e]/15 px-3 py-2 font-normal"
              />
              <datalist id="fornitori-noti">
                {codes.fornitoriNoti.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
            </label>
          ) : null}
          {isSedeDiretta(codiceSubagenzia) ? (
            <p className="text-sm text-[#5e584f] sm:col-span-2">Sede Agenzia Diretta.</p>
          ) : codiceSubagenzia ? (
            <div className="flex flex-col gap-3 rounded-2xl bg-[#f7f3ea] px-4 py-4 sm:col-span-2">
              <p className="text-sm leading-6 text-[#14222e]">
                {assignedCollaborator
                  ? `Codice subagenzia ${codiceSubagenzia} assegnato a ${assignedCollaborator}. Alle prossime polizze con questo codice verrà riconosciuto in automatico.`
                  : `Codice subagenzia ${codiceSubagenzia}. Assegnalo a un collaboratore della rete.`}
              </p>
              <Select label="Collaboratore" value={collaboratoreId} onChange={chooseCollaboratore}>
                <option value="">Scegli il collaboratore</option>
                {[...producers]
                  .sort((left, right) => left.label.localeCompare(right.label, "it"))
                  .map((producer) => (
                    <option key={producer.id} value={producer.id}>
                      {producer.label}
                    </option>
                  ))}
              </Select>
              {collaboratoreId && !collaboratoreId.startsWith("rete:") ? incassoFields() : null}
            </div>
          ) : (
            <>
              <label className="flex items-center gap-2 text-sm font-medium text-[#14222e] sm:col-span-2">
                <input
                  type="checkbox"
                  checked={diCollaboratore}
                  onChange={(event) => {
                    collaboratoreManual.current = true;
                    setDiCollaboratore(event.target.checked);
                    if (!event.target.checked) {
                      setCollaboratoreId("");
                      setProduttoreEsterno("");
                      setLuogoIncasso("");
                    }
                  }}
                />
                Polizza di collaboratore
              </label>
              {diCollaboratore ? (
                <>
                  <Select label="Collaboratore" value={collaboratoreId} onChange={chooseCollaboratore}>
                    <option value="">Scegli</option>
                    {producers.map((producer) => (
                      <option key={producer.id} value={producer.id}>
                        {producer.label}
                      </option>
                    ))}
                  </Select>
                  <label className="text-sm font-medium text-[#14222e]">
                    Oppure nuovo nominativo
                    <input
                      list="nominativi-noti"
                      value={produttoreEsterno}
                      onChange={(event) => chooseNominativo(event.target.value)}
                      className="mt-1 w-full rounded-xl border border-[#14222e]/15 px-3 py-2 font-normal"
                    />
                    <datalist id="nominativi-noti">
                      {codes.nominativiNoti.map((name) => (
                        <option key={name} value={name} />
                      ))}
                    </datalist>
                  </label>
                  {collaboratoreId && !collaboratoreId.startsWith("rete:") ? incassoFields() : null}
                </>
              ) : null}
            </>
          )}
        </Section>

        {error ? (
          <p className="mt-4 text-sm text-[#8a3d16]" role="alert">
            {error}
          </p>
        ) : null}
        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <button
            type="submit"
            disabled={saving || pending !== null}
            className="rounded-full bg-[#c45c26] px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
          >
            {saving ? "Salvataggio…" : "Conferma e Salva nel Portafoglio"}
          </button>
          <button type="button" onClick={onCancel} className="rounded-full border border-[#14222e]/15 px-5 py-2.5 text-sm font-semibold">
            Annulla lettura
          </button>
        </div>
      </form>

      {duplicate ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#14222e]/60 px-4">
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="duplicato-titolo"
            className={
              duplicate.code === "duplicate_paid"
                ? "w-full max-w-lg rounded-3xl border-4 border-[#9f1d1d] bg-[#fdecec] p-6 shadow-xl"
                : "w-full max-w-lg rounded-3xl bg-white p-6 shadow-xl"
            }
          >
            <h2
              id="duplicato-titolo"
              className={duplicate.code === "duplicate_paid" ? "font-serif text-3xl text-[#9f1d1d]" : "font-serif text-2xl text-[#14222e]"}
            >
              {duplicate.code === "duplicate_paid" ? "Quietanza già incassata" : "Quietanza già registrata"}
            </h2>
            <p className="mt-3 text-base leading-7 text-[#1c1915]" role="alert">
              {duplicate.error}
            </p>
            <div className="mt-6 flex justify-end gap-3">
              <button type="button" onClick={() => setDuplicate(null)} className="rounded-full border border-[#14222e]/15 px-4 py-2 text-sm font-semibold">
                Annulla
              </button>
              <button
                ref={duplicateRef}
                type="button"
                onClick={() => {
                  setDuplicate(null);
                  void onSave(true);
                }}
                className={
                  duplicate.code === "duplicate_paid"
                    ? "rounded-full bg-[#9f1d1d] px-4 py-2 text-sm font-semibold text-white"
                    : "rounded-full bg-[#14222e] px-4 py-2 text-sm font-semibold text-white"
                }
              >
                Registra di nuovo
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {pending ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#14222e]/50 px-4">
          <div role="dialog" aria-modal="true" aria-labelledby="modifica-titolo" className="w-full max-w-md rounded-3xl bg-white p-6 shadow-xl">
            <h2 id="modifica-titolo" className="font-serif text-2xl text-[#14222e]">
              {pending.ramoDefault ? "Ramo predefinito" : `Modifica di ${pending.label}`}
            </h2>
            <p className="mt-3 text-base leading-7 text-[#1c1915]">
              {pending.ramoDefault
                ? `Confermi che per il prodotto ${pending.prodotto} il nuovo ramo predefinito sarà ${pending.next}? Verrà applicato a tutti i contratti futuri.`
                : `Confermi la modifica del valore da '${pending.previous}' a '${pending.next}'?`}
            </p>
            <div className="mt-6 flex justify-end gap-3">
              <button type="button" onClick={cancelEdit} className="rounded-full border border-[#14222e]/15 px-4 py-2 text-sm font-semibold">
                Annulla
              </button>
              <button ref={confirmRef} type="button" onClick={() => void confirmEdit()} className="rounded-full bg-[#14222e] px-4 py-2 text-sm font-semibold text-white">
                Conferma
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );

  function editDraft(key: FieldKey, value: string) {
    setDrafts((current) => ({ ...current, [key]: value }));
  }
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-6">
      <h3 className="text-sm font-semibold tracking-wide text-[#14222e] uppercase">{title}</h3>
      <div className="mt-3 grid gap-4 sm:grid-cols-2">{children}</div>
    </section>
  );
}

function Field({
  label,
  value,
  onChange,
  onBlur,
  type = "text",
  inputMode,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  onBlur: (value: string) => void;
  type?: "text" | "date";
  inputMode?: "decimal";
}) {
  return (
    <label className="text-sm font-medium text-[#14222e]">
      {label}
      <input
        value={value}
        type={type}
        inputMode={inputMode}
        onChange={(event) => onChange(event.target.value)}
        onBlur={(event) => onBlur(event.target.value)}
        className="mt-1 w-full rounded-xl border border-[#14222e]/15 px-3 py-2 font-normal"
      />
    </label>
  );
}

function PercentField({
  label,
  value,
  onChange,
  onBlur,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  onBlur: (value: string) => void;
}) {
  return (
    <label className="text-sm font-medium text-[#14222e]">
      {label}
      <span className="mt-1 flex w-full items-center rounded-xl border border-[#14222e]/15">
        <input
          value={value}
          inputMode="decimal"
          aria-label={`${label} (%)`}
          onChange={(event) => onChange(event.target.value)}
          onBlur={(event) => onBlur(event.target.value)}
          className="w-full min-w-0 rounded-xl px-3 py-2 font-normal"
        />
        <span className="pr-3 text-sm font-normal text-[#5e584f]">%</span>
      </span>
    </label>
  );
}

function Select({
  label,
  value,
  onChange,
  onKeyDown,
  children,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  onKeyDown?: (event: ReactKeyboardEvent<HTMLSelectElement>) => void;
  children: ReactNode;
}) {
  return (
    <label className="text-sm font-medium text-[#14222e]">
      {label}
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={onKeyDown}
        className="mt-1 w-full rounded-xl border border-[#14222e]/15 bg-white px-3 py-2 font-normal"
      >
        {children}
      </select>
    </label>
  );
}

function valuesFromDraft(draft: PolicyDraft): Values {
  return {
    compagnia: draft.compagnia,
    prodotto: draft.prodotto,
    ramo: draft.ramo,
    tipoVeicolo: draft.tipoVeicolo || "",
    targa: draft.targa,
    numeroPolizza: draft.numeroPolizza,
    contraente: draft.contraente,
    codiceFiscale: draft.codiceFiscale,
    frazionamento: draft.frazionamento || "annuale",
    decorrenza: draft.decorrenza,
    prossimaScadenza: draft.prossimaScadenza,
    scadenza: draft.scadenza,
    premioNetto: moneyOrEmpty(draft.premioNetto),
    premioNettoRca: moneyOrEmpty(draft.premioNettoRca),
    premioNettoAccessorie: moneyOrEmpty(draft.premioNettoAccessorie),
    imposte: moneyOrEmpty(draft.imposte),
    contributoSsn: moneyOrEmpty(draft.contributoSsn),
    premioLordo: moneyOrEmpty(draft.premioLordo),
    canale: "",
  };
}

function moneyOrEmpty(value: number) {
  return value ? formatItalianNumber(value) : "";
}

function sameValue(previous: string, next: string, kind: FieldKind | "money") {
  if (kind === "money") {
    const left = parseItalianNumber(previous);
    const right = parseItalianNumber(next);
    if (left === null && right === null) return previous.trim() === next.trim();
    return left === right;
  }
  return previous.trim() === next.trim();
}

function displayValue(value: string, kind: FieldKind) {
  if (!value) return "vuoto";
  if (kind === "date" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split("-");
    return `${day}/${month}/${year}`;
  }
  return value;
}

function choiceLabel(key: "frazionamento" | "canale", value: string) {
  if (!value) return "vuoto";
  if (key === "frazionamento") return FRAZIONAMENTI.find((item) => item.value === value)?.label ?? value;
  if (key === "canale") return CANALI_MONTE.find((item) => item.value === value)?.label ?? value;
  return value;
}
