"use client";

import { useState } from "react";
import { saveAltro, saveIdentita, saveLibretto } from "@/app/actions/documenti";
import type { AltroDraft, IdentitaDraft, LibrettoDraft, PersonDraft } from "@/lib/document-intake";
import { identityLabel } from "@/lib/identity-label";

type Kind = "libretto" | "identita" | "altro";

export function DocumentReview({
  file,
  previewUrl,
  kind,
  libretto,
  identita,
  altro,
  oggi,
  onCancel,
  onSaved,
}: {
  file: File;
  previewUrl: string;
  kind: Kind;
  libretto: LibrettoDraft | null;
  identita: IdentitaDraft | null;
  altro: AltroDraft | null;
  oggi: string;
  onCancel: () => void;
  onSaved: (message: string) => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [vehicle, setVehicle] = useState(
    libretto ?? {
      targa: "",
      marca: "",
      modello: "",
      cilindrata: "",
      potenzaKw: "",
      dataImmatricolazione: "",
      intestatario: emptyPerson(),
      cointestatario: null,
      lettura: "",
    },
  );
  const [identity, setIdentity] = useState(
    identita ?? {
      cognome: "",
      nome: "",
      dataNascita: "",
      comuneNascita: "",
      codiceFiscale: "",
      residenza: "",
      numeroDocumento: "",
      scadenzaDocumento: "",
      tipoDocumento: "",
      lettura: "",
    },
  );
  const [other, setOther] = useState(
    altro ?? {
      titolo: "",
      descrizione: "",
      cognome: "",
      nome: "",
      codiceFiscale: "",
      secondo: null,
      archivio: "altro" as const,
      lettura: "",
    },
  );
  const [secondOwner, setSecondOwner] = useState(Boolean(libretto?.cointestatario));

  const lettura = kind === "libretto" ? vehicle.lettura : kind === "identita" ? identity.lettura : other.lettura;
  const expired = kind === "identita" && identity.scadenzaDocumento && oggi && identity.scadenzaDocumento < oggi;
  const active = kind === "identita" && identity.scadenzaDocumento && oggi && identity.scadenzaDocumento >= oggi;
  const fiscalCard = identity.tipoDocumento === "codice_fiscale";
  const showResidence = Boolean(identity.residenza) || !fiscalCard;
  const showDocumentNumber = Boolean(identity.numeroDocumento) || !fiscalCard;

  async function onSave() {
    setPending(true);
    setError(null);
    const formData = new FormData();
    formData.set("file", file);
    if (kind === "libretto") {
      formData.set("targa", vehicle.targa);
      formData.set("marca", vehicle.marca);
      formData.set("modello", vehicle.modello);
      formData.set("cilindrata", vehicle.cilindrata);
      formData.set("potenzaKw", vehicle.potenzaKw);
      formData.set("dataImmatricolazione", vehicle.dataImmatricolazione);
      formData.set("proprietarioCognome", vehicle.intestatario.cognome);
      formData.set("proprietarioNome", vehicle.intestatario.nome);
      formData.set("proprietarioCodiceFiscale", vehicle.intestatario.codiceFiscale);
      formData.set("proprietarioIndirizzo", vehicle.intestatario.indirizzo);
      if (secondOwner && vehicle.cointestatario) {
        formData.set("secondoCognome", vehicle.cointestatario.cognome);
        formData.set("secondoNome", vehicle.cointestatario.nome);
        formData.set("secondoCodiceFiscale", vehicle.cointestatario.codiceFiscale);
      }
    } else if (kind === "identita") {
      formData.set("identitaCognome", identity.cognome);
      formData.set("identitaNome", identity.nome);
      formData.set("identitaCodiceFiscale", identity.codiceFiscale);
      formData.set("identitaIndirizzo", identity.residenza);
      formData.set("dataNascita", identity.dataNascita);
      formData.set("comuneNascita", identity.comuneNascita);
      formData.set("numeroDocumento", identity.numeroDocumento);
      formData.set("scadenzaDocumento", identity.scadenzaDocumento);
      formData.set("tipoDocumento", identity.tipoDocumento);
    } else {
      formData.set("altroCognome", other.cognome);
      formData.set("altroNome", other.nome);
      formData.set("altroCodiceFiscale", other.codiceFiscale);
      formData.set("archivio", other.archivio);
      if (other.archivio === "stato_famiglia" && other.secondo) {
        formData.set("famigliaCognome", other.secondo.cognome);
        formData.set("famigliaNome", other.secondo.nome);
        formData.set("famigliaCodiceFiscale", other.secondo.codiceFiscale);
      }
    }
    const result = kind === "libretto" ? await saveLibretto(formData) : kind === "identita" ? await saveIdentita(formData) : await saveAltro(formData);
    setPending(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onSaved(result.message);
  }

  return (
    <section className="grid gap-4 lg:grid-cols-2" aria-labelledby="documento-titolo">
      <div className="overflow-hidden rounded-3xl border border-[#14222e]/10 bg-[#14222e]">
        <div className="px-4 py-3 text-[#f6f1e8]">
          <h2 id="documento-titolo" className="font-serif text-2xl">
            Documento
          </h2>
          <p className="text-xs text-[#d7cec2]">{file.name}</p>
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
        className="max-h-[78vh] overflow-y-auto rounded-3xl border border-[#14222e]/10 bg-white p-5"
        onSubmit={(event) => {
          event.preventDefault();
          void onSave();
        }}
      >
        <h2 className="font-serif text-2xl text-[#14222e]">{titleFor(kind, identity.tipoDocumento)}</h2>
        <p className="mt-2 text-sm leading-6 text-[#5e584f]">{lettura}</p>
        {expired ? (
          <p className="mt-3 rounded-2xl bg-[#fdecec] px-4 py-3 text-sm font-medium text-[#9f1d1d]" role="alert">
            Il documento risulta scaduto il {formatIso(identity.scadenzaDocumento)}. Resta segnalato nella scheda cliente.
          </p>
        ) : active ? (
          <p className="mt-3 rounded-2xl bg-[#e7f2ea] px-4 py-3 text-sm font-medium text-[#1f6b4a]" role="status">
            Validità attiva fino al {formatIso(identity.scadenzaDocumento)}.
          </p>
        ) : null}
        {error ? (
          <p className="mt-3 rounded-2xl bg-[#f8ece4] px-4 py-3 text-sm text-[#8a3d16]" role="alert">
            {error}
          </p>
        ) : null}

        {kind === "libretto" ? (
          <div className="mt-5 grid gap-4">
            <fieldset className="grid gap-3 sm:grid-cols-2">
              <legend className="mb-1 font-medium text-[#14222e]">Veicolo</legend>
              <Field label="Targa (A)" value={vehicle.targa} onChange={(value) => setVehicle({ ...vehicle, targa: value.toUpperCase() })} />
              <Field label="Marca (D.1)" value={vehicle.marca} onChange={(value) => setVehicle({ ...vehicle, marca: value })} />
              <Field label="Modello (D.3)" value={vehicle.modello} onChange={(value) => setVehicle({ ...vehicle, modello: value })} />
              <Field label="Cilindrata (P.1)" value={vehicle.cilindrata} onChange={(value) => setVehicle({ ...vehicle, cilindrata: value })} />
              <Field label="Potenza kW (P.2)" value={vehicle.potenzaKw} onChange={(value) => setVehicle({ ...vehicle, potenzaKw: value })} />
              <Field label="Immatricolazione (B)" type="date" value={vehicle.dataImmatricolazione} onChange={(value) => setVehicle({ ...vehicle, dataImmatricolazione: value })} />
            </fieldset>
            <PersonFields
              title="Intestatario principale (C.2)"
              person={vehicle.intestatario}
              withAddress
              onChange={(intestatario) => setVehicle({ ...vehicle, intestatario })}
            />
            <p className="text-sm text-[#5e584f]">
              Senza una polizza con questa targa il libretto resta in anagrafica. Con la polizza passa nel fascicolo del contratto.
            </p>
            <label className="flex items-center gap-2 text-sm text-[#14222e]">
              <input
                type="checkbox"
                checked={secondOwner}
                onChange={(event) => {
                  setSecondOwner(event.target.checked);
                  if (event.target.checked && !vehicle.cointestatario) {
                    setVehicle({ ...vehicle, cointestatario: emptyPerson() });
                  }
                }}
              />
              C&apos;è un secondo intestatario (C.3)
            </label>
            {secondOwner && vehicle.cointestatario ? (
              <PersonFields
                title="Comproprietario (C.3)"
                person={vehicle.cointestatario}
                onChange={(cointestatario) => setVehicle({ ...vehicle, cointestatario })}
              />
            ) : null}
          </div>
        ) : null}

        {kind === "identita" ? (
          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            <Field label="Cognome" value={identity.cognome} onChange={(cognome) => setIdentity({ ...identity, cognome })} />
            <Field label="Nome" value={identity.nome} onChange={(nome) => setIdentity({ ...identity, nome })} />
            <Field label="Data di nascita" type="date" value={identity.dataNascita} onChange={(dataNascita) => setIdentity({ ...identity, dataNascita })} />
            <Field label="Comune di nascita" value={identity.comuneNascita} onChange={(comuneNascita) => setIdentity({ ...identity, comuneNascita })} />
            <Field label="Codice fiscale" value={identity.codiceFiscale} onChange={(codiceFiscale) => setIdentity({ ...identity, codiceFiscale })} />
            {showResidence ? (
              <Field label="Residenza" value={identity.residenza} onChange={(residenza) => setIdentity({ ...identity, residenza })} />
            ) : null}
            <label className="flex flex-col gap-1 text-sm text-[#14222e]">
              <span className="font-medium">Tipo documento</span>
              <select
                className="rounded-xl border border-[#14222e]/15 px-3 py-2"
                value={identity.tipoDocumento}
                onChange={(event) => setIdentity({ ...identity, tipoDocumento: event.target.value })}
              >
                <option value="">Seleziona</option>
                <option value="cie">Carta d&apos;identità</option>
                <option value="patente">Patente</option>
                <option value="codice_fiscale">Codice fiscale</option>
                <option value="passaporto">Passaporto</option>
                <option value="altro">Altro</option>
              </select>
            </label>
            {showDocumentNumber ? (
              <Field label="Numero documento" value={identity.numeroDocumento} onChange={(numeroDocumento) => setIdentity({ ...identity, numeroDocumento })} />
            ) : null}
            <Field label="Scadenza" type="date" value={identity.scadenzaDocumento} onChange={(scadenzaDocumento) => setIdentity({ ...identity, scadenzaDocumento })} />
          </div>
        ) : null}

        {kind === "altro" ? (
          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            <Field label="Titolo" value={other.titolo} onChange={(titolo) => setOther({ ...other, titolo })} />
            <label className="flex flex-col gap-1 text-sm text-[#14222e]">
              <span className="font-medium">Archivio</span>
              <select
                className="rounded-xl border border-[#14222e]/15 px-3 py-2"
                value={other.archivio}
                onChange={(event) => {
                  const value = event.target.value;
                  const archivio =
                    value === "stato_famiglia" || value === "contratto" || value === "quietanza" || value === "altro"
                      ? value
                      : "altro";
                  setOther({
                    ...other,
                    archivio,
                    secondo: archivio === "stato_famiglia" ? other.secondo ?? emptyPerson() : other.secondo,
                  });
                }}
              >
                <option value="altro">Altro / documento generico</option>
                <option value="contratto">Contratto / fascicolo</option>
                <option value="quietanza">Quietanza (fascicolo cliente)</option>
                <option value="stato_famiglia">Stato di famiglia</option>
              </select>
            </label>
            <Field label="Cognome" value={other.cognome} onChange={(cognome) => setOther({ ...other, cognome })} />
            <Field label="Nome" value={other.nome} onChange={(nome) => setOther({ ...other, nome })} />
            <Field label="Codice fiscale" value={other.codiceFiscale} onChange={(codiceFiscale) => setOther({ ...other, codiceFiscale })} />
            {other.archivio === "stato_famiglia" && other.secondo ? (
              <div className="sm:col-span-2">
                <PersonFields
                  title="Seconda persona"
                  person={other.secondo}
                  onChange={(secondo) => setOther({ ...other, secondo })}
                />
              </div>
            ) : null}
            <label className="flex flex-col gap-1 text-sm text-[#14222e] sm:col-span-2">
              <span className="font-medium">Descrizione</span>
              <textarea
                className="min-h-24 rounded-xl border border-[#14222e]/15 px-3 py-2"
                value={other.descrizione}
                onChange={(event) => setOther({ ...other, descrizione: event.target.value })}
              />
            </label>
          </div>
        ) : null}

        <div className="mt-6 flex flex-wrap gap-3">
          <button
            type="submit"
            disabled={pending}
            className="rounded-full bg-[#c45c26] px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
          >
            {pending ? "Salvataggio…" : "Conferma e archivia"}
          </button>
          <button type="button" className="rounded-full px-5 py-2.5 text-sm font-semibold text-[#14222e]" onClick={onCancel}>
            Annulla
          </button>
        </div>
      </form>
    </section>
  );
}

function PersonFields({
  title,
  person,
  withAddress = false,
  onChange,
}: {
  title: string;
  person: PersonDraft;
  withAddress?: boolean;
  onChange: (person: PersonDraft) => void;
}) {
  return (
    <fieldset className="grid gap-3 sm:grid-cols-2">
      <legend className="mb-1 font-medium text-[#14222e]">{title}</legend>
      <Field label="Cognome" value={person.cognome} onChange={(cognome) => onChange({ ...person, cognome })} />
      <Field label="Nome" value={person.nome} onChange={(nome) => onChange({ ...person, nome })} />
      <Field label="Codice fiscale" value={person.codiceFiscale} onChange={(codiceFiscale) => onChange({ ...person, codiceFiscale })} />
      {withAddress ? (
        <Field label="Residenza" value={person.indirizzo} onChange={(indirizzo) => onChange({ ...person, indirizzo })} />
      ) : null}
    </fieldset>
  );
}

function Field({
  label,
  value,
  onChange,
  type = "text",
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
}) {
  return (
    <label className="flex flex-col gap-1 text-sm text-[#14222e]">
      <span className="font-medium">{label}</span>
      <input
        className="rounded-xl border border-[#14222e]/15 px-3 py-2"
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

function emptyPerson(): PersonDraft {
  return { cognome: "", nome: "", codiceFiscale: "", indirizzo: "" };
}

function titleFor(kind: Kind, tipoDocumento = "") {
  if (kind === "libretto") return "Libretto di circolazione";
  if (kind === "identita") return identityLabel(tipoDocumento);
  return "Altro documento";
}

function formatIso(value: string) {
  const [year, month, day] = value.split("-");
  if (!year || !month || !day) return value;
  return `${day}/${month}/${year}`;
}
