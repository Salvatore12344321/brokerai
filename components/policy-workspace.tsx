"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { StudioState } from "@/lib/dashboard";
import type { AltroDraft, DocumentKind, IdentitaDraft, LibrettoDraft, MandatoDraft } from "@/lib/document-intake";
import type { PolicyDraft } from "@/lib/policy";
import { collectDroppedFiles, filesFromInput } from "@/lib/dropped-files";
import { archiveIntake } from "@/components/batch-archive";
import { StudioAccess } from "@/components/studio-access";

const PolicyReview = dynamic(
  () => import("@/components/policy-review").then((mod) => mod.PolicyReview),
  {
    ssr: false,
    loading: () => (
      <p className="rounded-2xl bg-white px-4 py-6 text-sm text-[#5e584f]">Caricamento dei dati da confermare…</p>
    ),
  },
);

const DocumentReview = dynamic(
  () => import("@/components/document-review").then((mod) => mod.DocumentReview),
  {
    ssr: false,
    loading: () => (
      <p className="rounded-2xl bg-white px-4 py-6 text-sm text-[#5e584f]">Caricamento dei dati da confermare…</p>
    ),
  },
);

const MandatoReview = dynamic(
  () => import("@/components/mandato-review").then((mod) => mod.MandatoReview),
  {
    ssr: false,
    loading: () => (
      <p className="rounded-2xl bg-white px-4 py-6 text-sm text-[#5e584f]">Caricamento schema provvigioni…</p>
    ),
  },
);

declare global {
  interface Window {
    __brokeraiApri?: (files: File[]) => void;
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

type BatchRow = {
  key: string;
  nome: string;
  stato: "attesa" | "lettura" | "fatto" | "da_confermare" | "scartato";
  dettaglio: string;
  file?: File;
  incompleto?: boolean;
};

export function PolicyWorkspace({ studio, oggi = "" }: { studio: StudioState; oggi?: string }) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const folderRef = useRef<HTMLInputElement>(null);
  const [active, setActive] = useState(false);
  const [phase, setPhase] = useState<"idle" | "reading" | "review">("idle");
  const [batch, setBatch] = useState<BatchRow[] | null>(null);
  const [batching, setBatching] = useState(false);
  const [reviewKey, setReviewKey] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [intake, setIntake] = useState<Intake | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [choice, setChoice] = useState<{ file: File; message: string } | null>(null);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  async function openFile(nextFile: File, forza?: DocumentKind) {
    const mime = mimeOf(nextFile);
    if (!mime) {
      setError("Sono accettati PDF, JPG e PNG.");
      return;
    }

    setError(null);
    setMessage(null);
    setPhase("reading");
    setFile(nextFile);
    setPreviewUrl((current) => {
      if (current) URL.revokeObjectURL(current);
      return URL.createObjectURL(nextFile);
    });

    const body = new FormData();
    body.set("file", nextFile);
    if (forza) body.set("forza", forza);
    const response = await fetch("/api/parse-policy", { method: "POST", body });
    const payload = (await response.json()) as (Intake & { error?: string }) | { tipo: "incompleto" | "libreria"; message?: string; titolo?: string; error?: string };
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
      return;
    }
    if (payload.tipo === "incompleto") {
      setChoice({ file: nextFile, message: payload.message || "Il contratto è incompleto. Inserirlo ugualmente?" });
      setPhase("idle");
      return;
    }
    if (payload.tipo === "libreria") {
      setMessage(payload.message || payload.titolo || "Archiviato in libreria.");
      setPhase("idle");
      setFile(null);
      setIntake(null);
      router.refresh();
      return;
    }
    setIntake(payload as Intake);
    setPhase("review");
  }

  async function rispondiIncompleto(target: File, accetta: boolean) {
    setChoice(null);
    const body = new FormData();
    body.set("file", target);
    body.set(accetta ? "accettaIncompleto" : "saltaIncompleto", "1");
    setPhase("reading");
    const response = await fetch("/api/parse-policy", { method: "POST", body });
    const payload = (await response.json()) as { message?: string; error?: string };
    setPhase("idle");
    setFile(null);
    setIntake(null);
    if (!response.ok) {
      setError(payload.error ?? "Lettura non riuscita.");
      return false;
    }
    setMessage(payload.message || (accetta ? "Contratto inserito." : "Contratto non inserito."));
    router.refresh();
    return true;
  }

  function reset(savedMessage?: string) {
    setPhase("idle");
    setFile(null);
    setIntake(null);
    setPreviewUrl((current) => {
      if (current) URL.revokeObjectURL(current);
      return null;
    });
    if (reviewKey) {
      setBatch((current) =>
        current?.map((row) =>
          row.key === reviewKey
            ? savedMessage
              ? { ...row, stato: "fatto", dettaglio: savedMessage, file: undefined }
              : row
            : row,
        ) ?? null,
      );
      setReviewKey(null);
    }
    if (savedMessage) {
      setMessage(savedMessage);
      router.refresh();
    }
  }

  async function openMany(incoming: File[], folder: boolean) {
    const accepted = incoming.filter((item) => mimeOf(item));
    if (accepted.length === 0) {
      setError("Nella selezione non ci sono PDF, JPG o PNG.");
      return;
    }
    if (!folder && accepted.length === 1) {
      await openFile(accepted[0]);
      return;
    }

    setError(null);
    setMessage(null);
    setBatching(true);
    const rows: BatchRow[] = accepted.map((item, index) => ({
      key: `${item.name}-${item.size}-${item.lastModified}-${index}`,
      nome: item.name,
      stato: "attesa",
      dettaglio: "In coda",
      file: item,
    }));
    setBatch(rows);
    for (const row of rows) {
      setBatch((current) => current?.map((item) => (item.key === row.key ? { ...item, stato: "lettura", dettaglio: "Riconoscimento…" } : item)) ?? null);
      const body = new FormData();
      body.set("file", row.file as File);
      const response = await fetch("/api/parse-policy", { method: "POST", body });
      const payload = (await response.json()) as (Intake & { error?: string }) | { tipo: "libreria" | "incompleto"; message?: string; error?: string };
      if (!response.ok) {
        setBatch((current) =>
          current?.map((item) =>
            item.key === row.key ? { ...item, stato: "da_confermare", dettaglio: payload.error ?? "Lettura non riuscita." } : item,
          ) ?? null,
        );
        continue;
      }
      if (payload.tipo === "incompleto") {
        setBatch((current) =>
          current?.map((item) =>
            item.key === row.key
              ? { ...item, stato: "da_confermare", incompleto: true, dettaglio: payload.message || "Il contratto è incompleto." }
              : item,
          ) ?? null,
        );
        continue;
      }
      if (payload.tipo === "libreria") {
        setBatch((current) =>
          current?.map((item) =>
            item.key === row.key
              ? { ...item, stato: "fatto", dettaglio: payload.message || "Archiviato in libreria.", file: undefined }
              : item,
          ) ?? null,
        );
        continue;
      }
      if (payload.tipo === "mandato") {
        setBatch((current) =>
          current?.map((item) =>
            item.key === row.key
              ? {
                  ...item,
                  stato: "da_confermare",
                  dettaglio: "Schema / tabella provvigioni: apri e importa sull'albero.",
                }
              : item,
          ) ?? null,
        );
        continue;
      }
      const saved = await archiveIntake(row.file as File, payload as Intake);
      setBatch((current) =>
        current?.map((item) =>
          item.key === row.key
            ? saved.ok
              ? { ...item, stato: "fatto", dettaglio: saved.message, file: undefined }
              : { ...item, stato: "da_confermare", dettaglio: saved.error }
            : item,
        ) ?? null,
      );
    }
    setBatching(false);
    router.refresh();
  }

  function onAuthenticated(notice?: string, destinazione?: string) {
    if (notice) sessionStorage.setItem("brokerai-agenzia", notice);
    router.push(destinazione || "/");
    router.refresh();
  }

  useEffect(() => {
    const stored = sessionStorage.getItem("brokerai-agenzia");
    if (!stored) return;
    sessionStorage.removeItem("brokerai-agenzia");
    setMessage(stored);
  }, [studio.signedIn, studio.organizzazione]);

  const ready = studio.signedIn && Boolean(studio.organizzazione);
  if (!ready) {
    return (
      <div className="mx-auto flex w-full max-w-xl flex-col gap-4">
        {message ? (
          <p className="rounded-2xl bg-[#e7f2ea] px-4 py-3 text-sm text-[#1f6b4a]" role="status">
            {message}
          </p>
        ) : null}
        <StudioAccess studio={studio} onAuthenticated={onAuthenticated} />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div id="revisione-slot" />
      <StudioAccess studio={studio} onAuthenticated={onAuthenticated} />
      {message ? (
        <p className="rounded-2xl bg-[#e7f2ea] px-4 py-3 text-sm text-[#1f6b4a]" role="status">
          {message}
        </p>
      ) : null}
      {error ? (
        <p className="rounded-2xl bg-[#f8ece4] px-4 py-3 text-sm text-[#8a3d16]" role="alert">
          {error}
        </p>
      ) : null}
      {choice ? (
        <div className="rounded-[28px] border border-[#14222e]/10 bg-white p-5">
          <h2 className="font-serif text-2xl text-[#14222e]">Contratto incompleto</h2>
          <p className="mt-2 text-sm leading-6 text-[#5e584f]">{choice.message}</p>
          <div className="mt-4 flex flex-wrap gap-3">
            <button type="button" className="rounded-full bg-[#14222e] px-4 py-2 text-sm font-semibold text-white" onClick={() => void rispondiIncompleto(choice.file, true)}>
              Inseriscilo ugualmente
            </button>
            <button type="button" className="rounded-full bg-white px-4 py-2 text-sm font-semibold text-[#14222e] ring-1 ring-[#14222e]/15" onClick={() => void rispondiIncompleto(choice.file, false)}>
              Non inserirlo
            </button>
          </div>
        </div>
      ) : null}

      {phase === "review" && file && previewUrl && intake ? (
        <div className="flex flex-col gap-3">
          <label className="flex flex-wrap items-center gap-3 text-sm text-[#14222e]">
            <span className="font-medium">Tipologia riconosciuta</span>
            <select
              className="rounded-full border border-[#14222e]/15 bg-white px-3 py-2"
              value={intake.tipo}
              onChange={(event) => {
                const next = event.target.value as DocumentKind;
                if (next !== intake.tipo) void openFile(file, next);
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
              sede={studio.sede}
              onCancel={() => reset()}
              onSaved={(saved) => reset(saved)}
            />
          ) : intake.tipo === "mandato" ? (
            <MandatoReview
              key={intake.tipo}
              file={file}
              previewUrl={previewUrl}
              draft={intake.mandato}
              onCancel={() => reset()}
              onSaved={(saved) => reset(saved)}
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
              onCancel={() => reset()}
              onSaved={(saved) => reset(saved)}
            />
          )}
        </div>
      ) : (
        <section aria-labelledby="acquisizione-titolo">
          <div
            id="acquisizione"
            className={`rounded-[28px] border-2 border-dashed px-6 py-10 transition-colors sm:px-10 sm:py-14 ${
              active ? "border-[#c45c26] bg-[#f8efe4]" : "border-[#c45c26]/70 bg-[#fffdf8]"
            }`}
            onDragEnter={(event) => {
              event.preventDefault();
              setActive(true);
            }}
            onDragOver={(event) => {
              event.preventDefault();
              setActive(true);
            }}
            onDragLeave={(event) => {
              if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
              setActive(false);
            }}
            onDrop={(event) => {
              event.preventDefault();
              setActive(false);
              if (batching || phase === "reading") return;
              void collectDroppedFiles(event.dataTransfer).then(({ files, folder }) => openMany(files, folder));
            }}
          >
            <div className="mx-auto flex max-w-xl flex-col items-center text-center">
              <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#14222e] text-[#f6f1e8]">
                <PdfIcon />
              </span>
              <h2 id="acquisizione-titolo" className="mt-5 font-serif text-3xl text-[#14222e]">
                {phase === "reading" ? "Riconoscimento del documento…" : "Trascina qui file o una cartella"}
              </h2>
              <p className="mt-3 text-base leading-7 text-[#5e584f]">
                Più documenti e cartelle intere vengono riconosciuti e archiviati al loro posto: polizza, quietanza, libretto, identità o anagrafica. Un solo file resta da confermare. PDF, JPG e PNG.
              </p>
              <ScelteIniziali />
              <div className="mt-6 flex flex-wrap justify-center gap-3">
                <label
                  htmlFor="documenti-input"
                  className={`rounded-full bg-[#c45c26] px-5 py-2.5 text-sm font-semibold text-white ${
                    phase === "reading" || batching ? "pointer-events-none opacity-60" : "cursor-pointer"
                  }`}
                >
                  Scegli i documenti
                </label>
                <label
                  htmlFor="cartella-input"
                  className={`rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-[#14222e] ring-1 ring-[#14222e]/15 ${
                    phase === "reading" || batching ? "pointer-events-none opacity-60" : "cursor-pointer"
                  }`}
                >
                  Scegli una cartella
                </label>
              </div>
              <input
                id="documenti-input"
                ref={inputRef}
                className="sr-only"
                type="file"
                multiple
                accept="application/pdf,.pdf,image/jpeg,image/png,.jpg,.jpeg,.png"
                aria-label="Carica uno o più documenti PDF o foto"
              />
              <input
                id="cartella-input"
                ref={folderRef}
                className="sr-only"
                type="file"
                multiple
                accept="application/pdf,.pdf,image/jpeg,image/png,.jpg,.jpeg,.png"
                aria-label="Carica una cartella di documenti"
                {...{ webkitdirectory: "", directory: "" }}
              />
            </div>
          </div>
          {batch ? <BatchReport rows={batch} busy={batching} onOpen={(row) => {
            if (!row.file) return;
            setReviewKey(row.key);
            void openFile(row.file);
          }} onAccept={(row) => {
            if (!row.file) return;
            void rispondiIncompleto(row.file, true).then((saved) => {
              if (!saved) return;
              setBatch((current) => current?.map((item) => item.key === row.key ? { ...item, stato: "fatto", incompleto: false, dettaglio: "Contratto inserito.", file: undefined } : item) ?? null);
            });
          }} onSkip={(row) => {
            setBatch((current) => current?.map((item) => item.key === row.key ? { ...item, stato: "scartato", incompleto: false, dettaglio: "Contratto non inserito.", file: undefined } : item) ?? null);
          }} /> : null}
        </section>
      )}
    </div>
  );
}

function BatchReport({
  rows,
  busy,
  onOpen,
  onAccept,
  onSkip,
}: {
  rows: BatchRow[];
  busy: boolean;
  onOpen: (row: BatchRow) => void;
  onAccept: (row: BatchRow) => void;
  onSkip: (row: BatchRow) => void;
}) {
  const done = rows.filter((row) => row.stato === "fatto").length;
  const waiting = rows.filter((row) => row.stato === "da_confermare").length;
  return (
    <div className="mt-4 rounded-[28px] border border-[#14222e]/10 bg-white p-4">
      <p className="text-sm font-medium text-[#14222e]">
        {busy ? `Smistamento in corso: ${done} di ${rows.length}` : `Smistati ${done} di ${rows.length}`}
        {waiting ? `. ${waiting} da confermare` : ""}
      </p>
      <ul className="mt-3 flex flex-col gap-2">
        {rows.map((row) => (
          <li key={row.key} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#f7f3eb] px-3 py-2">
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium text-[#14222e]">{row.nome}</span>
              <span className="block text-xs leading-5 text-[#5e584f]">{row.dettaglio}</span>
            </span>
            {row.incompleto && row.file ? (
              <span className="flex gap-2">
                <button type="button" className="rounded-full bg-[#14222e] px-3 py-1.5 text-xs font-semibold text-white" onClick={() => onAccept(row)}>
                  Inseriscilo
                </button>
                <button type="button" className="rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-[#14222e] ring-1 ring-[#14222e]/15" onClick={() => onSkip(row)}>
                  Non inserirlo
                </button>
              </span>
            ) : row.stato === "da_confermare" && row.file ? (
              <button
                type="button"
                className="rounded-full bg-[#c45c26] px-3 py-1.5 text-xs font-semibold text-white"
                onClick={() => onOpen(row)}
              >
                Conferma
              </button>
            ) : (
              <span className="text-xs font-semibold text-[#1f6b4a]">{row.stato === "fatto" ? "Archiviato" : row.stato === "lettura" ? "Lettura" : row.stato === "attesa" ? "In coda" : ""}</span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function ScelteIniziali() {
  const [mandato, setMandato] = useState(false);
  useEffect(() => {
    setMandato(sessionStorage.getItem("brokerai-mandato-diretto") === "1");
  }, []);
  return (
    <div className="mt-6 flex w-full max-w-xl flex-col gap-3 text-left text-sm leading-6 text-[#14222e]">
      <label className="flex items-start gap-2">
        <input
          type="checkbox"
          className="mt-1"
          checked={mandato}
          onChange={(evento) => {
            const acceso = evento.target.checked;
            setMandato(acceso);
            sessionStorage.setItem("brokerai-mandato-diretto", acceso ? "1" : "0");
          }}
        />
        <span>
          <strong>Mandato diretto.</strong> La compagnia letta è il mandante e questa agenzia distribuisce la polizza. Non chiede altro sul mandato. Se sul documento i riferimenti dell&apos;agenzia sono quelli di questa agenzia, il mandato diretto vale anche senza la spunta.
        </span>
      </label>
    </div>
  );
}

function mimeOf(file: File) {
  const name = file.name.toLowerCase();
  if (file.type === "application/pdf" || name.endsWith(".pdf")) return "application/pdf";
  if (file.type === "image/png" || name.endsWith(".png")) return "image/png";
  if (file.type === "image/jpeg" || file.type === "image/jpg" || name.endsWith(".jpg") || name.endsWith(".jpeg")) {
    return "image/jpeg";
  }
  return "";
}

function PdfIcon() {
  return (
    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M7 3.5h6.2L19 9.2V20a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 6 20V5A1.5 1.5 0 0 1 7.5 3.5H7Z"
        stroke="currentColor"
        strokeWidth="1.6"
      />
      <path d="M13 3.8V9h5.1" stroke="currentColor" strokeWidth="1.6" />
      <path d="M8.5 15.5h7M8.5 12.5h4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}
