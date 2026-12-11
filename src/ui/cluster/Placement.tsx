/** Inspector sections for the cluster: where a queue lives and which node a client connects to. */
import { useTranslation } from "react-i18next";
import { isAvailable } from "../../engine/features";
import { LEADER_LOCATORS, type LeaderLocator, type ClusterSpec, type ConsumerSpec, type ProducerSpec, type QueueSpec, type Scenario, defaultCluster, siteOf } from "../../engine/scenario";
import { clusterSpecOf } from "./edit";
import { InfoTip } from "../InfoTip";
import { useSim } from "../simStore";
import { update } from "../topology/editor";
import { CheckField, NumberField, type Option, SelectField } from "../topology/fields";
import { gateReason } from "../topology/gate";

type MirrorMode = "none" | "all" | "exactly";
const MIRROR_MODES: MirrorMode[] = ["none", "all", "exactly"];

function Sec({ title, info, children }: { title: string; info: string; children: React.ReactNode }) {
  return (
    <section className="insp-sec">
      <div className="label-row"><h3>{title}</h3><InfoTip topic={info} title={title} /></div>
      {children}
    </section>
  );
}

function nodeOptions(c: ClusterSpec, t: (k: string) => string): Array<Option<string>> {
  return [{ value: "", label: t("cluster.firstNode") }, ...c.nodes.map((n) => ({ value: n.id, label: n.name }))];
}

/** The cluster an entity lives in. */
function homeCluster(s: Scenario, id: string): { site: string | null; c: ClusterSpec } {
  const site = siteOf(s, id);
  return { site, c: clusterSpecOf(s, site) ?? defaultCluster() };
}

export function QueuePlacement({ q, s }: { q: QueueSpec; s: Scenario }) {
  const { t } = useTranslation();
  const { site, c } = homeCluster(s, q.id);
  const cluster = useSim((st) => (site === null ? st.snap?.cluster : st.snap?.sites[site]?.cluster) ?? null);
  const live = cluster?.replicas.filter((r) => r.queueId === q.id);
  if (c.nodes.length === 0) return null;
  const v = s.rabbitmqVersion;
  const set = (fn: (e: QueueSpec) => void): void => update((d) => { const e = d.topology.queues.find((y) => y.id === q.id); if (e) fn(e); });
  const raft = q.type === "quorum" || q.type === "stream" || q.type === "super-stream";
  const locatorGate = gateReason(t, "queue.leaderLocator", v);
  const azGate = gateReason(t, "qq.azPlacement", v);
  const mirrorGate = gateReason(t, "queue.classic.mirroring", v);
  const locatorOptions: Array<Option<LeaderLocator>> = LEADER_LOCATORS.map((l) => ({
    value: l, label: l, disabledReason: l === "balanced" ? locatorGate : null,
  }));
  const mirrorOptions: Array<Option<MirrorMode>> = MIRROR_MODES.map((m) => ({ value: m, label: t(`cluster.mirror.${m}`) }));
  const mode: MirrorMode = q.mirroring?.mode ?? "none";
  const name = (id: string): string => c.nodes.find((n) => n.id === id)?.name ?? id;
  return (
    <Sec title={t("cluster.placement")} info="placement">
      <SelectField
        label={raft ? t("cluster.declaredOn") : t("cluster.queueNode")} value={q.node ?? ""} options={nodeOptions(c, t)}
        onChange={(x) => set((e) => { e.node = x === "" ? null : x; })}
      />
      <SelectField
        label={t("cluster.leaderLocator")} info="leaderLocator" value={q.leaderLocator} options={locatorOptions}
        onChange={(x) => set((e) => { e.leaderLocator = x; })}
      />
      {raft && (
        <NumberField
          label={q.type === "quorum" ? t("cluster.groupSize") : t("cluster.clusterSize")} info="replicas" min={1} max={c.nodes.length} nullable
          placeholder={t("insp.defaultIs", { value: q.type === "quorum" ? String(Math.min(3, c.nodes.length)) : String(c.nodes.length) })}
          value={q.replicas} onCommit={(x) => set((e) => { e.replicas = x; })}
        />
      )}
      {q.type === "quorum" && (
        <CheckField
          label={t("cluster.azPlacement")} info="azPlacement" checked={q.azPlacement && azGate === null} disabled={azGate !== null}
          hint={azGate ?? undefined} onChange={(x) => set((e) => { e.azPlacement = x; })}
        />
      )}
      {q.type === "classic" && (
        <>
          <SelectField
            label={t("cluster.mirroring")} info="mirroring" value={mode} options={mirrorOptions} disabled={mirrorGate !== null && mode === "none"}
            hint={mirrorGate ?? (mode !== "none" && isAvailable("queue.classic.mirroring", v) ? t("cluster.mirroringDeprecated") : undefined)}
            onChange={(x) => set((e) => { e.mirroring = x === "none" ? null : { mode: x, count: e.mirroring?.count ?? 2, sync: e.mirroring?.sync ?? "manual" }; })}
          />
          {q.mirroring !== null && (
            <>
              {q.mirroring.mode === "exactly" && (
                <NumberField
                  label={t("cluster.haParams")} min={1} max={c.nodes.length} value={q.mirroring.count}
                  onCommit={(x) => set((e) => { if (e.mirroring) e.mirroring.count = x ?? 2; })}
                />
              )}
              <SelectField
                label={t("cluster.haSyncMode")} value={q.mirroring.sync}
                options={[{ value: "manual", label: "manual" }, { value: "automatic", label: "automatic" }]}
                onChange={(x) => set((e) => { if (e.mirroring) e.mirroring.sync = x; })}
              />
            </>
          )}
        </>
      )}
      {live !== undefined && live.length > 0 && (
        <ul className="cl-members">
          {live.map((r) => (
            <li key={r.queue}>
              {live.length > 1 && <code>{r.queue}</code>}
              <span>{r.members.map((m) => `${name(m.node)}: ${t(`cluster.role.${m.role === "leader" ? "leaderShort" : m.role}`)}`).join(", ")}</span>
              {r.kind !== "classic" && <span className="field-hint">{t("cluster.termN", { term: r.term })}</span>}
            </li>
          ))}
        </ul>
      )}
    </Sec>
  );
}

export function ClientConnection({ client, kind, s }: { client: ProducerSpec | ConsumerSpec; kind: "producer" | "consumer"; s: Scenario }) {
  const { t } = useTranslation();
  const live = useSim((st) => (kind === "producer" ? st.snap?.producers[client.id] : st.snap?.consumers[client.id]));
  const { c } = homeCluster(s, client.id);
  if (c.nodes.length === 0) return null;
  const set = (fn: (e: ProducerSpec | ConsumerSpec) => void): void => update((d) => {
    const list: Array<ProducerSpec | ConsumerSpec> = kind === "producer" ? d.clients.producers : d.clients.consumers;
    const e = list.find((y) => y.id === client.id);
    if (e) fn(e);
  });
  const node = live?.node ?? null;
  const waiting = live !== undefined && "waiting" in live && live.waiting;
  return (
    <Sec title={t("cluster.connection")} info="clientNode">
      <p className="note" role="status">
        {node === null ? t("cluster.disconnected") : t("cluster.connectedTo", { node: c.nodes.find((n) => n.id === node)?.name ?? node })}
        {waiting ? ` ${t("cluster.waiting")}` : ""}
      </p>
      <SelectField label={t("cluster.connectTo")} value={client.node ?? ""} options={nodeOptions(c, t)} onChange={(x) => set((e) => { e.node = x === "" ? null : x; })} />
      <CheckField label={t("cluster.reconnect")} checked={client.reconnect} onChange={(x) => set((e) => { e.reconnect = x; })} />
    </Sec>
  );
}

/** Which cluster an exchange, queue or unconnected client belongs to (only with further clusters). */
export function SiteField({ s, value, onChange }: { s: Scenario; value: string | null; onChange: (site: string | null) => void }) {
  const { t } = useTranslation();
  if (s.sites.length === 0) return null;
  const options: Array<Option<string>> = [{ value: "", label: t("cluster.main") }, ...s.sites.map((x) => ({ value: x.id, label: x.name }))];
  return (
    <SelectField
      label={t("insp.cluster")} info="sites" value={value ?? ""} options={options} hint={t("insp.clusterHint")}
      onChange={(v) => onChange(v === "" ? null : v)}
    />
  );
}
