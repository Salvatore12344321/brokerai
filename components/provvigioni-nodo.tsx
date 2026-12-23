"use client";

import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import type {
  BaseCalcoloNodo,
  NodoProvvigionaleTipo,
  StatoValoreNodo,
} from "@/lib/nodi-provvigionali-shared";

export type ProvvigioniNodoData = {
  label: string;
  tipo: NodoProvvigionaleTipo | "radice";
  macroArea: string | null;
  linea: string | null;
  percNuova: number | null;
  percRinnovo: number | null;
  percNuovaEreditata: boolean;
  percRinnovoEreditata: boolean;
  /** Range % sui prodotti discendenti (macro-area). */
  percNuovaRange?: { min: number; max: number } | null;
  percRinnovoRange?: { min: number; max: number } | null;
  prodottiConAliquota?: number;
  polizzeCount: number;
  premiTotali: number;
  figliCount: number;
  collapsed: boolean;
  highlighted: boolean;
  dropTarget?: boolean;
  virtual?: boolean;
  direction: "LR" | "TB";
  statoValore?: StatoValoreNodo;
  baseCalcolo?: BaseCalcoloNodo;
  valoreTestuale?: string | null;
  daVerificare?: boolean;
  citazione?: string | null;
  pagina?: number | null;
};

export type ProvvigioniFlowNode = Node<ProvvigioniNodoData, "provvigioni">;

const tipoColore: Record<string, string> = {
  radice: "#14222e",
  compagnia: "#c45c26",
  area: "#8a5a2b",
  ramo: "#3d6b5a",
  sottoramo: "#5e584f",
  prodotto: "#2f4f6b",
  variante: "#6b3d5a",
};

export function ProvvigioniNodo({ data, selected }: NodeProps<ProvvigioniFlowNode>) {
  const accent = tipoColore[data.tipo] ?? "#14222e";
  const target = data.direction === "LR" ? Position.Left : Position.Top;
  const source = data.direction === "LR" ? Position.Right : Position.Bottom;
  const title = nodeTitle(data);

  if (data.tipo === "area") {
    return (
      <div
        className={`box-border h-[64px] w-[220px] rounded-lg border bg-[#fffcf7] px-3 py-1.5 ${
          data.dropTarget
            ? "border-[#1f6b4a] ring-2 ring-[#1f6b4a]/35"
            : selected || data.highlighted
              ? "border-[#c45c26]"
              : "border-[#14222e]/12"
        } ${data.highlighted && !data.dropTarget ? "ring-2 ring-[#c45c26]/25" : ""}`}
        style={{ borderLeftWidth: 3, borderLeftColor: accent }}
        title={title}
      >
        <Handle type="target" position={target} className="!border-0 !bg-[#c45c26] !h-1.5 !w-1.5" />
        <div className="flex h-full flex-col justify-center gap-0.5">
          <div className="flex items-baseline justify-between gap-2">
            <p className="font-serif text-[13px] leading-tight text-[#14222e]">{data.label}</p>
            <span className="shrink-0 text-[10px] text-[#8a8175]">{data.collapsed ? "+" : "−"}</span>
          </div>
          <div className="flex items-baseline justify-between gap-2 text-[11px] tabular-nums text-[#5e584f]">
            <span>
              <strong className="font-semibold text-[#14222e]">{data.polizzeCount}</strong> pol.
            </span>
            <span className="font-semibold text-[#14222e]">{formatEuro(data.premiTotali)}</span>
          </div>
          <p className="text-[10px] tabular-nums text-[#8a6a4a]">
            {formatRange("N", data.percNuovaRange)} · {formatRange("R", data.percRinnovoRange)}
            {data.prodottiConAliquota ? ` · ${data.prodottiConAliquota} prod.` : ""}
          </p>
        </div>
        <Handle type="source" position={source} className="!border-0 !bg-[#c45c26] !h-1.5 !w-1.5" />
      </div>
    );
  }

  if (data.tipo === "ramo") {
    return (
      <div
        className={`box-border h-[52px] w-[200px] rounded-md border bg-white px-2.5 py-1 ${
          data.dropTarget
            ? "border-[#1f6b4a] bg-[#eef6f1] ring-2 ring-[#1f6b4a]/40"
            : selected || data.highlighted
              ? "border-[#3d6b5a]"
              : "border-[#14222e]/10"
        } ${data.highlighted && !data.dropTarget ? "ring-2 ring-[#3d6b5a]/20" : ""}`}
        style={{ borderLeftWidth: 3, borderLeftColor: accent }}
        title={title}
      >
        <Handle type="target" position={target} className="!border-0 !bg-[#c45c26] !h-1.5 !w-1.5" />
        <div className="flex h-full flex-col justify-center gap-0.5">
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-[12px] font-medium leading-tight text-[#14222e]">{data.label}</p>
            <span className="shrink-0 text-[10px] text-[#8a8175]">{data.collapsed ? "+" : "−"}</span>
          </div>
          <div className="flex items-baseline justify-between gap-2 text-[10px] tabular-nums text-[#5e584f]">
            <span>
              {data.polizzeCount} pol. · {formatEuro(data.premiTotali)}
              {data.prodottiConAliquota ? ` · ${data.prodottiConAliquota} prod.` : ""}
            </span>
            <span className="text-[#3d6b5a]">
              {formatRange("N", data.percNuovaRange)} · {formatRange("R", data.percRinnovoRange)}
            </span>
          </div>
        </div>
        <Handle type="source" position={source} className="!border-0 !bg-[#c45c26] !h-1.5 !w-1.5" />
      </div>
    );
  }

  if (data.tipo === "prodotto" || data.tipo === "variante" || data.tipo === "sottoramo") {
    const daVerificare =
      data.daVerificare || data.linea === "non_classificato" || data.macroArea === "Non classificato";
    return (
      <div
        className={`box-border h-[72px] w-[200px] rounded-md border bg-white px-2.5 py-1.5 ${
          selected || data.highlighted ? "border-[#c45c26]" : "border-[#14222e]/10"
        } ${data.highlighted ? "ring-2 ring-[#c45c26]/25" : ""} ${
          daVerificare ? "bg-[#fff8f0]" : ""
        }`}
        style={{ borderLeftWidth: 3, borderLeftColor: daVerificare ? "#c45c26" : accent }}
        title={title}
      >
        <Handle type="target" position={target} className="!border-0 !bg-[#c45c26] !h-1.5 !w-1.5" />
        <div className="flex h-full flex-col justify-center gap-0.5">
          <div className="flex items-start justify-between gap-1">
            <p className="text-[12px] font-medium leading-tight text-[#14222e] line-clamp-2">{data.label}</p>
            {daVerificare ? (
              <span
                className="nopan nodrag shrink-0 rounded bg-[#f8ece4] px-1 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-[#9a4e22]"
                title="Da verificare"
              >
                ?
              </span>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-1 text-[10px]">
            <ValoreBadges data={data} />
            <BaseCalcoloHint base={data.baseCalcolo} />
          </div>
        </div>
        <Handle type="source" position={source} className="!border-0 !bg-[#c45c26] !h-1.5 !w-1.5" />
      </div>
    );
  }

  return (
    <div
      className={`min-w-[200px] max-w-[280px] rounded-2xl border bg-white px-3 py-2.5 shadow-[0_8px_20px_rgba(20,34,46,0.06)] ${
        selected || data.highlighted ? "border-[#c45c26]" : "border-[#14222e]/12"
      } ${data.highlighted ? "ring-2 ring-[#c45c26]/35" : ""}`}
      style={{ borderLeftWidth: 4, borderLeftColor: accent }}
      title={title}
    >
      <Handle type="target" position={target} className="!bg-[#c45c26]" />
      <p className="text-[10px] font-semibold uppercase tracking-[0.14em]" style={{ color: accent }}>
        {data.tipo}
        {data.figliCount > 0 ? (data.collapsed ? " · +" : " · −") : ""}
      </p>
      <p className="mt-1 font-serif text-[15px] leading-5 text-[#14222e]" title={data.label}>
        {data.label}
      </p>
      {!data.virtual ? (
        <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
          <span className="rounded-full bg-[#f3eee4] px-2 py-0.5 font-medium text-[#5e584f]">
            {data.polizzeCount} polizze
          </span>
          <span className="rounded-full bg-[#f3eee4] px-2 py-0.5 font-medium text-[#5e584f]">
            {formatEuro(data.premiTotali)}
          </span>
        </div>
      ) : null}
      <Handle type="source" position={source} className="!bg-[#c45c26]" />
    </div>
  );
}

function nodeTitle(data: ProvvigioniNodoData) {
  const parts = [data.label];
  if (data.pagina != null || data.citazione) {
    const cit = data.citazione ? trimTesto(data.citazione, 120) : "";
    parts.push(data.pagina != null ? `Pag. ${data.pagina}${cit ? ` — ${cit}` : ""}` : cit);
  }
  if (data.valoreTestuale && data.statoValore && data.statoValore !== "percentuale") {
    parts.push(data.valoreTestuale);
  }
  return parts.filter(Boolean).join("\n");
}

function ValoreBadges({ data }: { data: ProvvigioniNodoData }) {
  const stato = data.statoValore ?? "percentuale";
  if (stato === "riservato_direzione") {
    return (
      <span className="rounded-full bg-[#f3eee4] px-2 py-0.5 font-semibold text-[#8a5a2b]" title="Riservato Direzione">
        Riservato Dir.
      </span>
    );
  }
  if (stato === "non_disponibile") {
    return (
      <span className="rounded-full bg-[#f3eee4] px-2 py-0.5 font-semibold text-[#8a8175]" title="Non disponibile">
        ND
      </span>
    );
  }
  if (stato === "formula") {
    const testo = trimTesto(data.valoreTestuale || "Formula", 28);
    return (
      <span
        className="rounded-full bg-[#eef2f6] px-2 py-0.5 font-semibold text-[#2f4f6b]"
        title={data.valoreTestuale || "Formula"}
      >
        {testo}
      </span>
    );
  }
  if (stato === "fisso_euro" && data.valoreTestuale) {
    return (
      <span className="rounded-full bg-[#e7f2ea] px-2 py-0.5 font-semibold text-[#1f6b4a]" title={data.valoreTestuale}>
        {trimTesto(data.valoreTestuale, 24)}
      </span>
    );
  }
  return (
    <>
      <PercBadge label="N" value={data.percNuova} ereditata={data.percNuovaEreditata} />
      <PercBadge label="R" value={data.percRinnovo} ereditata={data.percRinnovoEreditata} />
    </>
  );
}

function BaseCalcoloHint({ base }: { base?: BaseCalcoloNodo }) {
  if (base === "imponibile") {
    return <span className="rounded bg-[#f3eee4] px-1 py-0.5 text-[9px] font-medium text-[#8a8175]">Imp.</span>;
  }
  if (base === "lordo") {
    return <span className="rounded bg-[#f3eee4] px-1 py-0.5 text-[9px] font-medium text-[#8a8175]">Lordo</span>;
  }
  return null;
}

function formatRange(label: string, range?: { min: number; max: number } | null) {
  if (!range) return `${label} —`;
  if (range.min === range.max) return `${label} ${formatPerc(range.min)}%`;
  return `${label} ${formatPerc(range.min)}–${formatPerc(range.max)}%`;
}

function PercBadge({ label, value, ereditata }: { label: string; value: number | null; ereditata: boolean }) {
  if (value == null) {
    return <span className="rounded-full bg-[#f3eee4] px-2 py-0.5 text-[#8a8175]">{label} —</span>;
  }
  return (
    <span
      className={`rounded-full px-2 py-0.5 font-semibold ${
        ereditata ? "bg-[#f8efe6] text-[#9a4e22]" : "bg-[#e7f2ea] text-[#1f6b4a]"
      }`}
      title={ereditata ? "Ereditata dal padre" : "Definita su questo nodo"}
    >
      {label} {formatPerc(value)}%{ereditata ? " ↓" : ""}
    </span>
  );
}

function formatPerc(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/\.?0+$/, "");
}

function formatEuro(value: number) {
  return new Intl.NumberFormat("it-IT", {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: 0,
  }).format(value || 0);
}

function trimTesto(value: string, max: number) {
  const t = value.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  return `${t.slice(0, max - 1)}…`;
}
