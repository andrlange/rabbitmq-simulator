/** Table view equivalent to the canvas: every element and connection, keyboard and screen reader friendly. */
import { useTranslation } from "react-i18next";
import { DEFAULT_EXCHANGE_ID, siteOf } from "../../engine/scenario";
import { useSim } from "../simStore";
import { removeEdge, removeNode, select, useEditor } from "./editor";
import { useFormat } from "./format";
import { buildEdges } from "./graph";
import { Palette } from "./Palette";

function RowActions({ id, name, onRemove }: { id: string; name: string; onRemove: () => void }) {
  const { t } = useTranslation();
  const selected = useEditor((s) => (s.selection?.type === "node" || s.selection?.type === "edge") && s.selection.id === id);
  return (
    <td className="actions">
      <button type="button" className="ctl small" aria-pressed={selected} onClick={() => select(id.includes(":") ? { type: "edge", id } : { type: "node", id })}>
        {t("list.edit")}<span className="sr-only"> {name}</span>
      </button>
      <button type="button" className="ctl small danger" onClick={onRemove}>
        {t("list.delete")}<span className="sr-only"> {name}</span>
      </button>
    </td>
  );
}

export function ListView() {
  const { t } = useTranslation();
  const f = useFormat();
  const s = useEditor((st) => st.scenario);
  const snap = useSim((st) => st.snap);
  const exName = (id: string | null): string =>
    id === null ? t("insp.none") : id === DEFAULT_EXCHANGE_ID ? t("exchange.defaultName")
      : (s.topology.exchanges.find((x) => x.id === id)?.name ?? s.topology.queues.find((q) => q.id === id)?.name ?? id);
  const anyName = (id: string): string =>
    s.topology.queues.find((q) => q.id === id)?.name ?? s.topology.exchanges.find((e) => e.id === id)?.name ??
    s.clients.producers.find((p) => p.id === id)?.name ?? s.clients.consumers.find((c) => c.id === id)?.name ?? id;
  const edges = buildEdges(s);
  // With further clusters every row says which cluster it belongs to.
  const multi = s.sites.length > 0;
  const clusterLabel = (id: string): string => {
    const site = siteOf(s, id);
    return site === null ? t("cluster.main") : (s.sites.find((x) => x.id === site)?.name ?? site);
  };

  return (
    <div className="listview">
      <div className="list-add"><Palette /></div>

      <h2>{t("list.producers")}</h2>
      <table className="tbl">
        <thead><tr><th>{t("insp.name")}</th>{multi && <th>{t("insp.cluster")}</th>}<th>{t("insp.publishTo")}</th><th>{t("insp.routingKeys")}</th><th className="num">{t("metrics.published")}</th><th><span className="sr-only">{t("list.actions")}</span></th></tr></thead>
        <tbody>
          {s.clients.producers.map((p) => (
            <tr key={p.id}>
              <th scope="row">{p.name}</th>{multi && <td>{clusterLabel(p.id)}</td>}<td>{exName(p.exchange)}</td><td className="mono">{p.routingKeys.join(", ")}</td>
              <td className="num">{f.num(snap?.producers[p.id]?.published ?? 0)}</td>
              <RowActions id={p.id} name={p.name} onRemove={() => removeNode(p.id)} />
            </tr>
          ))}
        </tbody>
      </table>

      <h2>{t("list.exchanges")}</h2>
      <table className="tbl">
        <thead><tr><th>{t("insp.name")}</th>{multi && <th>{t("insp.cluster")}</th>}<th>{t("insp.exchangeType")}</th><th>{t("insp.alternateExchange")}</th><th><span className="sr-only">{t("list.actions")}</span></th></tr></thead>
        <tbody>
          {s.topology.exchanges.map((x) => (
            <tr key={x.id}>
              <th scope="row" className="mono">{x.name}</th>{multi && <td>{clusterLabel(x.id)}</td>}<td>{x.type}{x.internal ? `, ${t("exchange.internal")}` : ""}</td>
              <td>{x.alternateExchange === null ? "-" : exName(x.alternateExchange)}</td>
              <RowActions id={x.id} name={x.name} onRemove={() => removeNode(x.id)} />
            </tr>
          ))}
        </tbody>
      </table>

      <h2>{t("list.queues")}</h2>
      <table className="tbl">
        <thead><tr><th>{t("insp.name")}</th>{multi && <th>{t("insp.cluster")}</th>}<th className="num">{t("metrics.ready")}</th><th className="num">{t("metrics.unacked")}</th><th>{t("list.arguments")}</th><th><span className="sr-only">{t("list.actions")}</span></th></tr></thead>
        <tbody>
          {s.topology.queues.map((q) => {
            const args: string[] = [];
            if (q.messageTtl !== null) args.push(`x-message-ttl=${q.messageTtl}`);
            if (q.maxLength !== null) args.push(`x-max-length=${q.maxLength}`);
            if (q.overflow !== null) args.push(`x-overflow=${q.overflow}`);
            if (q.maxPriority !== null) args.push(`x-max-priority=${q.maxPriority}`);
            if (q.deadLetterExchange !== null) args.push(`x-dead-letter-exchange=${exName(q.deadLetterExchange)}`);
            if (q.type !== "classic") args.unshift(`x-queue-type=${q.type === "super-stream" ? "stream" : q.type}`);
            if (q.type === "stream" || q.type === "super-stream") {
              if (q.maxLengthBytes !== null) args.push(`x-max-length-bytes=${q.maxLengthBytes}`);
              if (q.maxAge !== null) args.push(`x-max-age=${q.maxAge}`);
              if (q.type === "super-stream") args.push(`partitions=${q.partitions.join("|")}`);
            }
            return (
              <tr key={q.id}>
                <th scope="row" className="mono">{q.name}</th>{multi && <td>{clusterLabel(q.id)}</td>}
                <td className="num">{f.num(snap?.queues[q.id]?.ready ?? 0)}</td><td className="num">{f.num(snap?.queues[q.id]?.unacked ?? 0)}</td>
                <td className="mono small">{args.join(", ") || "-"}</td>
                <RowActions id={q.id} name={q.name} onRemove={() => removeNode(q.id)} />
              </tr>
            );
          })}
        </tbody>
      </table>

      <h2>{t("list.consumers")}</h2>
      <table className="tbl">
        <thead><tr><th>{t("insp.name")}</th>{multi && <th>{t("insp.cluster")}</th>}<th>{t("insp.consumeFrom")}</th><th className="num">{t("insp.prefetch")}</th><th className="num">{t("metrics.acked")}</th><th><span className="sr-only">{t("list.actions")}</span></th></tr></thead>
        <tbody>
          {s.clients.consumers.map((c) => (
            <tr key={c.id}>
              <th scope="row">{c.name}</th>{multi && <td>{clusterLabel(c.id)}</td>}<td className="mono">{c.queue === null ? t("insp.none") : anyName(c.queue)}</td>
              <td className="num">{c.autoAck ? t("insp.autoAck") : c.prefetch}</td><td className="num">{f.num(snap?.consumers[c.id]?.acked ?? 0)}</td>
              <RowActions id={c.id} name={c.name} onRemove={() => removeNode(c.id)} />
            </tr>
          ))}
        </tbody>
      </table>

      <h2>{t("list.connections")}</h2>
      <table className="tbl">
        <thead><tr><th>{t("list.from")}</th><th>{t("list.to")}</th><th>{t("list.kind")}</th><th>{t("insp.routingKey")}</th><th><span className="sr-only">{t("list.actions")}</span></th></tr></thead>
        <tbody>
          {edges.map((e) => (
            <tr key={e.id}>
              <td className="mono">{anyName(e.source)}</td><td className="mono">{anyName(e.target)}</td>
              <td>{t(`edgeKind.${e.variant}`)}</td><td className="mono">{e.label ?? "-"}</td>
              <RowActions id={e.id} name={`${anyName(e.source)} → ${anyName(e.target)}`} onRemove={() => removeEdge(e.id)} />
            </tr>
          ))}
        </tbody>
      </table>
      <p className="field-hint">{t("list.connectHint")}</p>
    </div>
  );
}
