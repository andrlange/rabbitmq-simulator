/**
 * Cluster view: nodes with their state, partitions, queue replicas and leaders; operator
 * actions (stop, start, isolate, heal, grow, shrink, rebalance) and scheduled failures.
 * The replica table is the non-visual equivalent of the node columns.
 */
import { useId, useState } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { isAvailable } from "../../engine/features";
import { CLUSTER_ACTIONS, type ClusterAction, type ClusterSpec, PARTITION_HANDLINGS, type PartitionHandling, type Scenario, WAN_ACTIONS, type WanAction } from "../../engine/scenario";
import type { ClusterNodeView, ClusterView as ClusterSnapshot, ReplicaView } from "../../engine/simulation";
import type { ClusterCommand } from "../../sim/protocol";
import { InfoTip } from "../InfoTip";
import { announce } from "../announce";
import { simSend, useSim } from "../simStore";
import { useEditor } from "../topology/editor";
import { NumberField, type Option, SelectField, TextField } from "../topology/fields";
import { useFormat } from "../topology/format";
import { gateReason } from "../topology/gate";
import { openCatalog } from "../topology/session";
import { SimControls } from "../topology/SimControls";
import {
  addClusterEvent, addClusterNode, addSite, addWanEvent, clusterSpecOf, createCluster, removeCluster, removeClusterEvent, removeClusterNode,
  removeSite, removeWanEvent, renameSite, setCluster, setClusterEvent, setNode, setWanEvent, siteName,
} from "./edit";

function send(action: ClusterCommand, node: string | null, site: string | null): void {
  simSend({ type: "cluster", action, node, site });
}

/** Snapshot of the running simulation, or a resting view built from the scenario. */
function useClusterSnapshot(c: ClusterSpec, site: string | null): ClusterSnapshot {
  const live = useSim((st) => (site === null ? st.snap?.cluster : st.snap?.sites[site]?.cluster) ?? null);
  if (live && live.nodes.length === c.nodes.length && live.nodes.every((n, i) => n.id === c.nodes[i]?.id)) return live;
  return {
    nodes: c.nodes.map((n) => ({ id: n.id, name: n.name, az: n.az, state: "up", group: 0, clients: 0, leaders: 0 })),
    partitioned: false, replicas: [], handling: c.partitionHandling, metadataStore: c.metadataStore,
  };
}

export function ClusterView() {
  const { t } = useTranslation();
  const s = useEditor((st) => st.scenario);
  const [picked, setPicked] = useState<string | null>(null);
  // A removed cluster falls back to the main cluster.
  const site = picked !== null && s.sites.some((x) => x.id === picked) ? picked : null;
  const c = clusterSpecOf(s, site) ?? s.cluster;
  return (
    <div className="page cluster">
      <div className="page-head">
        <h1>{t("cluster.title")}</h1>
        <p>{t("cluster.subtitle")}</p>
      </div>
      <ClusterTabs s={s} site={site} onPick={setPicked} />
      {(site !== null || s.sites.length > 0) && <SitePanel s={s} site={site} onRemoved={() => setPicked(null)} />}
      {c.nodes.length === 0 ? <EmptyCluster site={site} /> : <ClusterBody s={s} c={c} site={site} />}
    </div>
  );
}

/** One button per cluster, plus adding a further cluster. */
function ClusterTabs({ s, site, onPick }: { s: Scenario; site: string | null; onPick: (site: string | null) => void }) {
  const { t } = useTranslation();
  const label = (id: string | null): string => siteName(s, id) ?? t("cluster.main");
  return (
    <div className="cl-sites" role="group" aria-label={t("cluster.sites")}>
      {[null, ...s.sites.map((x) => x.id)].map((id) => (
        <button key={id ?? ""} type="button" className="ctl" aria-pressed={id === site} onClick={() => onPick(id)}>{label(id)}</button>
      ))}
      <button
        type="button" className="ctl"
        onClick={() => { const id = addSite(t("cluster.newSiteName", { n: s.sites.length + 2 })); onPick(id); announce(t("cluster.siteAdded")); }}
      >
        {t("cluster.addSite")}
      </button>
      <InfoTip topic="sites" title={t("cluster.sites")} />
    </div>
  );
}

/** Name and WAN of a cluster; removing a further cluster. */
function SitePanel({ s, site, onRemoved }: { s: Scenario; site: string | null; onRemoved: () => void }) {
  const { t } = useTranslation();
  const name = siteName(s, site);
  const down = useSim((st) => st.snap?.disconnected.includes(site ?? "") ?? false);
  const events = s.wanEvents.filter((e) => e.site === site);
  const actionOptions: Array<Option<WanAction>> = WAN_ACTIONS.map((a) => ({ value: a, label: t(`cluster.wan.${a}`) }));
  return (
    <section className="cl-section cl-site" aria-labelledby="cl-site-h">
      <h2 id="cl-site-h">{name ?? t("cluster.main")}</h2>
      {site !== null && name !== null && (
        <div className="cl-site-row">
          <TextField label={t("cluster.siteName")} value={name} onCommit={(x) => renameSite(site, x)} />
          <button type="button" className="ctl small danger" onClick={() => { removeSite(site); onRemoved(); announce(t("cluster.siteRemoved", { name })); }}>
            {t("cluster.removeSite", { name })}
          </button>
        </div>
      )}
      <p className="field-hint">{t("cluster.siteHint")}</p>
      <div className="cl-site-row">
        <span className={`cl-state ${down ? "down" : "up"}`} role="status">{down ? t("cluster.wan.down") : t("cluster.wan.up")}</span>
        <button type="button" className="ctl small" onClick={() => send(down ? "wan-restore" : "wan-cut", null, site)}>
          {down ? t("cluster.wan.restore") : t("cluster.wan.cut")}
        </button>
      </div>
      <h3>{t("cluster.wan.events")}</h3>
      {events.length === 0 && <p className="field-hint">{t("cluster.noEvents")}</p>}
      <ol className="cl-events">
        {events.map((e, i) => (
          <li key={`${i}-${e.at}-${e.action}`}>
            <NumberField label={t("cluster.at")} unit="ms" min={0} step={500} value={e.at} onCommit={(x) => setWanEvent(site, i, (d) => { d.at = x ?? 0; })} />
            <SelectField label={t("cluster.action")} value={e.action} options={actionOptions} onChange={(x) => setWanEvent(site, i, (d) => { d.action = x; })} />
            <button type="button" className="ctl small" onClick={() => removeWanEvent(site, i)}>{t("cluster.removeEvent")}</button>
          </li>
        ))}
      </ol>
      <button type="button" className="ctl" onClick={() => addWanEvent(site)}>{t("cluster.addEvent")}</button>
    </section>
  );
}

function EmptyCluster({ site }: { site: string | null }) {
  const { t } = useTranslation();
  return (
    <div className="empty">
      <h2>{t("cluster.emptyTitle")}</h2>
      <p>{t("cluster.emptyBody")}</p>
      <div className="row-actions">
        <button type="button" className="ctl primary" onClick={() => { createCluster(site, 3); announce(t("cluster.created")); }}>{t("cluster.create")}</button>
        <button type="button" className="ctl" onClick={() => { location.hash = "#/topology"; openCatalog(); }}>{t("cluster.openDemos")}</button>
      </div>
    </div>
  );
}

function ClusterBody({ s, c, site }: { s: Scenario; c: ClusterSpec; site: string | null }) {
  const { t } = useTranslation();
  const snap = useClusterSnapshot(c, site);
  const raft = snap.replicas.some((r) => r.kind === "quorum" || r.kind === "stream");
  return (
    <>
      <div className="cl-toolbar">
        <SimControls />
        <button type="button" className="ctl" disabled={!snap.partitioned} onClick={() => send("heal", null, site)}>{t("cluster.heal")}</button>
        <button type="button" className="ctl" disabled={!raft} onClick={() => send("rebalance", null, site)}>{t("cluster.rebalance")}</button>
        <InfoTip topic="clusterActions" title={t("cluster.actions")} />
      </div>
      <Status snap={snap} />
      <div className="cl-nodes">
        {snap.nodes.map((n) => <NodeCard key={n.id} node={n} snap={snap} site={site} />)}
      </div>
      <ReplicaTable snap={snap} />
      <div className="cl-config">
        <ClusterSettings s={s} c={c} site={site} />
        <ScheduledEvents c={c} site={site} />
      </div>
    </>
  );
}

function Status({ snap }: { snap: ClusterSnapshot }) {
  const { t } = useTranslation();
  const down = snap.nodes.filter((n) => n.state !== "up");
  const unavailable = snap.replicas.filter((r) => !r.available);
  const electing = snap.replicas.filter((r) => r.electing);
  const problems: string[] = [];
  if (snap.partitioned) problems.push(t("cluster.status.partitioned", { count: new Set(snap.nodes.map((n) => n.group)).size }));
  for (const n of down) problems.push(t(`cluster.status.node.${n.state}`, { node: n.name }));
  if (electing.length > 0) problems.push(t("cluster.status.electing", { queues: electing.map((r) => r.queue).join(", ") }));
  if (unavailable.length > 0) problems.push(t("cluster.status.unavailable", { queues: unavailable.map((r) => r.queue).join(", ") }));
  const ok = problems.length === 0;
  return (
    <div className={`cl-status${ok ? "" : " bad"}`} role="status">
      <strong>{ok ? t("cluster.status.ok") : t("cluster.status.degraded")}</strong>
      {!ok && <ul>{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
    </div>
  );
}

function roleLabel(t: TFunction, role: string, r: ReplicaView): string {
  if (role === "leader") return r.kind === "classic" ? t("cluster.role.home") : r.kind === "mirrored" ? t("cluster.role.master", { term: r.term }) : t("cluster.role.leader", { term: r.term });
  if (role === "follower") return r.kind === "mirrored" ? t("cluster.role.mirror") : t("cluster.role.follower");
  return t(`cluster.role.${role}`);
}

function NodeCard({ node, snap, site }: { node: ClusterNodeView; snap: ClusterSnapshot; site: string | null }) {
  const { t } = useTranslation();
  const f = useFormat();
  const id = useId();
  const reps = snap.replicas.flatMap((r) => r.members.filter((m) => m.node === node.id).map((m) => ({ r, role: m.role })));
  const raft = snap.replicas.some((r) => r.kind === "quorum" || r.kind === "stream");
  const alone = snap.partitioned && snap.nodes.filter((n) => n.group === node.group).length === 1;
  return (
    <article className={`cl-node s-${node.state}${snap.partitioned ? ` g${node.group}` : ""}${alone ? " isolated" : ""}`} aria-labelledby={id}>
      <header>
        <h2 id={id} className="mono">{node.name}</h2>
        <span className={`cl-state ${node.state}`}>{t(`cluster.state.${node.state}`)}</span>
      </header>
      <dl className="cl-facts">
        {node.az !== null && <><dt>{t("cluster.az")}</dt><dd className="mono">{node.az}</dd></>}
        {snap.partitioned && <><dt>{t("cluster.partition")}</dt><dd>{t("cluster.partitionN", { n: node.group + 1 })}</dd></>}
        <dt>{t("cluster.clients")}</dt><dd>{f.num(node.clients)}</dd>
        <dt>{t("cluster.leaders")}</dt><dd>{f.num(node.leaders)}</dd>
      </dl>
      <div className="cl-actions" role="group" aria-label={t("cluster.nodeActions", { node: node.name })}>
        {node.state === "down"
          ? <button type="button" className="ctl small" onClick={() => send("start", node.id, site)}>{t("cluster.start")}</button>
          : <button type="button" className="ctl small" onClick={() => send("stop", node.id, site)}>{t("cluster.stop")}</button>}
        <button type="button" className="ctl small" disabled={node.state === "down" || alone} onClick={() => send("isolate", node.id, site)}>{t("cluster.isolate")}</button>
        {raft && (
          <>
            <button type="button" className="ctl small" onClick={() => send("grow", node.id, site)}>{t("cluster.grow")}</button>
            <button type="button" className="ctl small" onClick={() => send("shrink", node.id, site)}>{t("cluster.shrink")}</button>
          </>
        )}
      </div>
      {reps.length > 0 ? (
        <ul className="cl-reps">
          {reps.map(({ r, role }) => (
            <li key={r.queue}><code>{r.queue}</code><span className={`cl-role ${role}`}>{roleLabel(t, role, r)}</span></li>
          ))}
        </ul>
      ) : <p className="field-hint">{t("cluster.noReplicas")}</p>}
    </article>
  );
}

function ReplicaTable({ snap }: { snap: ClusterSnapshot }) {
  const { t } = useTranslation();
  if (snap.replicas.length === 0) return <p className="field-hint">{t("cluster.noQueues")}</p>;
  const name = (id: string | null): string => snap.nodes.find((n) => n.id === id)?.name ?? "–";
  return (
    <section className="cl-section" aria-labelledby="cl-reps-h">
      <h2 id="cl-reps-h">{t("cluster.replicas")}</h2>
      <div className="table-wrap">
        <table className="cl-table">
          <thead>
            <tr>
              <th scope="col">{t("cluster.col.queue")}</th>
              <th scope="col">{t("cluster.col.kind")}</th>
              <th scope="col">{t("cluster.col.leader")}</th>
              <th scope="col">{t("cluster.col.term")}</th>
              <th scope="col">{t("cluster.col.members")}</th>
              <th scope="col">{t("cluster.col.state")}</th>
            </tr>
          </thead>
          <tbody>
            {snap.replicas.map((r) => (
              <tr key={r.queue}>
                <th scope="row"><code>{r.queue}</code></th>
                <td>{t(`cluster.kind.${r.kind}`)}</td>
                <td className="mono">{name(r.leader)}</td>
                <td>{r.kind === "classic" ? "–" : r.term}</td>
                <td>{r.members.map((m) => `${name(m.node)} (${roleLabel(t, m.role, r)})`).join(", ")}</td>
                <td>{r.electing ? t("cluster.electing") : r.available ? t("cluster.available") : t("cluster.unavailable")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function ClusterSettings({ s, c, site }: { s: Scenario; c: ClusterSpec; site: string | null }) {
  const { t } = useTranslation();
  const v = s.rabbitmqVersion;
  const khepriOnly = !isAvailable("metadata.mnesia", v);
  const store = khepriOnly ? "khepri" : c.metadataStore === "khepri" && isAvailable("metadata.khepri", v) ? "khepri" : "mnesia";
  const storeOptions: Array<Option<"mnesia" | "khepri">> = [
    { value: "mnesia", label: "Mnesia", disabledReason: gateReason(t, "metadata.mnesia", v) },
    { value: "khepri", label: "Khepri", disabledReason: gateReason(t, "metadata.khepri", v) },
  ];
  const handlingGate: Record<PartitionHandling, string | null> = {
    ignore: null, pause_minority: gateReason(t, "partition.pauseMinority", v), autoheal: gateReason(t, "partition.autoheal", v),
  };
  const handlingOptions: Array<Option<PartitionHandling>> = PARTITION_HANDLINGS.map((h) => ({ value: h, label: h, disabledReason: handlingGate[h] }));
  return (
    <section className="cl-section" aria-labelledby="cl-set-h">
      <h2 id="cl-set-h">{t("cluster.settings")}</h2>
      <SelectField
        label={t("cluster.metadataStore")} info="metadataStore" value={store} options={storeOptions} disabled={khepriOnly}
        hint={khepriOnly ? t("cluster.khepriOnly") : undefined} onChange={(x) => setCluster(site, (e) => { e.metadataStore = x; })}
      />
      <SelectField
        label={t("cluster.partitionHandling")} info="partitionHandling" value={c.partitionHandling} options={handlingOptions}
        disabled={store === "khepri"} hint={store === "khepri" ? t("cluster.khepriNoHandling") : undefined}
        onChange={(x) => setCluster(site, (e) => { e.partitionHandling = x; })}
      />
      <h3>{t("cluster.nodes")}</h3>
      <ul className="cl-nodelist">
        {c.nodes.map((n) => (
          <li key={n.id}>
            <TextField label={t("cluster.nodeName")} mono value={n.name} onCommit={(x) => setNode(site, n.id, (e) => { e.name = x.trim() === "" ? e.name : x.trim(); })} />
            <TextField label={t("cluster.az")} mono value={n.az ?? ""} placeholder={t("cluster.noAz")} onCommit={(x) => setNode(site, n.id, (e) => { e.az = x.trim() === "" ? null : x.trim(); })} />
            <button type="button" className="ctl small danger" disabled={c.nodes.length <= 1} onClick={() => removeClusterNode(site, n.id)}>
              {t("cluster.removeNode", { node: n.name })}
            </button>
          </li>
        ))}
      </ul>
      <div className="row-actions">
        <button type="button" className="ctl" disabled={c.nodes.length >= 9} onClick={() => addClusterNode(site)}>{t("cluster.addNode")}</button>
        <button type="button" className="ctl" onClick={() => removeCluster(site)}>{t("cluster.removeCluster")}</button>
      </div>
    </section>
  );
}

function ScheduledEvents({ c, site }: { c: ClusterSpec; site: string | null }) {
  const { t } = useTranslation();
  const actionOptions: Array<Option<ClusterAction>> = CLUSTER_ACTIONS.map((a) => ({ value: a, label: t(`cluster.action.${a}`) }));
  const nodeOptions: Array<Option<string>> = c.nodes.map((n) => ({ value: n.id, label: n.name }));
  return (
    <section className="cl-section" aria-labelledby="cl-ev-h">
      <div className="label-row"><h2 id="cl-ev-h">{t("cluster.events")}</h2><InfoTip topic="clusterEvents" title={t("cluster.events")} /></div>
      {c.events.length === 0 && <p className="field-hint">{t("cluster.noEvents")}</p>}
      <ol className="cl-events">
        {c.events.map((e, i) => (
          // Events are kept sorted by time; the index is their identity in the editor.
          <li key={`${i}-${e.at}-${e.action}`}>
            <NumberField label={t("cluster.at")} unit="ms" min={0} step={500} value={e.at} onCommit={(x) => setClusterEvent(site, i, (d) => { d.at = x ?? 0; })} />
            <SelectField label={t("cluster.action")} value={e.action} options={actionOptions} onChange={(x) => setClusterEvent(site, i, (d) => { d.action = x; })} />
            {e.action !== "heal" && (
              <SelectField label={t("cluster.node")} value={e.node ?? c.nodes[0]?.id ?? ""} options={nodeOptions} onChange={(x) => setClusterEvent(site, i, (d) => { d.node = x; })} />
            )}
            <button type="button" className="ctl small" onClick={() => removeClusterEvent(site, i)}>{t("cluster.removeEvent")}</button>
          </li>
        ))}
      </ol>
      <button type="button" className="ctl" onClick={() => addClusterEvent(site)}>{t("cluster.addEvent")}</button>
    </section>
  );
}
