"use client";

import { useEffect, useState } from "react";

export function CampoPassword({
  id,
  name,
  autoComplete,
  required = true,
  disabled = false,
  value,
  onChange,
  minLength,
  blankUntilFocus = false,
  className = "",
}: {
  id: string;
  name?: string;
  autoComplete: string;
  required?: boolean;
  disabled?: boolean;
  value?: string;
  onChange?: (value: string) => void;
  minLength?: number;
  blankUntilFocus?: boolean;
  className?: string;
}) {
  const [visibile, setVisibile] = useState(false);
  const [locked, setLocked] = useState(blankUntilFocus);
  const [bloccato, setBloccato] = useState(disabled);

  useEffect(() => {
    const campo = document.getElementById(id);
    if (!(campo instanceof HTMLInputElement)) return;
    const sincronizza = () => setBloccato(campo.disabled);
    sincronizza();
    const osservatore = new MutationObserver(sincronizza);
    osservatore.observe(campo, { attributes: true, attributeFilter: ["disabled"] });
    return () => osservatore.disconnect();
  }, [id]);

  return (
    <div className="relative mt-1">
      <input
        id={id}
        required={required}
        type={visibile ? "text" : "password"}
        name={name}
        {...(value === undefined ? {} : { value })}
        autoComplete={autoComplete}
        disabled={disabled}
        minLength={minLength}
        readOnly={blankUntilFocus ? locked : false}
        onFocus={() => setLocked(false)}
        onInput={(event) => onChange?.(event.currentTarget.value)}
        onChange={(event) => onChange?.(event.target.value)}
        className={`w-full rounded-xl border border-[#14222e]/15 py-2 pl-3 pr-11 font-normal disabled:bg-[#f3eee4] disabled:text-[#8a7b6c] ${className}`}
      />
      <button
        type="button"
        data-mostra-password=""
        disabled={bloccato}
        aria-controls={id}
        aria-pressed={visibile}
        aria-label={visibile ? "Nascondi password" : "Mostra password"}
        onClick={() => {
          if (bloccato) return;
          setVisibile((corrente) => !corrente);
        }}
        className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-[#0a192f] disabled:text-[#8a7b6c]"
      >
        {visibile ? <IconaOcchioChiuso /> : <IconaOcchio />}
      </button>
    </div>
  );
}

function IconaOcchio() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden="true" fill="none">
      <path
        d="M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="12" r="2.6" stroke="currentColor" strokeWidth="1.7" />
    </svg>
  );
}

function IconaOcchioChiuso() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden="true" fill="none">
      <path
        d="M3 3.5 21 20.5M9.9 6.1A9.6 9.6 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a16 16 0 0 1-3.2 3.8M6.2 7.8A15.4 15.4 0 0 0 2.5 12S6 18.5 12 18.5c1.4 0 2.7-.3 3.8-.8"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M10.2 10.3a2.6 2.6 0 0 0 3.5 3.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}
