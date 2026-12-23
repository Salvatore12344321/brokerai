"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import {
  Background,
  Controls,
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Edge,
} from "@xyflow/react";
import dagre from "@dagrejs/dagre";
import "@xyflow/react/dist/style.css";
import {
  aggiornaNodoAction,
  caricaAlberoCompagniaAction,
  collegaProdottiCompagniaAction,
  creaSottoramoAction,
  eliminaNodoAction,
  rielaboraMandatiEsistenti,
  spostaNodoAction,
  statsPolizzePeriodoAction,
  type StatsNodoPeriodo,
} from "@/app/actions/nodi-provvigionali";
import { ProvvigioniNodo, type ProvvigioniFlowNode } from "@/components/provvigioni-nodo";
import {
  NODI_TIPI,
  type NodoProvvigionaleAlbero,
  type NodoProvvigionaleTipo,
} from "@/lib/nodi-provvigionali-shared";
import {
  getLineaByNomeOrId,
  MACRO_AREE_STANDARD,
  lineeDiMacroArea,
  normalizzaLineaId,
} from "@/lib/tassonomia-prodotti";

const nodeTypes = { provvigioni: ProvvigioniNodo };
const NODE_W = 200;
const NODE_H = 72;
const AREA_W = 220;
const AREA_H = 64;
const LINEA_W = 200;
const LINEA_H = 52;

type PeriodoKey = "anno_corrente" | "anno_precedente" | "ultimi_12";

type FlowNode = ProvvigioniFlowNode;

export function ProvvigioniMappaCompagnia({ radiceIniziale }: { radiceIniziale: NodoProvvigionaleAlbero }) {
  return (
    <ReactFlowProvider>
      <MappaCompagnia radiceIniziale={radiceIniziale} />
    </ReactFlowProvider>
  );
}

export default ProvvigioniMappaCompagnia;

function MappaCompagnia({ radiceIniziale }: { radiceIniziale: NodoProvvigionaleAlbero }) {
  const { fitView, getIntersectingNodes } = useReactFlow();
  const [radice, setRadice] = useState(radiceIniziale);
  const [expanded, setExpanded] = useState<Set<string>>(() => expandedSoloMacro(radiceIniziale));
  const [ricerca, setRicerca] = useState("");
  const [selezionato, setSelezionato] = useState<NodoProvvigionaleAlbero | null>(null);
  const [messaggio, setMessaggio] = useState("");
  const [errore, setErrore] = useState("");
  const [pending, startTransition] = useTransition();
  const [busyTop, setBusyTop] = useState(false);
  const [periodo, setPeriodo] = useState<PeriodoKey>("anno_corrente");
  const [statsDirette, setStatsDirette] = useState<Record<string, StatsNodoPeriodo>>({});
  const [dropTargets, setDropTargets] = useState<Set<string>>(() => new Set());
  const [menuSposta, setMenuSposta] = useState<{ prodottoId: string; x: number; y: number } | null>(null);
  const focusAfterExpand = useRef<string | null>(null);
  const collegaFatto = useRef(false);
  const hoverMacroRef = useRef<{ id: string; since: number } | null>(null);
  const dragSnapshotRef = useRef<NodoProvvigionaleAlbero | null>(null);

  useEffect(() => {
    setRadice(radiceIniziale);
    setExpanded(expandedSoloMacro(radiceIniziale));
    collegaFatto.current = false;
  }, [radiceIniziale.id]);

  const byId = useMemo(() => indexAlbero([radice]), [radice]);
  const range = useMemo(() => rangePeriodo(periodo), [periodo]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const result = await statsPolizzePeriodoAction({
        compagnia: radice.compagnia || radice.nome,
        from: range.from,
        to: range.to,
      });
      if (cancelled) return;
      if (result.ok) setStatsDirette(result.byNodo);
      else setStatsDirette({});
    })();
    return () => {
      cancelled = true;
    };
  }, [radice.compagnia, radice.nome, radice.id, range.from, range.to]);

  const statsAggregati = useMemo(() => rollupStats(radice, statsDirette), [radice, statsDirette]);
  const percAggregati = useMemo(() => rollupPerc(radice), [radice]);

  const matches = useMemo(() => {
    const q = ricerca.trim().toLocaleLowerCase("it-IT");
    if (!q) return new Set<string>();
    const hit = new Set<string>();
    for (const [id, node] of byId) {
      const blob = `${node.nome} ${node.macroAreaStandard ?? ""} ${node.lineaStandard ?? ""} ${node.condizioniMatching ?? ""}`
        .toLocaleLowerCase("it-IT");
      if (blob.includes(q)) hit.add(id);
    }
    return hit;
  }, [byId, ricerca]);

  useEffect(() => {
    if (!matches.size) return;
    // In ricerca: apri solo il percorso del primo match (max macro + linea).
    const first = [...matches][0];
    const node = byId.get(first);
    if (!node) return;
    setExpanded(expandAccordion(radice, byId, node, new Set()));
    focusAfterExpand.current = node.parentId || node.id;
  }, [matches, byId, radice]);

  const { nodes: layoutNodes, edges: layoutEdges } = useMemo(
    () => buildFlowCompagnia(radice, expanded, matches, statsAggregati, percAggregati, dropTargets),
    [radice, expanded, matches, statsAggregati, percAggregati, dropTargets],
  );

  const [nodes, setNodes, onNodesChange] = useNodesState<FlowNode>(layoutNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(layoutEdges);

  useEffect(() => {
    setNodes(layoutNodes);
    setEdges(layoutEdges);
    const focusId = focusAfterExpand.current;
    focusAfterExpand.current = null;
    const t = window.setTimeout(() => {
      if (focusId) {
        const ids = [focusId, ...collectVisibleDescendants(focusId, layoutNodes, layoutEdges)];
        // Solo se sotto il nodo c'è qualcosa di visibile (altrimenti la camera “salta” a vuoto).
        if (ids.length > 1) {
          fitView({ nodes: ids.map((id) => ({ id })), padding: 0.28, duration: 420, maxZoom: 1.05 });
        }
        return;
      }
    }, 40);
    return () => window.clearTimeout(t);
  }, [layoutNodes, layoutEdges, setNodes, setEdges, fitView]);

  // Fit iniziale una sola volta.
  const didFit = useRef(false);
  useEffect(() => {
    if (didFit.current || !layoutNodes.length) return;
    didFit.current = true;
    const t = window.setTimeout(() => fitView({ padding: 0.22, duration: 320, maxZoom: 1.05 }), 60);
    return () => window.clearTimeout(t);
  }, [layoutNodes, fitView]);

  const onNodeClick = useCallback(
    (_: React.MouseEvent, node: FlowNode) => {
      const alberoNodo = byId.get(node.id) ?? null;
      setSelezionato(alberoNodo);
      if (!alberoNodo) return;
      if (alberoNodo.tipo === "area" || alberoNodo.tipo === "ramo" || alberoNodo.tipo === "compagnia") {
        setExpanded((prev) => expandAccordion(radice, byId, alberoNodo, prev));
        const opening = !expanded.has(alberoNodo.id);
        if (opening && (alberoNodo.tipo === "area" || alberoNodo.tipo === "ramo")) {
          focusAfterExpand.current = alberoNodo.id;
        }
        if (opening && alberoNodo.tipo === "area") {
          const prodotti = flattenAlbero(alberoNodo).filter(
            (n) => n.tipo === "prodotto" || n.tipo === "variante",
          );
          setMessaggio(
            prodotti.length
              ? `«${alberoNodo.nome}»: ${prodotti.length} prodotti · ${prodotti.filter((p) => p.percNuovaEffettiva != null || p.percRinnovoEffettiva != null).length} con aliquota.`
              : `«${alberoNodo.nome}»: linee aperte. Se non vedi prodotti, usa «Collega prodotti» o «Rielabora mandati».`,
          );
        }
      }
    },
    [byId, radice, expanded],
  );

  const onNodeDoubleClick = useCallback(
    (_: React.MouseEvent, node: FlowNode) => {
      // Doppio click: stesso comportamento del clic (compatibilità).
      const alberoNodo = byId.get(node.id);
      if (!alberoNodo) return;
      if (alberoNodo.tipo === "area" || alberoNodo.tipo === "ramo" || alberoNodo.tipo === "compagnia") {
        setExpanded((prev) => expandAccordion(radice, byId, alberoNodo, prev));
      }
    },
    [byId, radice],
  );

  const eseguiSpostamento = useCallback(
    async (prodottoId: string, destinazioneId: string) => {
      const dragged = byId.get(prodottoId);
      const targetNode = byId.get(destinazioneId);
      if (!dragged || !targetNode) return;
      if (dragged.parentId === destinazioneId) return;
      if (!(dragged.tipo === "prodotto" || dragged.tipo === "variante" || dragged.tipo === "sottoramo")) return;

      const snapshot = cloneAlbero(radice);
      dragSnapshotRef.current = snapshot;
      const lineaId =
        targetNode.tipo === "ramo"
          ? normalizzaLineaId(targetNode.lineaStandard || targetNode.nome)
          : null;
      const macro =
        targetNode.tipo === "ramo"
          ? targetNode.macroAreaStandard ||
            (targetNode.parentId ? byId.get(targetNode.parentId)?.macroAreaStandard : null) ||
            null
          : targetNode.macroAreaStandard || targetNode.nome;

      // Aggiornamento ottimistico: sposta sotto ramo (o area → prima linea se già figlia).
      let parentDest = destinazioneId;
      if (targetNode.tipo === "area") {
        const primaLinea = targetNode.children.find((c) => c.tipo === "ramo");
        if (primaLinea) parentDest = primaLinea.id;
      }
      setRadice((prev) =>
        spostaNodoLocale(prev, prodottoId, parentDest, {
          macroAreaStandard: typeof macro === "string" ? macro : null,
          lineaStandard:
            lineaId ||
            (parentDest !== destinazioneId
              ? normalizzaLineaId(byId.get(parentDest)?.lineaStandard || byId.get(parentDest)?.nome || "")
              : null) ||
            null,
        }),
      );
      setDropTargets(new Set());
      setErrore("");
      setMessaggio(`Prodotto «${dragged.nome}» spostato sotto «${targetNode.nome}».`);

      const result = await spostaNodoAction(prodottoId, destinazioneId);
      if (!result.ok) {
        if (dragSnapshotRef.current) setRadice(dragSnapshotRef.current);
        setErrore(result.error);
        setMessaggio("");
        return;
      }
      startTransition(() => {
        void ricarica({ assicuraTassonomia: false });
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [byId, radice],
  );

  const onNodeDragStart = useCallback(
    (_event: MouseEvent | TouchEvent, node: FlowNode) => {
      const dragged = byId.get(node.id);
      if (!dragged) return;
      if (!(dragged.tipo === "prodotto" || dragged.tipo === "variante" || dragged.tipo === "sottoramo")) return;
      setMenuSposta(null);
      const targets = new Set<string>();
      for (const n of byId.values()) {
        if (n.tipo === "ramo" && n.id !== dragged.parentId) targets.add(n.id);
      }
      setDropTargets(targets);
      hoverMacroRef.current = null;
    },
    [byId],
  );

  const onNodeDrag = useCallback(
    (_event: MouseEvent | TouchEvent, node: FlowNode) => {
      const dragged = byId.get(node.id);
      if (!dragged) return;
      if (!(dragged.tipo === "prodotto" || dragged.tipo === "variante" || dragged.tipo === "sottoramo")) return;

      const hits = getIntersectingNodes(node);
      const overMacro = hits.find((n) => n.data?.tipo === "area");
      if (overMacro && !expanded.has(overMacro.id)) {
        const prev = hoverMacroRef.current;
        const now = Date.now();
        if (!prev || prev.id !== overMacro.id) {
          hoverMacroRef.current = { id: overMacro.id, since: now };
        } else if (now - prev.since >= 350) {
          const macro = byId.get(overMacro.id);
          if (macro) {
            setExpanded((curr) => {
              const next = new Set(curr);
              next.add(radice.id);
              next.add(macro.id);
              for (const child of macro.children) {
                if (child.tipo === "ramo") next.add(child.id);
              }
              return next;
            });
            const targets = new Set<string>();
            for (const n of byId.values()) {
              if (n.tipo === "ramo" && n.id !== dragged.parentId) targets.add(n.id);
            }
            for (const child of macro.children) {
              if (child.tipo === "ramo") targets.add(child.id);
            }
            setDropTargets(targets);
          }
          hoverMacroRef.current = { id: overMacro.id, since: now };
        }
      } else {
        hoverMacroRef.current = null;
      }

      const overLinea = hits.find((n) => n.data?.tipo === "ramo");
      if (overLinea) {
        setDropTargets((prev) => {
          const next = new Set(prev);
          // Mantieni tutte le linee valide evidenziate, ma la corrente resta nel set.
          next.add(overLinea.id);
          return next;
        });
      }
    },
    [byId, expanded, getIntersectingNodes, radice.id],
  );

  const onNodeDragStop = useCallback(
    (_event: MouseEvent | TouchEvent, node: FlowNode) => {
      hoverMacroRef.current = null;
      const dragged = byId.get(node.id);
      if (!dragged) {
        setDropTargets(new Set());
        return;
      }
      if (!(dragged.tipo === "prodotto" || dragged.tipo === "variante" || dragged.tipo === "sottoramo")) {
        setDropTargets(new Set());
        return;
      }
      const hits = getIntersectingNodes(node).filter((n) => {
        if (n.id === node.id) return false;
        const t = n.data?.tipo;
        return t === "area" || t === "ramo";
      });
      // Preferisci una Linea Prodotto se presente nell'intersezione.
      const target = hits.find((n) => n.data?.tipo === "ramo") || hits[0];
      setDropTargets(new Set());
      if (!target) return;
      if (dragged.parentId === target.id) return;
      void eseguiSpostamento(node.id, target.id);
    },
    [byId, getIntersectingNodes, eseguiSpostamento],
  );

  const onNodeContextMenu = useCallback(
    (event: React.MouseEvent, node: FlowNode) => {
      const alberoNodo = byId.get(node.id);
      if (!alberoNodo) return;
      if (!(alberoNodo.tipo === "prodotto" || alberoNodo.tipo === "variante" || alberoNodo.tipo === "sottoramo")) {
        return;
      }
      event.preventDefault();
      setSelezionato(alberoNodo);
      setMenuSposta({ prodottoId: node.id, x: event.clientX, y: event.clientY });
    },
    [byId],
  );

  async function ricarica(opts?: { assicuraTassonomia?: boolean; apriPrimaConProdotti?: boolean }) {
    const compagniaId = radice.id;
    const albero = await caricaAlberoCompagniaAction(compagniaId, {
      // Dopo rielabora/raggruppa lo schema c'è già: evita seed lungo che faceva fallire il reload.
      assicuraTassonomia: opts?.assicuraTassonomia === true,
    });
    if (!albero.ok) {
      setErrore(albero.error);
      return false;
    }
    setRadice(albero.radice);
    const prodotti = flattenAlbero(albero.radice).filter(eNodoProdottoVisibile);
    const conPerc = prodotti.filter((p) => p.percNuovaEffettiva != null || p.percRinnovoEffettiva != null);
    const sottoMacro = prodotti.filter((p) => {
      let cur = p.parentId ? flattenAlbero(albero.radice).find((n) => n.id === p.parentId) : null;
      while (cur) {
        if (cur.tipo === "area") return true;
        cur = cur.parentId ? flattenAlbero(albero.radice).find((n) => n.id === cur!.parentId) : null;
      }
      return false;
    });

    if (opts?.apriPrimaConProdotti) {
      const areaConProdotti = albero.radice.children.find(
        (a) => a.tipo === "area" && flattenAlbero(a).some(eNodoProdottoVisibile),
      );
      if (areaConProdotti) {
        const next = new Set<string>([albero.radice.id, areaConProdotti.id]);
        for (const child of areaConProdotti.children) {
          if (child.tipo === "ramo") next.add(child.id);
        }
        setExpanded(next);
        focusAfterExpand.current = areaConProdotti.id;
        setSelezionato(areaConProdotti);
        setMessaggio(
          (prev) =>
            `${prev ? `${prev} · ` : ""}${prodotti.length} prodotti (${sottoMacro.length} sotto macro, ${conPerc.length} con %). Aperta «${areaConProdotti.nome}».`,
        );
      } else {
        setExpanded(expandedSoloMacro(albero.radice));
        const orfani = prodotti.length;
        setMessaggio(
          (prev) =>
            `${prev ? `${prev} · ` : ""}${
              orfani
                ? `${orfani} prodotti ancora fuori dalle macro: premi «Collega prodotti».`
                : "Nessun prodotto in albero. Ricarica il mandato/schema PDF in Anagrafiche (scheda compagnia), poi «Rielabora mandati»."
            }`,
        );
      }
    } else {
      setExpanded((prev) => {
        const valid = new Set(flattenAlbero(albero.radice).map((n) => n.id));
        const next = new Set<string>();
        next.add(albero.radice.id);
        for (const id of prev) {
          if (valid.has(id)) next.add(id);
        }
        return next;
      });
      setSelezionato((prev) =>
        prev ? flattenAlbero(albero.radice).find((n) => n.id === prev.id) ?? null : null,
      );
    }
    return true;
  }

  // All'apertura: importa prodotti+% dalle regole e li aggancia sotto le linee.
  useEffect(() => {
    if (collegaFatto.current) return;
    collegaFatto.current = true;
    let cancelled = false;
    void (async () => {
      setBusyTop(true);
      try {
        const result = await collegaProdottiCompagniaAction(radice.id);
        if (cancelled) return;
        if (result.ok) {
          setMessaggio(result.message);
          await ricarica({ assicuraTassonomia: true });
        } else {
          setErrore(result.error);
        }
      } finally {
        if (!cancelled) setBusyTop(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [radice.id]);

  async function onCollegaProdotti() {
    setBusyTop(true);
    setErrore("");
    setMessaggio("");
    try {
      const result = await collegaProdottiCompagniaAction(radice.id);
      if (!result.ok) {
        setErrore(result.error);
        return;
      }
      setMessaggio(result.message);
      const ok = await ricarica({ assicuraTassonomia: true, apriPrimaConProdotti: true });
      if (!ok) {
        window.setTimeout(() => window.location.reload(), 400);
      }
    } catch {
      setErrore("Collegamento prodotti non riuscito.");
    } finally {
      setBusyTop(false);
    }
  }

  async function onRielabora() {
    setBusyTop(true);
    setErrore("");
    setMessaggio("");
    try {
      const result = await rielaboraMandatiEsistenti();
      if (!result.ok) {
        setErrore(result.error);
        return;
      }
      setMessaggio(result.message);
      // Porta i prodotti da eventuali radici omonime sotto questa compagnia, poi apri la mappa.
      const collega = await collegaProdottiCompagniaAction(radice.id);
      if (collega.ok) setMessaggio((prev) => `${prev} · ${collega.message}`);
      const ok = await ricarica({ assicuraTassonomia: true, apriPrimaConProdotti: true });
      if (!ok) {
        window.setTimeout(() => window.location.reload(), 400);
      }
    } catch {
      setErrore("Rielaborazione non riuscita.");
    } finally {
      setBusyTop(false);
    }
  }

  function refreshFromServer() {
    startTransition(() => {
      void ricarica({ assicuraTassonomia: false });
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href="/provvigioni" className="text-sm font-semibold text-[#c45c26]">
            ← Compagnie
          </Link>
          <p className="mt-2 text-xs font-semibold tracking-[0.16em] text-[#c45c26]">ALBERO COMPAGNIA</p>
          <h1 className="mt-1 font-serif text-3xl text-[#14222e]">{radice.nome}</h1>
          <p className="mt-1 text-sm text-[#5e584f]">
            Trascina un prodotto su una Linea Prodotto (le linee valide si evidenziano). Hover ~350&nbsp;ms su una
            macro chiusa per aprirla. Tasto destro o «Sposta in…» nel pannello per spostare senza trascinare.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busyTop || pending}
            onClick={() => void onCollegaProdotti()}
            className="rounded-full bg-[#c45c26] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
          >
            {busyTop ? "Elaborazione…" : "Collega prodotti"}
          </button>
          <button
            type="button"
            disabled={busyTop || pending}
            onClick={() => void onRielabora()}
            className="rounded-full bg-[#14222e] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
          >
            Rielabora mandati
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input
          value={ricerca}
          onChange={(e) => setRicerca(e.target.value)}
          placeholder="Cerca ramo o prodotto…"
          className="min-w-[180px] flex-1 rounded-xl border border-[#14222e]/15 bg-white px-3 py-2 text-sm"
        />
        <label className="flex items-center gap-2 rounded-xl border border-[#14222e]/15 bg-white px-3 py-2 text-sm text-[#14222e]">
          <span className="font-medium text-[#5e584f]">Periodo</span>
          <select
            value={periodo}
            onChange={(e) => setPeriodo(e.target.value as PeriodoKey)}
            className="bg-transparent font-semibold outline-none"
          >
            <option value="anno_corrente">Anno {new Date().getFullYear()}</option>
            <option value="anno_precedente">Anno {new Date().getFullYear() - 1}</option>
            <option value="ultimi_12">Ultimi 12 mesi</option>
          </select>
        </label>
        <button
          type="button"
          onClick={() => {
            setExpanded(expandedSoloMacro(radice));
            focusAfterExpand.current = radice.id;
          }}
          className="rounded-full bg-white px-3 py-2 text-sm font-semibold text-[#14222e] ring-1 ring-[#14222e]/15"
        >
          Solo macro-aree
        </button>
      </div>

      {messaggio ? (
        <p className="rounded-2xl bg-[#e7f2ea] px-4 py-3 text-sm text-[#1f6b4a]" role="status">
          {messaggio}
        </p>
      ) : null}
      {errore ? (
        <p className="rounded-2xl bg-[#fdecec] px-4 py-3 text-sm text-[#9f1d1d]" role="alert">
          {errore}
        </p>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="h-[min(72vh,760px)] overflow-hidden rounded-[28px] border border-[#14222e]/10 bg-[#fbf8f2]">
          <ReactFlow
            nodes={nodes}
            edges={edges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            nodeTypes={nodeTypes}
            onNodeClick={(e, node) => {
              setMenuSposta(null);
              onNodeClick(e, node);
            }}
            onNodeDoubleClick={onNodeDoubleClick}
            onNodeContextMenu={onNodeContextMenu}
            onNodeDragStart={onNodeDragStart}
            onNodeDrag={onNodeDrag}
            onNodeDragStop={onNodeDragStop}
            nodesDraggable
            fitView
            minZoom={0.15}
            maxZoom={1.6}
            proOptions={{ hideAttribution: true }}
            onPaneClick={() => setMenuSposta(null)}
          >
            <Background gap={18} color="#e6dfd3" />
            <MiniMap pannable zoomable nodeColor="#c45c26" maskColor="rgba(243,239,230,0.7)" />
            <Controls showInteractive={false} />
          </ReactFlow>
        </div>

        <PannelloNodo
          nodo={selezionato}
          radice={radice}
          pending={pending}
          onClose={() => setSelezionato(null)}
          onSaved={(msg) => {
            setMessaggio(msg);
            setErrore("");
            refreshFromServer();
          }}
          onError={setErrore}
          onSpostaRapido={(destId) => {
            if (!selezionato) return;
            void eseguiSpostamento(selezionato.id, destId);
          }}
        />
      </div>

      {menuSposta ? (
        <MenuSpostaLinea
          x={menuSposta.x}
          y={menuSposta.y}
          radice={radice}
          prodottoId={menuSposta.prodottoId}
          onClose={() => setMenuSposta(null)}
          onPick={(destId) => {
            setMenuSposta(null);
            void eseguiSpostamento(menuSposta.prodottoId, destId);
          }}
        />
      ) : null}
    </div>
  );
}

function PannelloNodo({
  nodo,
  radice,
  pending,
  onClose,
  onSaved,
  onError,
  onSpostaRapido,
}: {
  nodo: NodoProvvigionaleAlbero | null;
  radice: NodoProvvigionaleAlbero;
  pending: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
  onError: (message: string) => void;
  onSpostaRapido: (destinazioneId: string) => void;
}) {
  const [nome, setNome] = useState("");
  const [tipo, setTipo] = useState<NodoProvvigionaleTipo>("prodotto");
  const [macro, setMacro] = useState("");
  const [linea, setLinea] = useState("");
  const [condizioni, setCondizioni] = useState("");
  const [percNuova, setPercNuova] = useState("");
  const [percRinnovo, setPercRinnovo] = useState("");
  const [nuovoNome, setNuovoNome] = useState("");
  const [nuovoTipo, setNuovoTipo] = useState<NodoProvvigionaleTipo>("prodotto");
  const [padreId, setPadreId] = useState("");
  const [busy, setBusy] = useState(false);

  const opzioniPadre = useMemo(() => {
    if (!nodo || nodo.tipo === "compagnia") return [];
    const discendenti = new Set(flattenAlbero(nodo).map((n) => n.id));
    return flattenAlbero(radice)
      .filter((n) => n.id !== nodo.id && !discendenti.has(n.id))
      .map((n) => ({
        id: n.id,
        label: `[${n.tipo}] ${n.nome}`,
      }));
  }, [nodo, radice]);

  const lineeDestinazione = useMemo(() => elencoLineeDestinazione(radice, nodo?.parentId ?? null), [radice, nodo]);

  useEffect(() => {
    if (!nodo) return;
    setNome(nodo.nome);
    setTipo(nodo.tipo);
    setMacro(nodo.macroAreaStandard ?? "");
    setLinea(
      normalizzaLineaId(nodo.lineaStandard) ||
        normalizzaLineaId(nodo.tipo === "ramo" ? nodo.nome : null) ||
        nodo.lineaStandard ||
        "",
    );
    setCondizioni(nodo.condizioniMatching ?? "");
    setPercNuova(nodo.percNuova == null ? "" : String(nodo.percNuova));
    setPercRinnovo(nodo.percRinnovo == null ? "" : String(nodo.percRinnovo));
    setNuovoNome("");
    setNuovoTipo(nodo.tipo === "ramo" || nodo.tipo === "area" ? "prodotto" : "variante");
    setPadreId(nodo.parentId ?? "");
  }, [nodo]);

  if (!nodo) {
    return (
      <aside className="rounded-[28px] border border-dashed border-[#14222e]/15 bg-white px-5 py-6 text-sm text-[#5e584f]">
        Seleziona una macro-area, una linea o un prodotto. Puoi anche trascinare un prodotto su un&apos;altra
        postazione.
      </aside>
    );
  }

  async function salva() {
    setBusy(true);
    try {
      const result = await aggiornaNodoAction({
        id: nodo!.id,
        nome,
        tipo: nodo!.tipo === "compagnia" ? undefined : tipo,
        macroAreaStandard: macro || null,
        lineaStandard: linea || null,
        condizioniMatching: condizioni || null,
        percNuova: percNuova === "" ? null : Number(percNuova.replace(",", ".")),
        percRinnovo: percRinnovo === "" ? null : Number(percRinnovo.replace(",", ".")),
      });
      if (!result.ok) onError(result.error);
      else onSaved(result.message);
    } finally {
      setBusy(false);
    }
  }

  async function sposta() {
    if (!padreId || padreId === nodo!.parentId) {
      onError("Scegli un ramo padre diverso dall'attuale.");
      return;
    }
    setBusy(true);
    try {
      const result = await spostaNodoAction(nodo!.id, padreId);
      if (!result.ok) onError(result.error);
      else onSaved(result.message);
    } finally {
      setBusy(false);
    }
  }

  async function aggiungi() {
    if (!nuovoNome.trim()) {
      onError("Indica il nome.");
      return;
    }
    setBusy(true);
    try {
      const result = await creaSottoramoAction({
        parentId: nodo!.id,
        nome: nuovoNome.trim(),
        tipo: nuovoTipo,
        macroAreaStandard: nodo!.macroAreaStandard || macro || null,
        lineaStandard:
          nodo!.tipo === "ramo"
            ? normalizzaLineaId(nodo!.lineaStandard || nodo!.nome) || nodo!.nome
            : linea || null,
      });
      if (!result.ok) onError(result.error);
      else onSaved(result.message);
    } finally {
      setBusy(false);
    }
  }

  async function elimina() {
    if (nodo!.tipo === "compagnia") {
      onError("La compagnia non si elimina da qui.");
      return;
    }
    if (nodo!.figliCount > 0) {
      onError("Il nodo ha figli: spostali o eliminali prima.");
      return;
    }
    if (nodo!.polizzeCount > 0) {
      onError(`Ci sono ${nodo!.polizzeCount} polizze collegate.`);
      return;
    }
    if (!window.confirm(`Eliminare «${nodo!.nome}»?`)) return;
    setBusy(true);
    try {
      const result = await eliminaNodoAction(nodo!.id);
      if (!result.ok) onError(result.error);
      else {
        onClose();
        onSaved(result.message);
      }
    } finally {
      setBusy(false);
    }
  }

  const linee = macro ? lineeDiMacroArea(macro) : [];
  const puoAggiungere = nodo.tipo === "area" || nodo.tipo === "ramo" || nodo.tipo === "prodotto";

  return (
    <aside className="rounded-[28px] border border-[#14222e]/10 bg-white px-5 py-5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-xs font-semibold tracking-[0.14em] text-[#c45c26] uppercase">{nodo.tipo}</p>
          <h2 className="mt-1 font-serif text-2xl text-[#14222e]">{nodo.nome}</h2>
          <p className="mt-1 text-xs text-[#5e584f]">
            {nodo.polizzeCount} polizze · {nodo.figliCount} voci
          </p>
        </div>
        <button type="button" onClick={onClose} className="text-sm font-medium text-[#c45c26]">
          Chiudi
        </button>
      </div>

      <div className="mt-4 flex flex-col gap-3">
        <Campo
          label="Nome"
          value={nome}
          onChange={setNome}
          disabled={nodo.tipo === "compagnia" || MACRO_AREE_STANDARD.includes(nodo.nome as (typeof MACRO_AREE_STANDARD)[number])}
        />
        {nodo.tipo !== "compagnia" ? (
          <label className="text-sm font-medium text-[#14222e]">
            Tipo
            <select
              value={tipo}
              onChange={(e) => setTipo(e.target.value as NodoProvvigionaleTipo)}
              className="mt-1 w-full rounded-xl border border-[#14222e]/15 px-3 py-2 font-normal"
            >
              {NODI_TIPI.filter((t) => t !== "compagnia").map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <label className="text-sm font-medium text-[#14222e]">
          Macro-area
          <select
            value={macro}
            onChange={(e) => {
              setMacro(e.target.value);
              setLinea("");
            }}
            className="mt-1 w-full rounded-xl border border-[#14222e]/15 px-3 py-2 font-normal"
          >
            <option value="">—</option>
            {MACRO_AREE_STANDARD.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm font-medium text-[#14222e]">
          Linea prodotto
          <select
            value={linea}
            onChange={(e) => setLinea(e.target.value)}
            className="mt-1 w-full rounded-xl border border-[#14222e]/15 px-3 py-2 font-normal"
          >
            <option value="">—</option>
            {linee.map((l) => (
              <option key={l.id} value={l.id}>
                {l.nome}
              </option>
            ))}
          </select>
        </label>
        <Campo label="Condizioni matching" value={condizioni} onChange={setCondizioni} placeholder="es. con franchigia" />
        {nodo.tipo === "area" || nodo.tipo === "ramo" ? (
          <p className="rounded-2xl bg-[#f7f3eb] px-3 py-2 text-xs leading-5 text-[#5e584f]">
            Sulla mappa, un clic sull&apos;area mostra i prodotti con le %. Qui sotto l&apos;elenco completo; i
            campi % Nuova/Rinnovo sull&apos;area sono solo un default opzionale per i figli senza aliquota.
          </p>
        ) : null}
        <div className="grid grid-cols-2 gap-2">
          <Campo
            label="% Nuova"
            value={percNuova}
            onChange={setPercNuova}
            placeholder={nodo.tipo === "prodotto" || nodo.tipo === "variante" ? "es. 15" : "default (opz.)"}
          />
          <Campo
            label="% Rinnovo"
            value={percRinnovo}
            onChange={setPercRinnovo}
            placeholder={nodo.tipo === "prodotto" || nodo.tipo === "variante" ? "es. 10" : "default (opz.)"}
          />
        </div>
        <p className="text-xs text-[#5e584f]">
          Effettive: nuova {fmt(nodo.percNuovaEffettiva)}
          {nodo.percNuovaEreditata ? " (ereditata)" : ""} · rinnovo {fmt(nodo.percRinnovoEffettiva)}
          {nodo.percRinnovoEreditata ? " (ereditata)" : ""}
        </p>
        {nodo.tipo === "area" || nodo.tipo === "ramo" ? (
          <RiepilogoAliquoteFoglie nodo={nodo} />
        ) : null}
        <button
          type="button"
          disabled={busy || pending}
          onClick={() => void salva()}
          className="rounded-full bg-[#14222e] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
        >
          Salva modifiche
        </button>
      </div>

      {nodo.tipo === "prodotto" || nodo.tipo === "variante" || nodo.tipo === "sottoramo" ? (
        <div className="mt-6 border-t border-[#14222e]/10 pt-4">
          <p className="font-serif text-lg text-[#14222e]">Sposta in…</p>
          <p className="mt-1 text-xs text-[#5e584f]">Scegli direttamente la Linea Prodotto di destinazione.</p>
          <select
            defaultValue=""
            onChange={(e) => {
              const id = e.target.value;
              e.target.value = "";
              if (id) onSpostaRapido(id);
            }}
            className="mt-2 w-full rounded-xl border border-[#14222e]/15 px-3 py-2 text-sm"
          >
            <option value="">— Linea prodotto —</option>
            {lineeDestinazione.map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
          </select>
          {(nodo.citazione || nodo.pagina != null) && (
            <p className="mt-3 rounded-2xl bg-[#f7f3eb] px-3 py-2 text-xs leading-5 text-[#5e584f]">
              {nodo.pagina != null ? `Pag. ${nodo.pagina}` : "Fonte"}
              {nodo.citazione ? ` — ${nodo.citazione}` : ""}
            </p>
          )}
        </div>
      ) : null}

      {nodo.tipo !== "compagnia" && opzioniPadre.length > 0 ? (
        <div className="mt-6 border-t border-[#14222e]/10 pt-4">
          <p className="font-serif text-lg text-[#14222e]">Sposta sotto</p>
          <select
            value={padreId}
            onChange={(e) => setPadreId(e.target.value)}
            className="mt-3 w-full rounded-xl border border-[#14222e]/15 px-3 py-2 text-sm"
          >
            {opzioniPadre.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={busy || pending || !padreId || padreId === nodo.parentId}
            onClick={() => void sposta()}
            className="mt-3 rounded-full bg-white px-4 py-2 text-sm font-semibold text-[#14222e] ring-1 ring-[#14222e]/20 disabled:opacity-60"
          >
            Sposta qui
          </button>
        </div>
      ) : null}

      {puoAggiungere ? (
        <div className="mt-6 border-t border-[#14222e]/10 pt-4">
          <p className="font-serif text-lg text-[#14222e]">
            {nodo.tipo === "area" ? "+ Linea / prodotto" : nodo.tipo === "ramo" ? "+ Prodotto" : "+ Voce / variante"}
          </p>
          <div className="mt-3 flex flex-col gap-2">
            <Campo label="Nome" value={nuovoNome} onChange={setNuovoNome} placeholder="es. Auto Flex" />
            <select
              value={nuovoTipo}
              onChange={(e) => setNuovoTipo(e.target.value as NodoProvvigionaleTipo)}
              className="w-full rounded-xl border border-[#14222e]/15 px-3 py-2 text-sm"
            >
              {NODI_TIPI.filter((t) => t !== "compagnia").map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={busy || pending}
              onClick={() => void aggiungi()}
              className="rounded-full bg-[#c45c26] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
            >
              Aggiungi
            </button>
          </div>
        </div>
      ) : null}

      {nodo.tipo !== "compagnia" &&
      !MACRO_AREE_STANDARD.includes(nodo.nome as (typeof MACRO_AREE_STANDARD)[number]) ? (
        <button
          type="button"
          disabled={busy || pending}
          onClick={() => void elimina()}
          className="mt-5 w-full rounded-full bg-[#fdecec] px-4 py-2 text-sm font-semibold text-[#9f1d1d] disabled:opacity-60"
        >
          Elimina nodo
        </button>
      ) : null}
    </aside>
  );
}

function Campo({
  label,
  value,
  onChange,
  placeholder,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
}) {
  return (
    <label className="text-sm font-medium text-[#14222e]">
      {label}
      <input
        value={value}
        disabled={disabled}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 w-full rounded-xl border border-[#14222e]/15 px-3 py-2 font-normal disabled:bg-[#f3eee4]"
      />
    </label>
  );
}

function fmt(value: number | null) {
  if (value == null) return "—";
  return `${Number.isInteger(value) ? value : value.toFixed(2).replace(/\.?0+$/, "")}%`;
}

function foldEq(a: string, b: string) {
  return a.trim().toLocaleUpperCase("it-IT") === b.trim().toLocaleUpperCase("it-IT");
}

function flattenAlbero(node: NodoProvvigionaleAlbero): NodoProvvigionaleAlbero[] {
  return [node, ...node.children.flatMap(flattenAlbero)];
}

function indexAlbero(radici: NodoProvvigionaleAlbero[]) {
  const map = new Map<string, NodoProvvigionaleAlbero>();
  for (const node of radici.flatMap(flattenAlbero)) map.set(node.id, node);
  return map;
}

/** Vista compatta: solo compagnia aperta → macro-aree visibili. */
function expandedSoloMacro(radice: NodoProvvigionaleAlbero): Set<string> {
  return new Set([radice.id]);
}

function eNodoProdottoVisibile(n: NodoProvvigionaleAlbero) {
  if (n.tipo === "prodotto" || n.tipo === "variante" || n.tipo === "sottoramo") return true;
  // Rami spurî con % (Gemini a volte li marca come ramo).
  if (n.tipo === "ramo" && (n.percNuova != null || n.percRinnovo != null)) return true;
  return false;
}

/**
 * Fisarmonica:
 * - click macro → apre macro + linee con prodotti (si vedono nome e %)
 * - click linea → solo quella linea (se già aperta dalla macro, resta)
 * - click di nuovo sulla macro → chiude
 */
function expandAccordion(
  radice: NodoProvvigionaleAlbero,
  byId: Map<string, NodoProvvigionaleAlbero>,
  node: NodoProvvigionaleAlbero,
  prev: Set<string>,
): Set<string> {
  if (node.tipo === "compagnia") {
    return expandedSoloMacro(radice);
  }

  if (node.tipo === "area") {
    // Toggle: se già aperta, chiudi.
    if (prev.has(node.id)) return expandedSoloMacro(radice);

    // Apri la macro + tutte le linee sotto (così si vedono sempre i figli; i prodotti
    // sotto linea compaiono perché le linee risultano espanse).
    const next = new Set<string>([radice.id, node.id]);
    for (const child of node.children) {
      if (child.tipo === "ramo") next.add(child.id);
    }
    return next;
  }

  if (node.tipo === "ramo") {
    const parentId = node.parentId;
    if (prev.has(node.id) && parentId && prev.has(parentId)) {
      // Chiudi solo questa linea, lascia la macro aperta.
      const next = new Set<string>([radice.id, parentId]);
      return next;
    }
    const next = new Set<string>([radice.id]);
    if (parentId) next.add(parentId);
    next.add(node.id);
    return next;
  }

  // Foglia: assicura il percorso (macro + linea).
  const next = new Set<string>([radice.id]);
  let cur: NodoProvvigionaleAlbero | undefined = node;
  while (cur?.parentId) {
    const parent = byId.get(cur.parentId);
    if (!parent) break;
    if (parent.tipo === "area" || parent.tipo === "ramo") next.add(parent.id);
    cur = parent;
  }
  return next;
}

function collectVisibleDescendants(rootId: string, nodes: FlowNode[], edges: Edge[]) {
  const kids = new Map<string, string[]>();
  for (const edge of edges) {
    const list = kids.get(edge.source) ?? [];
    list.push(edge.target);
    kids.set(edge.source, list);
  }
  const out: string[] = [];
  const stack = [...(kids.get(rootId) ?? [])];
  while (stack.length) {
    const id = stack.pop()!;
    if (!nodes.some((n) => n.id === id)) continue;
    out.push(id);
    stack.push(...(kids.get(id) ?? []));
  }
  return out;
}

function haFoglieCollegate(node: NodoProvvigionaleAlbero): boolean {
  if (eNodoProdottoVisibile(node) || node.polizzeCount > 0) return true;
  return node.children.some(haFoglieCollegate);
}

function ordinaFigli(parent: NodoProvvigionaleAlbero): NodoProvvigionaleAlbero[] {
  let kids = [...parent.children];
  if (parent.tipo === "compagnia") {
    kids = kids.filter((a) => {
      const isFallback =
        a.nome === "Non classificato" ||
        a.macroAreaStandard === "Non classificato" ||
        a.nome.startsWith("Non classificato");
      if (!isFallback) return true;
      return haFoglieCollegate(a);
    });
    const order = new Map(MACRO_AREE_STANDARD.map((m, i) => [m, i]));
    kids.sort(
      (a, b) =>
        (order.get(a.nome as (typeof MACRO_AREE_STANDARD)[number]) ?? 99) -
          (order.get(b.nome as (typeof MACRO_AREE_STANDARD)[number]) ?? 99) ||
        a.nome.localeCompare(b.nome, "it"),
    );
    return kids;
  }
  if (parent.tipo === "area") {
    const linee = lineeDiMacroArea(parent.macroAreaStandard || parent.nome);
    const order = new Map<string, number>();
    linee.forEach((l, i) => {
      order.set(l.id, i);
      order.set(l.nome, i);
    });
    const rank = (n: NodoProvvigionaleAlbero) => {
      const fromMeta = getLineaByNomeOrId(n.lineaStandard || n.nome);
      return order.get(n.lineaStandard || "") ?? order.get(fromMeta?.id ?? "") ?? order.get(n.nome) ?? 99;
    };
    kids.sort((a, b) => rank(a) - rank(b) || a.nome.localeCompare(b.nome, "it"));
    return kids;
  }
  kids.sort((a, b) => a.nome.localeCompare(b.nome, "it"));
  return kids;
}

function rangePeriodo(key: PeriodoKey) {
  const now = new Date();
  const y = now.getFullYear();
  if (key === "anno_precedente") {
    return { from: `${y - 1}-01-01`, to: `${y - 1}-12-31` };
  }
  if (key === "ultimi_12") {
    const from = new Date(now);
    from.setFullYear(from.getFullYear() - 1);
    from.setDate(from.getDate() + 1);
    return { from: isoDay(from), to: isoDay(now) };
  }
  return { from: `${y}-01-01`, to: isoDay(now) };
}

function isoDay(d: Date) {
  return d.toISOString().slice(0, 10);
}

function rollupStats(radice: NodoProvvigionaleAlbero, dirette: Record<string, StatsNodoPeriodo>) {
  const out: Record<string, StatsNodoPeriodo> = {};
  function walk(node: NodoProvvigionaleAlbero): StatsNodoPeriodo {
    let polizze = dirette[node.id]?.polizze ?? 0;
    let premi = dirette[node.id]?.premi ?? 0;
    for (const child of node.children) {
      const sub = walk(child);
      polizze += sub.polizze;
      premi += sub.premi;
    }
    out[node.id] = { polizze, premi };
    return out[node.id];
  }
  walk(radice);
  return out;
}

type PercAgg = {
  percNuovaRange: { min: number; max: number } | null;
  percRinnovoRange: { min: number; max: number } | null;
  prodottiConAliquota: number;
};

function rollupPerc(radice: NodoProvvigionaleAlbero) {
  const out: Record<string, PercAgg> = {};
  function walk(node: NodoProvvigionaleAlbero): PercAgg {
    const nuove: number[] = [];
    const rinnovi: number[] = [];
    let prodotti = 0;
    if (node.tipo === "prodotto" || node.tipo === "variante") {
      if (node.percNuovaEffettiva != null) nuove.push(node.percNuovaEffettiva);
      if (node.percRinnovoEffettiva != null) rinnovi.push(node.percRinnovoEffettiva);
      if (node.percNuovaEffettiva != null || node.percRinnovoEffettiva != null) prodotti += 1;
    }
    for (const child of node.children) {
      const sub = walk(child);
      prodotti += sub.prodottiConAliquota;
      if (sub.percNuovaRange) {
        nuove.push(sub.percNuovaRange.min, sub.percNuovaRange.max);
      }
      if (sub.percRinnovoRange) {
        rinnovi.push(sub.percRinnovoRange.min, sub.percRinnovoRange.max);
      }
    }
    const agg: PercAgg = {
      percNuovaRange: nuove.length ? { min: Math.min(...nuove), max: Math.max(...nuove) } : null,
      percRinnovoRange: rinnovi.length ? { min: Math.min(...rinnovi), max: Math.max(...rinnovi) } : null,
      prodottiConAliquota: prodotti,
    };
    out[node.id] = agg;
    return agg;
  }
  walk(radice);
  return out;
}

function RiepilogoAliquoteFoglie({ nodo }: { nodo: NodoProvvigionaleAlbero }) {
  const foglie = flattenAlbero(nodo).filter((n) => n.tipo === "prodotto" || n.tipo === "variante");
  if (!foglie.length) {
    return (
      <p className="rounded-2xl bg-[#f8ece4] px-3 py-2 text-xs text-[#8a3d16]">
        Nessun prodotto sotto questa area. Usa «Collega prodotti» oppure carica il mandato in Anagrafiche e
        «Rielabora mandati».
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs font-semibold tracking-[0.12em] text-[#8a5a2b] uppercase">
        Prodotti · {foglie.length}
      </p>
      <ul className="max-h-56 overflow-auto rounded-2xl border border-[#14222e]/10 bg-white text-xs">
        {foglie.map((f) => (
          <li
            key={f.id}
            className="flex justify-between gap-2 border-t border-[#14222e]/8 px-3 py-2 first:border-t-0"
          >
            <span className="min-w-0 text-[#14222e]" title={f.nome}>
              {f.nome}
            </span>
            <span className="shrink-0 tabular-nums font-semibold text-[#1f6b4a]">
              N {fmt(f.percNuovaEffettiva)} · R {fmt(f.percRinnovoEffettiva)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function buildFlowCompagnia(
  radice: NodoProvvigionaleAlbero,
  expanded: Set<string>,
  matches: Set<string>,
  stats: Record<string, StatsNodoPeriodo>,
  perc: Record<string, PercAgg>,
  dropTargets: Set<string> = new Set(),
) {
  const nodes: FlowNode[] = [];
  const edges: Edge[] = [];

  function pushNode(node: NodoProvvigionaleAlbero) {
    const kpi = stats[node.id] ?? { polizze: 0, premi: 0 };
    const p = perc[node.id];
    nodes.push({
      id: node.id,
      type: "provvigioni",
      position: { x: 0, y: 0 },
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
      draggable: node.tipo === "prodotto" || node.tipo === "variante" || node.tipo === "sottoramo",
      data: {
        label: node.nome,
        tipo: node.tipo,
        macroArea: node.macroAreaStandard || null,
        linea: node.lineaStandard || null,
        percNuova: node.percNuovaEffettiva,
        percRinnovo: node.percRinnovoEffettiva,
        percNuovaEreditata: node.percNuovaEreditata,
        percRinnovoEreditata: node.percRinnovoEreditata,
        percNuovaRange: p?.percNuovaRange ?? null,
        percRinnovoRange: p?.percRinnovoRange ?? null,
        prodottiConAliquota: p?.prodottiConAliquota ?? 0,
        polizzeCount: kpi.polizze,
        premiTotali: kpi.premi,
        figliCount: node.figliCount,
        collapsed: node.figliCount > 0 && !expanded.has(node.id),
        highlighted: matches.has(node.id),
        dropTarget: dropTargets.has(node.id),
        direction: "LR",
        statoValore: node.statoValore,
        baseCalcolo: node.baseCalcolo,
        valoreTestuale: node.valoreTestuale,
        daVerificare: node.daVerificare,
        citazione: node.citazione,
        pagina: node.pagina,
      },
    });
  }

  function walk(node: NodoProvvigionaleAlbero) {
    pushNode(node);
    if (!expanded.has(node.id)) return;
    for (const child of ordinaFigli(node)) {
      edges.push({
        id: `${node.id}->${child.id}`,
        source: node.id,
        target: child.id,
        type: "simplebezier",
        style: { stroke: "#c45c26", strokeWidth: 2, opacity: 0.85 },
      });
      walk(child);
    }
  }

  walk(radice);
  return layoutDagre(nodes, edges);
}

function nodeSize(tipo: string): { w: number; h: number } {
  if (tipo === "area") return { w: AREA_W, h: AREA_H };
  if (tipo === "ramo") return { w: LINEA_W, h: LINEA_H };
  return { w: NODE_W, h: NODE_H };
}

function layoutDagre(nodes: FlowNode[], edges: Edge[]) {
  const g = new dagre.graphlib.Graph().setDefaultEdgeLabel(() => ({}));
  g.setGraph({ rankdir: "LR", nodesep: 14, ranksep: 64, edgesep: 12 });
  for (const node of nodes) {
    const { w, h } = nodeSize(node.data.tipo);
    g.setNode(node.id, { width: w, height: h });
  }
  for (const edge of edges) g.setEdge(edge.source, edge.target);
  dagre.layout(g);
  const laid = nodes.map((node) => {
    const pos = g.node(node.id);
    const { w, h } = nodeSize(node.data.tipo);
    return {
      ...node,
      position: { x: pos.x - w / 2, y: pos.y - h / 2 },
    };
  });
  return { nodes: laid, edges };
}

function elencoLineeDestinazione(radice: NodoProvvigionaleAlbero, excludeParentId: string | null) {
  const out: Array<{ id: string; label: string }> = [];
  for (const area of radice.children) {
    if (area.tipo !== "area") continue;
    if (area.nome === "Non classificato" && !haFoglieCollegate(area)) continue;
    for (const ramo of area.children) {
      if (ramo.tipo !== "ramo") continue;
      if (ramo.id === excludeParentId) continue;
      out.push({ id: ramo.id, label: `${area.nome} · ${ramo.nome}` });
    }
  }
  return out;
}

function MenuSpostaLinea({
  x,
  y,
  radice,
  prodottoId,
  onClose,
  onPick,
}: {
  x: number;
  y: number;
  radice: NodoProvvigionaleAlbero;
  prodottoId: string;
  onClose: () => void;
  onPick: (destinazioneId: string) => void;
}) {
  const prodotto = flattenAlbero(radice).find((n) => n.id === prodottoId);
  const linee = elencoLineeDestinazione(radice, prodotto?.parentId ?? null);
  return (
    <div
      className="fixed z-50 max-h-72 w-72 overflow-auto rounded-2xl border border-[#14222e]/15 bg-white p-2 shadow-xl"
      style={{ left: Math.min(x, window.innerWidth - 300), top: Math.min(y, window.innerHeight - 280) }}
      role="menu"
    >
      <div className="flex items-center justify-between px-2 py-1">
        <p className="text-xs font-semibold tracking-[0.12em] text-[#8a5a2b] uppercase">Sposta in…</p>
        <button type="button" className="text-xs text-[#c45c26]" onClick={onClose}>
          Chiudi
        </button>
      </div>
      {linee.length === 0 ? (
        <p className="px-2 py-3 text-xs text-[#5e584f]">Nessuna linea disponibile.</p>
      ) : (
        <ul className="flex flex-col">
          {linee.map((l) => (
            <li key={l.id}>
              <button
                type="button"
                className="w-full rounded-xl px-2 py-1.5 text-left text-sm text-[#14222e] hover:bg-[#f7f3eb]"
                onClick={() => onPick(l.id)}
              >
                {l.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function cloneAlbero(node: NodoProvvigionaleAlbero): NodoProvvigionaleAlbero {
  return {
    ...node,
    children: node.children.map(cloneAlbero),
  };
}

function spostaNodoLocale(
  radice: NodoProvvigionaleAlbero,
  nodeId: string,
  nuovoParentId: string,
  patch: { macroAreaStandard: string | null; lineaStandard: string | null },
): NodoProvvigionaleAlbero {
  const root = cloneAlbero(radice);
  let extracted: NodoProvvigionaleAlbero | null = null;

  function detach(node: NodoProvvigionaleAlbero): NodoProvvigionaleAlbero {
    const kids: NodoProvvigionaleAlbero[] = [];
    for (const child of node.children) {
      if (child.id === nodeId) {
        extracted = {
          ...child,
          parentId: nuovoParentId,
          macroAreaStandard: (patch.macroAreaStandard as NodoProvvigionaleAlbero["macroAreaStandard"]) ?? child.macroAreaStandard,
          lineaStandard: patch.lineaStandard ?? child.lineaStandard,
          classificatoManualmente: true,
          daVerificare: false,
          lineaOriginaleAi: child.lineaOriginaleAi || child.lineaStandard,
        };
        continue;
      }
      kids.push(detach(child));
    }
    return { ...node, children: kids, figliCount: kids.length };
  }

  function attach(node: NodoProvvigionaleAlbero): NodoProvvigionaleAlbero {
    if (node.id === nuovoParentId && extracted) {
      const kids = [...node.children, extracted];
      return { ...node, children: kids, figliCount: kids.length };
    }
    return { ...node, children: node.children.map(attach) };
  }

  const without = detach(root);
  if (!extracted) return radice;
  return attach(without);
}
