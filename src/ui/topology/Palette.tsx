import { useReactFlow } from "@xyflow/react";
import { useTranslation } from "react-i18next";
import type { NodeKind } from "../../engine/scenario";
import { announce } from "../announce";
import { addNode, useEditor } from "./editor";

export const PALETTE_MIME = "application/x-rmqsim-node";
const KINDS: NodeKind[] = ["producer", "exchange", "queue", "consumer"];

export function isNodeKind(v: string): v is NodeKind {
  return (KINDS as string[]).includes(v);
}

function KindIcon({ kind }: { kind: NodeKind }) {
  const common = { width: 28, height: 22, viewBox: "0 0 28 22", fill: "none", stroke: "currentColor", strokeWidth: 1.6, "aria-hidden": true } as const;
  if (kind === "exchange") return <svg {...common}><path d="M14 2l9 9-9 9-9-9z" /></svg>;
  if (kind === "queue") return <svg {...common}><rect x="2" y="6" width="24" height="10" rx="5" /><rect x="15" y="8.5" width="7" height="5" rx="2.5" fill="var(--msg)" stroke="none" /></svg>;
  return <svg {...common}><rect x="3" y="4" width="22" height="14" rx="2" />{kind === "producer" ? <path d="M9 11h9M15 8l3 3-3 3" /> : <path d="M19 11h-9M13 8l-3 3 3 3" />}</svg>;
}

/** Adds nodes: drag onto the canvas, or activate to place at the view centre (keyboard path). */
export function Palette({ onAdded }: { onAdded?: () => void }) {
  const { t } = useTranslation();
  const flow = useReactFlow();

  const add = (kind: NodeKind): void => {
    const el = document.querySelector(".canvas");
    const r = el?.getBoundingClientRect();
    const centre = r ? flow.screenToFlowPosition({ x: r.left + r.width / 2, y: r.top + r.height / 2 }) : { x: 0, y: 0 };
    const n = Object.keys(useEditor.getState().scenario.layout).length;
    addNode(kind, { x: centre.x - 80 + (n % 5) * 18, y: centre.y - 30 + (n % 5) * 18 });
    announce(t("announce.added", { kind: t(`kind.${kind}`) }));
    onAdded?.();
  };

  return (
    <div className="palette-list">
      <h2>{t("palette.title")}</h2>
      {KINDS.map((k) => (
        <button
          key={k} type="button" className="pitem" draggable
          onDragStart={(e) => { e.dataTransfer.setData(PALETTE_MIME, k); e.dataTransfer.effectAllowed = "copy"; }}
          onClick={() => add(k)}
        >
          <KindIcon kind={k} />
          <span>
            {t(`kind.${k}`)}
            <small>{t(`palette.${k}`)}</small>
          </span>
        </button>
      ))}
      <p className="palette-hint">{t("palette.hint")}</p>
    </div>
  );
}
