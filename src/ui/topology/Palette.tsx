import { useReactFlow } from "@xyflow/react";
import { useTranslation } from "react-i18next";
import { isAvailable } from "../../engine/features";
import type { NodeKind, QueueType } from "../../engine/scenario";
import { announce } from "../announce";
import { IconChevron } from "../Icons";
import { InfoTip } from "../InfoTip";
import { addNode, useEditor } from "./editor";
import { gateReason } from "./gate";

export const PALETTE_MIME = "application/x-rmqsim-node";

/** One palette entry: a node kind, optionally with a queue type preset. */
export interface PaletteItem {
  key: string;
  kind: NodeKind;
  queueType?: QueueType;
  /** Info topic of the (i) button. */
  info: string;
}

export const PALETTE_ITEMS: PaletteItem[] = [
  { key: "producer", kind: "producer", info: "producer" },
  { key: "exchange", kind: "exchange", info: "exchange" },
  { key: "queue", kind: "queue", queueType: "classic", info: "queue.classic" },
  { key: "quorum", kind: "queue", queueType: "quorum", info: "queue.quorum" },
  { key: "stream", kind: "queue", queueType: "stream", info: "queue.stream" },
  { key: "superStream", kind: "queue", queueType: "super-stream", info: "queue.super-stream" },
  { key: "consumer", kind: "consumer", info: "consumer" },
];

export function paletteItem(key: string): PaletteItem | undefined {
  return PALETTE_ITEMS.find((i) => i.key === key);
}

export const PALETTE_GATES: Partial<Record<string, "queue.quorum" | "queue.stream" | "stream.superStream">> = {
  quorum: "queue.quorum", stream: "queue.stream", superStream: "stream.superStream",
};

function KindIcon({ item }: { item: PaletteItem }) {
  const common = { width: 28, height: 22, viewBox: "0 0 28 22", fill: "none", stroke: "currentColor", strokeWidth: 1.6, "aria-hidden": true } as const;
  if (item.kind === "exchange") return <svg {...common}><path d="M14 2l9 9-9 9-9-9z" /></svg>;
  if (item.queueType === "stream" || item.queueType === "super-stream") {
    const rows = item.queueType === "stream" ? [8] : [4, 10, 16];
    return (
      <svg {...common}>
        {rows.map((y) => (
          <g key={y}>
            <rect x="2" y={y} width="24" height={item.queueType === "stream" ? 6 : 3.5} rx="1" />
            <path d={`M10 ${y}v${item.queueType === "stream" ? 6 : 3.5}M18 ${y}v${item.queueType === "stream" ? 6 : 3.5}`} />
          </g>
        ))}
        <rect x="19.5" y={item.queueType === "stream" ? 9.5 : 17} width="5" height={item.queueType === "stream" ? 3 : 1.5} fill="var(--msg)" stroke="none" />
      </svg>
    );
  }
  if (item.kind === "queue") {
    return (
      <svg {...common}>
        <rect x="2" y="6" width="24" height="10" rx="5" />
        {item.queueType === "quorum" && <path d="M7 3.5h14M7 18.5h14" />}
        <rect x="15" y="8.5" width="7" height="5" rx="2.5" fill="var(--msg)" stroke="none" />
      </svg>
    );
  }
  return <svg {...common}><rect x="3" y="4" width="22" height="14" rx="2" />{item.kind === "producer" ? <path d="M9 11h9M15 8l3 3-3 3" /> : <path d="M19 11h-9M13 8l-3 3 3 3" />}</svg>;
}

/**
 * Adds nodes: drag onto the canvas, or activate to place at the view centre (keyboard path).
 * With `onCollapse` (docked at the side) the heading gets a collapse button.
 */
export function Palette({ onAdded, onCollapse }: { onAdded?: () => void; onCollapse?: () => void }) {
  const { t } = useTranslation();
  const flow = useReactFlow();
  const version = useEditor((s) => s.scenario.rabbitmqVersion);

  const add = (item: PaletteItem): void => {
    const el = document.querySelector(".canvas");
    const r = el?.getBoundingClientRect();
    const centre = r ? flow.screenToFlowPosition({ x: r.left + r.width / 2, y: r.top + r.height / 2 }) : { x: 0, y: 0 };
    const n = Object.keys(useEditor.getState().scenario.layout).length;
    addNode(item.kind, { x: centre.x - 80 + (n % 5) * 18, y: centre.y - 30 + (n % 5) * 18 }, item.queueType);
    announce(t("announce.added", { kind: t(`palette.item.${item.key}`) }));
    onAdded?.();
  };

  return (
    <div className="palette-list">
      {onCollapse ? (
        <div className="palette-head">
          <h2>{t("palette.title")}</h2>
          <button type="button" id="palette-toggle" className="ctl icon small" aria-expanded="true" onClick={onCollapse} aria-label={t("palette.collapse")} title={t("palette.collapse")}>
            <IconChevron to="left" />
          </button>
        </div>
      ) : <h2>{t("palette.title")}</h2>}
      {PALETTE_ITEMS.map((item) => {
        const gate = PALETTE_GATES[item.key];
        const reason = gate !== undefined && !isAvailable(gate, version) ? gateReason(t, gate, version) : null;
        const name = t(`palette.item.${item.key}`);
        return (
          <div key={item.key} className="pitem-row">
            <button
              type="button" className="pitem" draggable={reason === null} disabled={reason !== null}
              onDragStart={(e) => { e.dataTransfer.setData(PALETTE_MIME, item.key); e.dataTransfer.effectAllowed = "copy"; }}
              onClick={() => add(item)}
            >
              <KindIcon item={item} />
              <span>
                {name}
                <small>{reason ?? t(`palette.${item.key}`)}</small>
              </span>
            </button>
            <InfoTip topic={item.info} title={name} />
          </div>
        );
      })}
      <p className="palette-hint">{t("palette.hint")}</p>
    </div>
  );
}
