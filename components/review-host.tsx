"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import type { AltroDraft, DocumentKind, IdentitaDraft, LibrettoDraft, MandatoDraft } from "@/lib/document-intake";
import type { AgencySeat } from "@/lib/mandate";
import type { PolicyDraft } from "@/lib/policy";

const PolicyReview = dynamic(
  () => import("@/components/policy-review").then((mod) => mod.PolicyReview),
  { ssr: false, loading: () => <p className="rounded-2xl bg-white px-4 py-6 text-sm text-[#5e584f]">Caricamento dei dati da confermare…</p> },
);

const DocumentReview = dynamic(
  () => import("@/components/document-review").then((mod) => mod.DocumentReview),
  { ssr: false, loading: () => <p className="rounded-2xl bg-white px-4 py-6 text-sm text-[#5e584f]">Caricamento dei dati da confermare…</p> },
);

const MandatoReview = dynamic(
  () => import("@/components/mandato-review").then((mod) => mod.MandatoReview),
  { ssr: false, loading: () => <p className="rounded-2xl bg-white px-4 py-6 text-sm text-[#5e584f]">Caricamento schema provvigioni…</p> },
);

declare global {
  interface Window {
    __brokeraiApri?: (files: File[]) => void;
    /** Ponte da scheda-documento.js: tabella/schema già classificata come mandato. */
    __brokeraiApriMandato?: (file: File, mandato?: Partial<MandatoDraft>, poi?: (() => void) | null) => void;
    __brokeraiCoda?: File[];
    __brokeraiDopo?: (() => void) | null;
  }
}

const KINDS: Array<{ value: DocumentKind; label: string }> = [
  { value: "polizza", label: "Polizza / quietanza" },
  { value: "libretto", label: "Libretto di circolazione" },
  { value: "identita", label: "Carta d'identità / codice fiscale" },
  { value: "mandato", label: "Schema / tabella provvigioni" },
  { value: "altro", label: "Altro documento" },
];

type Intake =
  | { tipo: "polizza"; draft: PolicyDraft }
  | { tipo: "libretto"; libretto: LibrettoDraft }
  | { tipo: "identita"; identita: IdentitaDraft }
  | { tipo: "mandato"; mandato: MandatoDraft }
  | { tipo: "altro"; altro: AltroDraft };

function contestoAgenzia() {
  const nodo = document.getElementById("contesto-agenzia");
  let sede: AgencySeat | null = null;
  if (nodo?.dataset.sede) {
    try {
      sede = JSON.parse(nodo.dataset.sede) as AgencySeat | null;
    } catch {
      sede = null;
    }
  }
  return { sede, oggi: nodo?.dataset.oggi ?? "" };
}

export function ReviewHost() {
  const router = useRouter();
  const [phase, setPhase] = useState<"idle" | "reading" | "review">("idle");
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [intake, setIntake] = useState<Intake | null>(null);
  const [sede, setSede] = useState<AgencySeat | null>(null);
  const [oggi, setOggi] = useState("");
  const [error, setError] = useState<string | null>(null);
  const openRef = useRef<(nextFile: File, forza?: DocumentKind) => Promise<void>>(async () => {});

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  async function open(nextFile: File, forza?: DocumentKind) {
    const contesto = contestoAgenzia();
    setSede(contesto.sede);
    setOggi(contesto.oggi);
    setError(null);
    setPhase("reading");
    setFile(nextFile);
    setPreviewUrl((current) => {
      if (current) URL.revokeObjectURL(current);
      return URL.createObjectURL(nextFile);
    });

    const body = new FormData();
    body.set("file", nextFile);
    if (forza) body.set("forza", forza);
    const response = await fetch("/api/parse-policy", { method: "POST", body, credentials: "same-origin" });
    const payload = (await response.json()) as Intake & { error?: string };
    document.getElementById("attesa-rui")?.remove();
    if (!response.ok) {
      setError(payload.error ?? "Lettura non riuscita.");
      if (forza && intake) {
        setPhase("review");
        return;
      }
      setPhase("idle");
      setFile(null);
      setIntake(null);
      setPreviewUrl((current) => {
        if (current) URL.revokeObjectURL(current);
        return null;
      });
      document.body.classList.remove("revisione-aperta");
      const dopo = window.__brokeraiDopo;
      window.__brokeraiDopo = null;
      dopo?.();
      return;
    }
    setIntake(payload);
    setPhase("review");
    document.body.classList.add("revisione-aperta");
    document.getElementById("revisione-slot")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  openRef.current = open;

  function openMandato(nextFile: File, mandato?: Partial<MandatoDraft>, poi?: (() => void) | null) {
    const contesto = contestoAgenzia();
    setSede(contesto.sede);
    setOggi(contesto.oggi);
    setError(null);
    setFile(nextFile);
    setPreviewUrl((current) => {
      if (current) URL.revokeObjectURL(current);
      return URL.createObjectURL(nextFile);
    });
    setIntake({
      tipo: "mandato",
      mandato: {
        compagnia: mandato?.compagnia ?? "",
        agenzia: mandato?.agenzia ?? "",
        titolo: mandato?.titolo || "Schema / tabella provvigioni",
        lettura:
          mandato?.lettura ||
          "Riconosciuto come schema o tabella provvigioni compagnia (non è una polizza cliente). Importalo sull'albero Provvigioni.",
        modalitaSuggerita: mandato?.modalitaSuggerita === "multi_compagnia" ? "multi_compagnia" : "singola_compagnia",
      },
    });
    setPhase("review");
    document.body.classList.add("revisione-aperta");
    window.__brokeraiDopo = poi ?? null;
    document.getElementById("revisione-slot")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  useEffect(() => {
    window.__brokeraiApri = (files) => {
      const next = files[0];
      if (next) void openRef.current(next);
    };
    window.__brokeraiApriMandato = (nextFile, mandato, poi) => {
      openMandato(nextFile, mandato, poi);
    };
    const attesa = () => {
      const next = window.__brokeraiCoda?.[0];
      if (next) void openRef.current(next);
    };
    window.addEventListener("brokerai-apri", attesa);
    return () => {
      window.removeEventListener("brokerai-apri", attesa);
      if (window.__brokeraiApriMandato) delete window.__brokeraiApriMandato;
    };
  }, []);

  function close(saved?: string) {
    setPhase("idle");
    setFile(null);
    setIntake(null);
    setPreviewUrl((current) => {
      if (current) URL.revokeObjectURL(current);
      return null;
    });
    document.body.classList.remove("revisione-aperta");
    if (saved) router.refresh();
    const dopo = window.__brokeraiDopo;
    window.__brokeraiDopo = null;
    dopo?.();
  }

  if (phase === "idle" || !file || !previewUrl || !intake) {
    return error ? (
      <p className="rounded-2xl bg-[#f8ece4] px-4 py-3 text-sm text-[#8a3d16]" role="alert">
        {error}
      </p>
    ) : null;
  }

  const panel = (
    <div className="flex flex-col gap-3">
      {error ? (
        <p className="rounded-2xl bg-[#f8ece4] px-4 py-3 text-sm text-[#8a3d16]" role="alert">
          {error}
        </p>
      ) : null}
      <label className="flex flex-wrap items-center gap-3 text-sm text-[#14222e]">
        <span className="font-medium">Tipologia riconosciuta</span>
        <select
          className="rounded-full border border-[#14222e]/15 bg-white px-3 py-2"
          value={intake.tipo}
          onChange={(event) => {
            const next = event.target.value as DocumentKind;
            if (next !== intake.tipo) void open(file, next);
          }}
        >
          {KINDS.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </select>
      </label>
      {intake.tipo === "polizza" ? (
        <PolicyReview
          key={intake.tipo}
          file={file}
          previewUrl={previewUrl}
          draft={intake.draft}
          sede={sede}
          onCancel={() => close()}
          onSaved={(saved) => close(saved)}
        />
      ) : intake.tipo === "mandato" ? (
        <MandatoReview
          key={intake.tipo}
          file={file}
          previewUrl={previewUrl}
          draft={intake.mandato}
          onCancel={() => close()}
          onSaved={(saved) => close(saved)}
        />
      ) : (
        <DocumentReview
          key={intake.tipo}
          file={file}
          previewUrl={previewUrl}
          kind={intake.tipo}
          libretto={intake.tipo === "libretto" ? intake.libretto : null}
          identita={intake.tipo === "identita" ? intake.identita : null}
          altro={intake.tipo === "altro" ? intake.altro : null}
          oggi={oggi}
          onCancel={() => close()}
          onSaved={(saved) => close(saved)}
        />
      )}
    </div>
  );

  const slot = typeof document !== "undefined" ? document.getElementById("revisione-slot") : null;
  if (slot) return createPortal(panel, slot);
  return panel;
}
