import {
  Background,
  BackgroundVariant,
  type Connection,
  ControlButton,
  Controls,
  type EdgeChange,
  type NodeChange,
  ReactFlow,
  ViewportPortal,
  useNodes,
  useReactFlow,
} from "@xyflow/react";
import { type DragEvent, useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { LAYOUT } from "../../engine/layout";
import { type NodeKind, type Point, type Scenario, nodeKind, siteOf } from "../../engine/scenario";
import { announce } from "../announce";
import { usePrefs } from "../prefs";
import { useSim } from "../simStore";
import { PHONE, useMedia } from "../useMedia";
import { prefersReducedMotion } from "./animator";
import { addNode, align, canConnect, connect, mark, removeEdge, removeNodes, select, update, useEditor } from "./editor";
import { buildEdges } from "./graph";
import { type TopoNode, nodeTypes } from "./nodes";
import { OverviewMap, ZoomBadge } from "./Overview";
import { PALETTE_MIME, paletteItem } from "./Palette";
import { TubeEdge, type TubeEdgeType } from "./TubeEdge";
import { BASE_ZOOM, MAX_ZOOM, MIN_ZOOM } from "./zoom";

/** Ctrl or ⌘ adds to the selection; Shift-drag draws a selection box. */
const MULTI_KEYS = ["Meta", "Control"];
/**
 * Fit options; padding is in pixels in React Flow 13. The bottom leaves room for retry loops
 * below the nodes. The overview map gets its own space: at the top on phones, else at the bottom.
 */
function fitOptions(mapOpen: boolean, phone: boolean) {
  return { padding: { top: mapOpen && phone ? 112 : 24, left: 24, right: 48, bottom: mapOpen && !phone ? 140 : 72 }, maxZoom: BASE_ZOOM };
}
const currentFit = () => fitOptions(usePrefs.getState().minimapOpen, matchMedia(PHONE).matches);

const edgeTypes = { tube: TubeEdge };

function nodeName(s: Scenario, id: string): string {
  return (
    s.topology.exchanges.find((x) => x.id === id)?.name ?? s.topology.queues.find((x) => x.id === id)?.name ??
    s.clients.producers.find((x) => x.id === id)?.name ?? s.clients.consumers.find((x) => x.id === id)?.name ?? id
  );
}

const FRAME_PAD = 28;
const FRAME_HEAD = 26;

/**
 * Outline and name of each cluster around its nodes, when the scenario has further clusters.
 * Decoration only: the cluster of each node is also in its inspector and the list view.
 */
function SiteFrames() {
  const { t } = useTranslation();
  const s = useEditor((st) => st.scenario);
  const nodes = useNodes<TopoNode>();
  if (s.sites.length === 0) return null;
  const boxes = new Map<string | null, { x0: number; y0: number; x1: number; y1: number }>();
  for (const n of nodes) {
    const site = siteOf(s, n.id);
    const w = n.measured?.width ?? 180;
    const h = n.measured?.height ?? 100;
    const b = boxes.get(site);
    if (!b) boxes.set(site, { x0: n.position.x, y0: n.position.y, x1: n.position.x + w, y1: n.position.y + h });
    else {
      b.x0 = Math.min(b.x0, n.position.x);
      b.y0 = Math.min(b.y0, n.position.y);
      b.x1 = Math.max(b.x1, n.position.x + w);
      b.y1 = Math.max(b.y1, n.position.y + h);
    }
  }
  return (
    <ViewportPortal>
      {[...boxes].map(([site, b]) => (
        <div
          key={site ?? ""} className="site-frame" aria-hidden="true"
          style={{
            transform: `translate(${b.x0 - FRAME_PAD}px, ${b.y0 - FRAME_PAD - FRAME_HEAD}px)`,
            width: b.x1 - b.x0 + 2 * FRAME_PAD, height: b.y1 - b.y0 + 2 * FRAME_PAD + FRAME_HEAD,
          }}
        >
          <span className="site-frame-label">{site === null ? t("cluster.main") : (s.sites.find((x) => x.id === site)?.name ?? site)}</span>
        </div>
      ))}
    </ViewportPortal>
  );
}

export function Canvas() {
  const { t } = useTranslation();
  const flow = useReactFlow<TopoNode, TubeEdgeType>();
  const scenario = useEditor((s) => s.scenario);
  const selection = useEditor((s) => s.selection);
  const marked = useEditor((s) => s.marked);
  const hits = useSim((s) => s.snap?.bindings);
  const mapOpen = usePrefs((s) => s.minimapOpen);
  const setMapOpen = usePrefs((s) => s.setMinimapOpen);
  const phone = useMedia(PHONE);
  const fit = useMemo(() => fitOptions(mapOpen, phone), [mapOpen, phone]);
  const [drag, setDrag] = useState<Record<string, Point>>({});

  // Fit the view whenever a different scenario is loaded.
  useEffect(() => useEditor.subscribe((st, prev) => {
    // Wait until React Flow has taken over the new positions before fitting.
    if (st.loads !== prev.loads) setTimeout(() => void flow.fitView({ ...currentFit(), duration: prefersReducedMotion() ? 0 : 200 }), 50);
    // Align: 100 % zoom; centred when the graph fits, otherwise anchored at the top left.
    if (st.aligns !== prev.aligns) {
      setTimeout(() => {
        const el = document.querySelector(".canvas");
        const b = flow.getNodesBounds(flow.getNodes());
        const w = el?.clientWidth ?? 0;
        const h = el?.clientHeight ?? 0;
        const pad = currentFit().padding;
        const z = BASE_ZOOM;
        const x = b.width * z + pad.left + pad.right <= w ? (w - b.width * z) / 2 - b.x * z : pad.left - b.x * z;
        const y = b.height * z + pad.top + pad.bottom <= h ? pad.top + (h - pad.top - pad.bottom - b.height * z) / 2 - b.y * z : pad.top - b.y * z;
        void flow.setViewport({ x, y, zoom: z }, { duration: prefersReducedMotion() ? 0 : 200 });
      }, 50);
    }
  }), [flow]);

  const nodes = useMemo<TopoNode[]>(() => {
    const ids: Array<[string, NodeKind]> = [
      ...scenario.clients.producers.map((x): [string, NodeKind] => [x.id, "producer"]),
      ...scenario.topology.exchanges.map((x): [string, NodeKind] => [x.id, "exchange"]),
      ...scenario.topology.queues.map((x): [string, NodeKind] => [x.id, "queue"]),
      ...scenario.clients.consumers.map((x): [string, NodeKind] => [x.id, "consumer"]),
    ];
    return ids.map(([id, kind], i) => ({
      id,
      type: kind,
      data: {},
      position: drag[id] ?? scenario.layout[id] ?? { x: LAYOUT.x0 + (i % 4) * LAYOUT.colGap, y: LAYOUT.y0 + Math.floor(i / 4) * LAYOUT.rowGap },
      selected: (selection?.type === "node" && selection.id === id) || marked.includes(id),
      ariaLabel: `${t(`kind.${kind}`)} ${nodeName(scenario, id)}`,
    }));
  }, [scenario, selection, marked, drag, t]);

  const edges = useMemo<TubeEdgeType[]>(
    () => buildEdges(scenario).map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      type: "tube",
      selected: selection?.type === "edge" && selection.id === e.id,
      data: { variant: e.variant, label: e.label, hits: e.bindingId !== null ? (hits?.[e.bindingId] ?? 0) : null },
      ariaLabel: t(`edge.${e.variant}`, { source: nodeName(scenario, e.source), target: nodeName(scenario, e.target) }),
    })),
    [scenario, selection, hits, t],
  );

  const onNodesChange = useCallback((changes: Iterable<NodeChange<TopoNode>>) => {
    const moved: Record<string, Point> = {};
    let commit = false;
    for (const c of changes) {
      if (c.type === "position" && c.position) {
        moved[c.id] = c.position;
        if (!c.dragging) commit = true;
      } else if (c.type === "select") mark(c.id, c.selected);
    }
    if (Object.keys(moved).length === 0) return;
    if (commit) {
      setDrag({});
      update((d) => { for (const [id, p] of Object.entries(moved)) d.layout[id] = { x: Math.round(p.x), y: Math.round(p.y) }; });
    } else setDrag((cur) => ({ ...cur, ...moved }));
  }, []);

  const onNodeDragStop = useCallback(() => {
    setDrag((cur) => {
      if (Object.keys(cur).length > 0) update((d) => { for (const [id, p] of Object.entries(cur)) d.layout[id] = { x: Math.round(p.x), y: Math.round(p.y) }; });
      return {};
    });
  }, []);

  const onEdgesChange = useCallback((changes: Iterable<EdgeChange<TubeEdgeType>>) => {
    for (const c of changes) {
      if (c.type === "select" && c.selected) select({ type: "edge", id: c.id });
      else if (c.type === "select" && !c.selected) {
        const cur = useEditor.getState().selection;
        if (cur?.type === "edge" && cur.id === c.id) select(null);
      }
    }
  }, []);

  const onConnect = useCallback((c: Connection) => {
    const r = connect(c.source, c.target);
    announce(r.ok ? t("announce.connected") : t("announce.cannotConnect"));
  }, [t]);

  const isValidConnection = useCallback(
    (c: Connection | TubeEdgeType) => canConnect(useEditor.getState().scenario, c.source, c.target),
    [],
  );

  const onDelete = useCallback(({ nodes: ns, edges: es }: { nodes: TopoNode[]; edges: TubeEdgeType[] }) => {
    removeNodes(ns.map((n) => n.id));
    for (const e of es) if (ns.length === 0) removeEdge(e.id);
    announce(t("announce.deleted"));
  }, [t]);

  const onDragOver = useCallback((e: DragEvent) => {
    if (e.dataTransfer.types.includes(PALETTE_MIME)) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
    }
  }, []);

  const onDrop = useCallback((e: DragEvent) => {
    const item = paletteItem(e.dataTransfer.getData(PALETTE_MIME));
    if (!item) return;
    e.preventDefault();
    const p = flow.screenToFlowPosition({ x: e.clientX, y: e.clientY });
    addNode(item.kind, { x: p.x - 60, y: p.y - 30 }, item.queueType);
    announce(t("announce.added", { kind: t(`palette.item.${item.key}`) }));
  }, [flow, t]);

  const ariaLabelConfig = useMemo(() => ({
    "node.a11yDescription.default": t("flow.nodeHelp"),
    "node.a11yDescription.keyboardDisabled": t("flow.nodeHelp"),
    "node.a11yDescription.ariaLiveMessage": ({ x, y }: { direction: string; x: number; y: number }) => t("flow.moved", { x: Math.round(x), y: Math.round(y) }),
    "edge.a11yDescription.default": t("flow.edgeHelp"),
    "controls.ariaLabel": t("flow.controls"),
    "controls.zoomIn.ariaLabel": t("flow.zoomIn"),
    "controls.zoomOut.ariaLabel": t("flow.zoomOut"),
    "controls.fitView.ariaLabel": t("flow.fitView"),
    "controls.interactive.ariaLabel": t("flow.interactive"),
    "minimap.ariaLabel": t("flow.minimap"),
    "handle.ariaLabel": t("flow.handle"),
  }), [t]);

  return (
    <div className="canvas" aria-label={t("topology.canvasLabel")} role="region">
      <ReactFlow<TopoNode, TubeEdgeType>
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onNodeDragStop={onNodeDragStop}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        isValidConnection={isValidConnection}
        onDelete={onDelete}
        onPaneClick={() => select(null)}
        onDragOver={onDragOver}
        onDrop={onDrop}
        deleteKeyCode={["Delete", "Backspace"]}
        multiSelectionKeyCode={MULTI_KEYS}
        selectionKeyCode="Shift"
        minZoom={MIN_ZOOM}
        maxZoom={MAX_ZOOM}
        fitView
        fitViewOptions={fit}
        ariaLabelConfig={ariaLabelConfig}
        proOptions={{ hideAttribution: false }}
      >
        <Background variant={BackgroundVariant.Dots} gap={22} size={1.2} />
        <SiteFrames />
        <Controls showInteractive={false} fitViewOptions={fit}>
          <ControlButton onClick={align} title={t("canvas.alignHint")} aria-label={t("canvas.align")} className="ctl-align">
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M2 3h4v3H2zM10 3h4v3h-4zM2 10h4v3H2zM10 10h4v3h-4zM6 4.5h4M6 11.5h4" fill="none" stroke="currentColor" strokeWidth="1.3" />
            </svg>
          </ControlButton>
          <ControlButton onClick={() => setMapOpen(!mapOpen)} aria-pressed={mapOpen} className="ctl-map"
            title={mapOpen ? t("flow.minimapHide") : t("flow.minimapShow")} aria-label={t("flow.minimap")}>
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M1.5 3h13v10h-13zM7.5 7.5h5v3.5h-5z" fill="none" stroke="currentColor" strokeWidth="1.3" />
            </svg>
          </ControlButton>
        </Controls>
        <ZoomBadge />
        {mapOpen && <OverviewMap />}
      </ReactFlow>
      {scenario.topology.exchanges.length + scenario.topology.queues.length + scenario.clients.producers.length + scenario.clients.consumers.length === 0 && (
        <div className="canvas-empty">
          <h2>{t("topology.emptyTitle")}</h2>
          <p>{t("topology.emptyBody")}</p>
        </div>
      )}
    </div>
  );
}

export { nodeKind };
