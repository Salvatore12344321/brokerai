"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { assignPolicyCga } from "@/app/actions/set-informativi";

export type CgaOption = {
  id: string;
  label: string;
  compagnia: string;
};

function compagniaCompatibile(salvata: string, dellaPolizza: string) {
  const fold = (value: string) =>
    value
      .toLocaleLowerCase("it-IT")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9/]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  const left = fold(salvata);
  const right = fold(dellaPolizza);
  if (!left || !right) return false;
  if (left === right) return true;
  const partiSinistra = left.split("/").map((part) => part.trim()).filter(Boolean);
  const partiDestra = right.split("/").map((part) => part.trim()).filter(Boolean);
  return (
    left.includes(right) ||
    right.includes(left) ||
    partiSinistra.some((part) => partiDestra.some((altra) => part === altra || part.includes(altra) || altra.includes(part)))
  );
}

export function PolicyCgaEditor({
  polizzaId,
  currentId,
  compagnia,
  sets,
}: {
  polizzaId: string;
  currentId: string;
  compagnia: string;
  sets: CgaOption[];
}) {
  const router = useRouter();
  const disponibili = useMemo(
    () => sets.filter((set) => !compagnia.trim() || compagniaCompatibile(set.compagnia, compagnia)),
    [sets, compagnia],
  );
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(currentId);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const libreriaHref = compagnia.trim()
    ? `/libreria?compagnia=${encodeURIComponent(compagnia.trim())}`
    : "/libreria";

  async function save() {
    setPending(true);
    setError(null);
    setMessage(null);
    const result = await assignPolicyCga(polizzaId, value);
    setPending(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setMessage(result.message);
    router.refresh();
  }

  return (
    <div className="mt-2 max-w-xs">
      <button
        type="button"
        className="text-xs font-medium text-[#c45c26] underline-offset-2 hover:underline"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        {open ? "Chiudi" : currentId ? "Cambia fascicolo" : "Inserisci fascicolo"}
      </button>
      {open ? (
        <div className="mt-2 flex flex-col gap-2">
          {disponibili.length === 0 ? (
            <p className="text-xs leading-5 text-[#5e584f]">
              Nessun fascicolo di questa compagnia in libreria. Caricalo dalla{" "}
              <Link className="font-medium text-[#c45c26] underline-offset-2 hover:underline" href={libreriaHref}>
                Libreria
              </Link>
              , poi sceglilo qui.
            </p>
          ) : (
            <>
              <p className="text-xs leading-5 text-[#5e584f]">
                Solo i fascicoli della compagnia di questa polizza.
              </p>
              <select
                className="rounded-xl border border-[#14222e]/15 bg-white px-3 py-2 text-xs text-[#14222e]"
                value={disponibili.some((set) => set.id === value) ? value : ""}
                aria-label="Fascicolo CGA"
                onChange={(event) => setValue(event.target.value)}
              >
                <option value="">Nessun fascicolo</option>
                {disponibili.map((set) => (
                  <option key={set.id} value={set.id}>
                    {set.label}
                  </option>
                ))}
              </select>
            </>
          )}
          <button
            type="button"
            disabled={pending || disponibili.length === 0}
            className="w-fit rounded-full bg-[#14222e] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60"
            onClick={() => void save()}
          >
            {pending ? "Salvataggio…" : "Salva CGA"}
          </button>
          {error ? (
            <p className="text-xs font-medium text-[#9f1d1d]" role="alert">
              {error}
            </p>
          ) : null}
          {message ? (
            <p className="text-xs font-medium text-[#1f6b4a]" role="status">
              {message}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
