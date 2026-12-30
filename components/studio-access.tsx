"use client";

import { useState, type FormEvent } from "react";
import { registerAgency, signInAgency, signInFromForm, verifyRuiStep } from "@/app/actions/auth";
import { CampoPassword } from "@/components/campo-password";
import type { StudioState } from "@/lib/dashboard";
import { normalizeRui } from "@/lib/rui";

export function StudioAccess({
  studio,
  onAuthenticated,
  notice,
  initialError,
  aspetto = "classico",
}: {
  studio: StudioState;
  onAuthenticated: (message?: string, destinazione?: string) => void;
  notice?: string | null;
  initialError?: string | null;
  aspetto?: "classico" | "portale";
}) {
  const portale = aspetto === "portale";
  const [mode, setMode] = useState<"accedi" | "registra">(studio.signedIn ? "registra" : "accedi");
  const [step, setStep] = useState<1 | 2>(1);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [ragioneSociale, setRagioneSociale] = useState("");
  const [nome, setNome] = useState("");
  const [cognome, setCognome] = useState("");
  const [rui, setRui] = useState("");
  const [error, setError] = useState<string | null>(initialError ?? null);
  const [pending, setPending] = useState(false);
  const [progettista, setProgettista] = useState(false);

  if (studio.signedIn && studio.organizzazione) {
    return (
      <p className="text-sm text-[#5e584f]">
        Agenzia collegata: <span className="font-medium text-[#14222e]">{studio.organizzazione}</span>
      </p>
    );
  }

  function switchMode(next: "accedi" | "registra") {
    setMode(next);
    setStep(1);
    setError(null);
    setProgettista(false);
    if (next === "registra") {
      setEmail("");
      setPassword("");
    }
  }

  function editIdentity(field: "nome" | "cognome" | "rui", value: string) {
    if (field === "nome") setNome(value);
    if (field === "cognome") setCognome(value);
    if (field === "rui") setRui(value);
    setStep(1);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);

    if (mode === "accedi" && !studio.signedIn) {
      const data = new FormData(event.currentTarget as HTMLFormElement);
      const mail = String(data.get("email") ?? email).trim();
      const pass = String(data.get("password") ?? password);
      const result = await signInAgency(mail, pass);
      setPending(false);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      onAuthenticated(undefined, result.destinazione);
      return;
    }

    if (step === 1) {
      const result = await verifyRuiStep({ nome, cognome, rui });
      if (!result.ok) {
        setPending(false);
        setError(result.error);
        return;
      }
      if (result.progettista) setProgettista(true);
      try {
        const response = await fetch(`/api/rui-lookup?rui=${encodeURIComponent(rui)}`);
        if (response.ok) {
          const profile = (await response.json()) as { denominazione?: string };
          if (profile.denominazione) setRagioneSociale((current) => current || profile.denominazione || "");
        }
      } catch {
        // La verifica è già riuscita: la ragione sociale resta compilabile a mano.
      }
      setPending(false);
      setEmail("");
      setPassword("");
      setStep(2);
      return;
    }

    const result = await registerAgency({
      ragioneSociale,
      nome,
      cognome,
      rui,
      email,
      password,
    });
    setPending(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onAuthenticated(result.message, result.destinazione);
  }

  return (
    <form
      id="accesso-studio"
      action={mode === "accedi" ? signInFromForm : undefined}
      autoComplete="off"
      onSubmit={submit}
      className={
        portale
          ? "rounded-2xl bg-white px-5 py-6 sm:px-6"
          : "rounded-[28px] border border-[#14222e]/10 bg-white px-6 py-8 sm:px-8"
      }
    >
      <h2 className={portale ? "text-2xl font-semibold text-[#0a192f]" : "font-serif text-3xl text-[#14222e]"}>
        {mode === "accedi" ? "Accedi o registra la tua Agenzia" : step === 1 ? "Verifica identità" : "Attiva l'account"}
      </h2>
      {mode === "accedi" ? null : (
        <p className="mt-3 text-base leading-7 text-[#5e584f]">
          {step === 1
            ? "Controlliamo nome, cognome e numero RUI prima di creare l'agenzia."
            : progettista
              ? "Indica email e password. Non viene aperta un'agenzia."
              : "Identità verificata. Scegli i dati di accesso dell'agenzia."}
        </p>
      )}

      {studio.signedIn ? null : (
        <div className={`mt-6 grid grid-cols-2 gap-2 rounded-2xl p-1 ${portale ? "bg-[#f3f0e8]" : "bg-[#f3efe6]"}`} role="tablist" aria-label="Accesso o registrazione">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "accedi"}
            onClick={() => switchMode("accedi")}
            className={`rounded-xl px-3 py-3 text-sm font-semibold tracking-wide ${
              mode === "accedi" ? (portale ? "bg-[#0a192f] text-white" : "bg-[#14222e] text-white") : portale ? "text-[#0a192f]" : "text-[#14222e]"
            }`}
          >
            ACCEDI
          </button>
          <a
            href="/registra"
            role="tab"
            className={`rounded-xl px-3 py-3 text-center text-sm font-semibold tracking-wide ${portale ? "text-[#0a192f]" : "text-[#14222e]"}`}
          >
            REGISTRA NUOVA AGENZIA
          </a>
        </div>
      )}

      <div className="mt-6 flex flex-col gap-3">
        {mode === "registra" && step === 1 ? (
          <>
            <Field label="Nome" value={nome} onChange={(value) => editIdentity("nome", value)} autoComplete="given-name" />
            <Field label="Cognome" value={cognome} onChange={(value) => editIdentity("cognome", value)} autoComplete="family-name" />
            <Field
              label="Numero Iscrizione RUI"
              value={rui}
              onChange={(value) => editIdentity("rui", value)}
              autoComplete="off"
              spellCheck={false}
            />
          </>
        ) : null}

        {mode === "registra" && step === 2 && !progettista ? (
          <>
            <p className="rounded-2xl bg-[#e7f2ea] px-4 py-3 text-sm text-[#1f6b4a]">
              RUI verificato per {nome.trim()} {cognome.trim()}
              {normalizeRui(rui) ? ` · ${normalizeRui(rui)}` : ""}.
            </p>
            <Field
              label="Nome Agenzia / Ragione Sociale"
              value={ragioneSociale}
              onChange={setRagioneSociale}
              autoComplete="organization"
            />
          </>
        ) : null}

        {mode === "accedi" ? (
          <>
            <Field label="Email" type="email" onChange={setEmail} autoComplete="username" name="email" />
            <Field
              label="Password"
              type="password"
              onChange={setPassword}
              autoComplete="current-password"
              name="password"
            />
          </>
        ) : null}

        {mode === "registra" && step === 2 && !studio.signedIn ? (
          <>
            <Field
              label="Email"
              type="email"
              value={email}
              onChange={setEmail}
              autoComplete="off"
              name="registrazione-email"
              blankUntilFocus
            />
            <Field
              label="Password"
              type="password"
              value={password}
              onChange={setPassword}
              autoComplete="off"
              name="registrazione-password"
              blankUntilFocus
            />
          </>
        ) : null}

        {pending && mode === "registra" && step === 2 && !progettista ? (
          <p className="rounded-2xl bg-[#fff4d6] px-4 py-3 text-sm text-[#14222e]" role="status">
            Stiamo accedendo al RUI per recuperare la rete dei tuoi intermediari. Può richiedere qualche minuto. Non chiudere
            la pagina.
          </p>
        ) : null}
        <button
          type="submit"
          disabled={pending}
          className={`mt-2 rounded-full px-4 py-3 text-sm font-semibold tracking-wide text-white disabled:opacity-60 ${
            portale ? "bg-[#0a192f]" : "bg-[#14222e]"
          }`}
        >
          {pending
            ? mode === "registra" && step === 2 && !progettista
              ? "Recupero la rete dal RUI…"
              : "Attendi…"
            : mode === "accedi"
              ? "ACCEDI"
              : step === 1
                ? "Verifica RUI"
                : progettista
                  ? "Continua"
                  : "Attiva Agenzia e Accedi"}
        </button>
        {mode === "accedi" ? (
          <a href="/recupero" className={`text-sm font-medium underline-offset-2 hover:underline ${portale ? "text-[#0a192f]" : "text-[#c45c26]"}`}>
            Password dimenticata
          </a>
        ) : null}
        {mode === "registra" && step === 2 ? (
          <button
            type="button"
            onClick={() => {
              setStep(1);
              setError(null);
            }}
            className="text-sm font-medium text-[#5e584f] underline-offset-2 hover:underline"
          >
            Modifica nome, cognome o RUI
          </button>
        ) : null}
      </div>
      {notice ? (
        <p className="mt-4 rounded-2xl bg-[#e7f2ea] px-4 py-3 text-sm text-[#1f6b4a]">{notice}</p>
      ) : null}
      {error ? (
        <p className="mt-4 rounded-2xl bg-[#fdecec] px-4 py-3 text-sm font-medium text-[#9f1d1d]" role="alert">
          {error}
        </p>
      ) : null}
    </form>
  );
}

function Field({
  label,
  value,
  onChange,
  type = "text",
  autoComplete,
  spellCheck,
  name,
  blankUntilFocus = false,
}: {
  label: string;
  value?: string;
  onChange: (value: string) => void;
  type?: "text" | "email" | "password";
  autoComplete: string;
  spellCheck?: boolean;
  name?: string;
  blankUntilFocus?: boolean;
}) {
  const [locked, setLocked] = useState(blankUntilFocus);
  const id = name ? `campo-${name}` : undefined;
  if (type === "password") {
    return (
      <div className="text-sm font-medium text-[#14222e]">
        <label htmlFor={id ?? "campo-password"}>{label}</label>
        <CampoPassword
          id={id ?? "campo-password"}
          name={name}
          value={value}
          onChange={onChange}
          autoComplete={autoComplete}
          blankUntilFocus={blankUntilFocus}
        />
      </div>
    );
  }
  return (
    <label className="text-sm font-medium text-[#14222e]">
      {label}
      <input
        required
        type={type}
        name={name}
        {...(value === undefined ? {} : { value })}
        autoComplete={autoComplete}
        spellCheck={spellCheck}
        readOnly={blankUntilFocus ? locked : false}
        onFocus={() => setLocked(false)}
        onInput={(event) => onChange(event.currentTarget.value)}
        onChange={(event) => onChange(event.target.value)}
        className="mt-1 w-full rounded-xl border border-[#14222e]/15 px-3 py-2 font-normal"
      />
    </label>
  );
}
