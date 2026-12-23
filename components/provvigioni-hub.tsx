"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  caricaTabellaAmbitoAction,
  eliminaRegoleAmbitoAction,
  type HubProvvigioni,
} from "@/app/actions/nodi-provvigionali";
import { ProvvigioniTabellaMandato } from "@/components/provvigioni-tabella";
import type { AmbitoProvvigioni, ProvvigioneRiga } from "@/lib/anagrafiche-soggetto-shared";

type Tab = "mandati" | "collaborazioni" | "subagenti";

function etichettaCanale(canale: string) {
  const c = canale.trim();
  if (!c || c.toLowerCase() === "diretto") return "Diretto";
  return `via ${c}`;
}

export function ProvvigioniHub({ hub }: { hub: HubProvvigioni }) {
  const [tab, setTab] = useState<Tab>("mandati");
  const tabs: Array<{ id: Tab; label: string; count: number }> = [
    { id: "mandati", label: "Mandati Diretti", count: hub.mandati.length },
    { id: "collaborazioni", label: "Accordi di Collaborazione", count: hub.collaborazioni.length },
    { id: "subagenti", label: "Collaboratori / Subagenti", count: hub.subagenti.length },
  ];

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Ambiti provvigionali">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`rounded-full px-4 py-2 text-sm font-semibold transition-colors ${
              tab === t.id
                ? "bg-[#14222e] text-white"
                : "bg-white text-[#14222e] ring-1 ring-[#14222e]/15 hover:bg-[#fbf8f2]"
            }`}
          >
            {t.label}
            <span className="ml-2 opacity-70">{t.count}</span>
          </button>
        ))}
      </div>

      {tab === "mandati" ? <SezioneMandati items={hub.mandati} /> : null}
      {tab === "collaborazioni" ? <SezioneCollaborazioni items={hub.collaborazioni} /> : null}
      {tab === "subagenti" ? <SezioneSubagenti items={hub.subagenti} /> : null}
    </div>
  );
}

function SezioneMandati({ items }: { items: HubProvvigioni["mandati"] }) {
  if (!items.length) {
    return (
      <p className="rounded-[28px] border border-dashed border-[#14222e]/15 bg-white px-6 py-8 text-sm text-[#5e584f]">
        Nessun mandato diretto. Carica lo schema dalla scheda Compagnia (Anagrafiche).
      </p>
    );
  }
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {items.map((c) =>
        c.id.startsWith("regola:") ? (
          <div key={c.id} className="rounded-[24px] border border-[#14222e]/10 bg-white px-5 py-5">
            <p className="text-xs font-semibold tracking-[0.16em] text-[#c45c26]">COMPAGNIA</p>
            <h2 className="mt-2 font-serif text-2xl text-[#14222e]">{c.nome}</h2>
            <p className="mt-2 text-sm text-[#5e584f]">{c.nVoci} voci · senza albero nodi</p>
          </div>
        ) : (
          <Link
            key={c.id}
            href={`/provvigioni/${encodeURIComponent(c.id)}`}
            className="rounded-[24px] border border-[#14222e]/10 bg-white px-5 py-5 transition-colors hover:border-[#c45c26]/40 hover:bg-[#fbf8f2]"
          >
            <p className="text-xs font-semibold tracking-[0.16em] text-[#c45c26]">COMPAGNIA</p>
            <h2 className="mt-2 font-serif text-2xl text-[#14222e]">{c.nome}</h2>
            <p className="mt-2 text-sm text-[#5e584f]">
              {c.nVoci > 0 ? `${c.nVoci} voci · apri tabella` : "Apri tabella mandato"}
            </p>
          </Link>
        ),
      )}
    </div>
  );
}

function SezioneCollaborazioni({ items }: { items: HubProvvigioni["collaborazioni"] }) {
  const [aperto, setAperto] = useState<string | null>(items[0]?.partner ?? null);
  if (!items.length) {
    return (
      <p className="rounded-[28px] border border-dashed border-[#14222e]/15 bg-white px-6 py-8 text-sm text-[#5e584f]">
        Nessun accordo di collaborazione. Carica lo schema dalla scheda Intermediario Partner.
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      {items.map((partner) => (
        <div key={partner.partner} className="rounded-[24px] border border-[#14222e]/10 bg-white">
          <button
            type="button"
            className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left"
            onClick={() => setAperto((cur) => (cur === partner.partner ? null : partner.partner))}
          >
            <div>
              <p className="text-xs font-semibold tracking-[0.16em] text-[#c45c26]">INTERMEDIARIO PARTNER</p>
              <h2 className="mt-1 font-serif text-2xl text-[#14222e]">{partner.partner}</h2>
              <p className="mt-1 text-sm text-[#5e584f]">{partner.compagnie.length} compagnie nell&apos;accordo</p>
            </div>
            <span className="text-sm font-semibold text-[#c45c26]">{aperto === partner.partner ? "Chiudi" : "Apri"}</span>
          </button>
          {aperto === partner.partner ? (
            <div className="border-t border-[#14222e]/8 px-5 py-4">
              <ul className="flex flex-col gap-3">
                {partner.compagnie.map((c) => (
                  <CompagniaEspandibile
                    key={`${partner.partner}:${c.nome}`}
                    titolo={c.nome}
                    meta={`${c.nVoci} voci`}
                    ambito="collaborazione"
                    compagnia={c.nome}
                    intermediario={partner.partner}
                  />
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ))}
    </div>
  );
}

function SezioneSubagenti({ items }: { items: HubProvvigioni["subagenti"] }) {
  const [aperto, setAperto] = useState<string | null>(items[0]?.id ?? null);
  if (!items.length) {
    return (
      <p className="rounded-[28px] border border-dashed border-[#14222e]/15 bg-white px-6 py-8 text-sm text-[#5e584f]">
        Nessun collaboratore con aliquote. Carica lo schema dalla scheda Subagente.
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      {items.map((sub) => (
        <div key={sub.id} className="rounded-[24px] border border-[#14222e]/10 bg-white">
          <button
            type="button"
            className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left"
            onClick={() => setAperto((cur) => (cur === sub.id ? null : sub.id))}
          >
            <div>
              <p className="text-xs font-semibold tracking-[0.16em] text-[#c45c26]">SUBAGENTE</p>
              <h2 className="mt-1 font-serif text-2xl text-[#14222e]">{sub.nome}</h2>
              <p className="mt-1 text-sm text-[#5e584f]">{sub.compagnie.length} compagnie assegnate</p>
            </div>
            <span className="text-sm font-semibold text-[#c45c26]">{aperto === sub.id ? "Chiudi" : "Apri"}</span>
          </button>
          {aperto === sub.id ? (
            <div className="border-t border-[#14222e]/8 px-5 py-4">
              <ul className="flex flex-col gap-3">
                {sub.compagnie.map((c) => (
                  <CompagniaEspandibile
                    key={`${sub.id}:${c.nome}`}
                    titolo={c.nome}
                    meta={`${c.nVoci} voci`}
                    badge={etichettaCanale(c.canale)}
                    ambito="subagente"
                    compagnia={c.nome}
                    collaboratoreId={sub.id}
                  />
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ))}
    </div>
  );
}

function CompagniaEspandibile({
  titolo,
  meta,
  badge,
  ambito,
  compagnia,
  intermediario,
  collaboratoreId,
}: {
  titolo: string;
  meta: string;
  badge?: string;
  ambito: AmbitoProvvigioni;
  compagnia: string;
  intermediario?: string;
  collaboratoreId?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [righe, setRighe] = useState<ProvvigioneRiga[] | null>(null);
  const [fonte, setFonte] = useState<string | null>(null);
  const [errore, setErrore] = useState("");
  const [pending, startTransition] = useTransition();
  const [puliziaMsg, setPuliziaMsg] = useState("");

  function carica() {
    setErrore("");
    startTransition(async () => {
      const result = await caricaTabellaAmbitoAction({
        ambito,
        compagnia,
        intermediario,
        collaboratoreId,
      });
      if (!result.ok) {
        setErrore(result.error);
        return;
      }
      setRighe(result.righe);
      setFonte(result.fonteDocumento);
      setOpen(true);
    });
  }

  function rimuoviTest() {
    if (!window.confirm(`Rimuovere le voci importate di «${compagnia}» (${ambito})?`)) return;
    setPuliziaMsg("");
    startTransition(async () => {
      const result = await eliminaRegoleAmbitoAction({
        ambito,
        compagnia,
        intermediario,
        collaboratoreId,
        ancheNodiCompagnia: ambito === "mandato_diretto",
      });
      if (!result.ok) {
        setErrore(result.error);
        return;
      }
      setPuliziaMsg(result.message);
      setRighe([]);
      router.refresh();
    });
  }

  const titoloTabella = useMemo(() => {
    if (ambito === "collaborazione") return `Accordo · ${intermediario} · ${compagnia}`;
    if (ambito === "subagente") return `Subagente · ${compagnia}`;
    return `Mandato · ${compagnia}`;
  }, [ambito, compagnia, intermediario]);

  return (
    <li className="rounded-2xl bg-[#fbf8f2] px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-medium text-[#14222e]">{titolo}</p>
          {badge ? (
            <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold tracking-wide text-[#5e584f] ring-1 ring-[#14222e]/10">
              {badge}
            </span>
          ) : null}
          <span className="text-sm text-[#5e584f]">{meta}</span>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              if (open) setOpen(false);
              else void carica();
            }}
            className="rounded-full bg-[#14222e] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60"
          >
            {pending ? "Carico…" : open ? "Nascondi tabella" : "Mostra tabella"}
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() => void rimuoviTest()}
            className="rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-[#8a3d16] ring-1 ring-[#c45c26]/30"
          >
            Rimuovi import
          </button>
        </div>
      </div>
      {errore ? (
        <p className="mt-2 text-sm text-[#8a3d16]" role="alert">
          {errore}
        </p>
      ) : null}
      {puliziaMsg ? (
        <p className="mt-2 text-sm text-[#1f6b4a]" role="status">
          {puliziaMsg}
        </p>
      ) : null}
      {open && righe ? (
        <div className="mt-3">
          {fonte ? <p className="mb-2 text-xs text-[#5e584f]">Fonte: {fonte}</p> : null}
          <ProvvigioniTabellaMandato
            righe={righe}
            mostraCompagnia={false}
            mostraCanale={ambito === "subagente"}
            titolo={titoloTabella}
          />
        </div>
      ) : null}
    </li>
  );
}
