/**
 * Throughput mode: the scenario as flows (msg/s, depths) over a chosen time span and load factor,
 * for capacity planning. Tables carry every figure; the small charts only repeat them.
 */
import { useDeferredValue, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { siteOf } from "../../engine/scenario";
import { THROUGHPUT_ASSUMPTIONS, type QueueFlow, simulateThroughput } from "../../engine/throughput";
import { InfoTip } from "../InfoTip";
import { useEditor } from "../topology/editor";
import { NumberField, type Option, SelectField } from "../topology/fields";
import { useFormat } from "../topology/format";
import { openCatalog } from "../topology/session";

const HORIZONS = [10_000, 60_000, 600_000, 3_600_000] as const;

/** Depth over time as a line; decoration next to the numbers in the table. */
function Spark({ values, limit }: { values: number[]; limit?: number | null }) {
  const w = 120;
  const h = 28;
  const max = Math.max(1, ...values, limit ?? 0);
  const pts = values.map((v, i) => `${((i / Math.max(1, values.length - 1)) * w).toFixed(1)},${(h - (v / max) * (h - 2) - 1).toFixed(1)}`).join(" ");
  return (
    <svg className="spark" viewBox={`0 0 ${w} ${h}`} width={w} height={h} aria-hidden="true">
      {limit !== undefined && limit !== null && <line x1="0" x2={w} y1={h - (limit / max) * (h - 2) - 1} y2={h - (limit / max) * (h - 2) - 1} className="spark-limit" />}
      <polyline points={pts} />
    </svg>
  );
}

export function ThroughputView() {
  const { t } = useTranslation();
  const f = useFormat();
  const scenario = useEditor((st) => st.scenario);
  const [horizonMs, setHorizon] = useState<number>(60_000);
  const [scale, setScale] = useState<number>(1);
  const input = useDeferredValue({ scenario, horizonMs, scale });
  const r = useMemo(() => simulateThroughput(input.scenario, { horizonMs: input.horizonMs, scale: input.scale }), [input]);
  const multi = scenario.sites.length > 0;
  const where = (id: string): string => {
    const site = siteOf(scenario, id);
    return site === null ? t("cluster.main") : (scenario.sites.find((x) => x.id === site)?.name ?? site);
  };
  const horizonOptions: Array<Option<string>> = HORIZONS.map((h) => ({ value: String(h), label: f.time(h) }));
  const empty = scenario.clients.producers.length === 0;
  const A = THROUGHPUT_ASSUMPTIONS;
  const stateText = (q: QueueFlow): string => t(`tp.state.${q.state}`) + (q.flow ? `, ${t("tp.flow")}` : "");
  const rate = (n: number): string => (n === 0 ? "–" : f.rate(n));

  return (
    <div className="page tp">
      <div className="page-head">
        <h1>{t("tp.title")}</h1>
        <p>{t("tp.subtitle")}</p>
      </div>
      <div className="tp-controls">
        <SelectField label={t("tp.horizon")} value={String(horizonMs)} options={horizonOptions} onChange={(v) => setHorizon(Number(v))} />
        <NumberField label={t("tp.scale")} info="tpScale" unit="×" min={0.1} max={1000} step={0.5} value={scale} onCommit={(v) => setScale(v ?? 1)} />
        <InfoTip topic="throughput" title={t("tp.title")} />
      </div>
      <p className="note">{t("tp.estimates")}</p>
      {empty ? (
        <div className="empty">
          <p>{t("tp.empty")}</p>
          <button type="button" className="ctl" onClick={() => { location.hash = "#/topology"; openCatalog(); }}>{t("catalog.title")}</button>
        </div>
      ) : (
        <>
          {(r.alarm.memory || r.alarm.disk) && (
            <p className="tp-alarm" role="status">{t("tp.alarm", { resource: [r.alarm.memory ? t("broker.resource.memory") : null, r.alarm.disk ? t("broker.resource.disk") : null].filter((x) => x !== null).join(", ") })}</p>
          )}
          <section aria-labelledby="tp-q">
            <h2 id="tp-q">{t("list.queues")}</h2>
            <div className="table-wrap">
              <table className="tbl">
                <thead>
                  <tr>
                    <th scope="col">{t("insp.name")}</th>{multi && <th scope="col">{t("insp.cluster")}</th>}
                    <th scope="col" className="num">{t("tp.in")}</th><th scope="col" className="num">{t("tp.out")}</th>
                    <th scope="col" className="num">{t("tp.depthEnd")}</th><th scope="col" className="num">{t("tp.depthPeak")}</th>
                    <th scope="col" className="num">{t("tp.wait")}</th><th scope="col" className="num">{t("tp.losses")}</th>
                    <th scope="col">{t("tp.state")}</th><th scope="col"><span className="sr-only">{t("tp.chart")}</span></th>
                  </tr>
                </thead>
                <tbody>
                  {r.queues.map((q) => (
                    <tr key={q.id} className={`tp-${q.state}`}>
                      <th scope="row" className="mono">{q.kind === "federation" ? t("tp.federationBuffer", { name: q.name }) : q.name}</th>
                      {multi && <td>{q.site === null ? t("cluster.main") : (scenario.sites.find((x) => x.id === q.site)?.name ?? q.site)}</td>}
                      <td className="num">{rate(q.inRate)}</td><td className="num">{rate(q.outRate)}</td>
                      <td className="num">{f.num(q.depthEnd)}</td><td className="num">{f.num(q.depthPeak)}</td>
                      <td className="num">{q.waitMs === null ? (q.kind === "stream" || q.kind === "super-stream" ? "–" : "∞") : f.ms(q.waitMs)}</td>
                      <td className="num">{rate(q.droppedRate + q.rejectedRate + q.expiredRate)}</td>
                      <td>{stateText(q)}</td>
                      <td><Spark values={q.depth} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="field-hint">{t("tp.queuesHint")}</p>
          </section>

          <section aria-labelledby="tp-p">
            <h2 id="tp-p">{t("list.producers")}</h2>
            <div className="table-wrap">
              <table className="tbl">
                <thead>
                  <tr>
                    <th scope="col">{t("insp.name")}</th>{multi && <th scope="col">{t("insp.cluster")}</th>}
                    <th scope="col" className="num">{t("tp.offered")}</th><th scope="col" className="num">{t("tp.accepted")}</th>
                    <th scope="col" className="num">{t("tp.flowShare")}</th><th scope="col" className="num">{t("tp.blockedShare")}</th>
                    <th scope="col" className="num">{t("tp.unroutable")}</th>
                  </tr>
                </thead>
                <tbody>
                  {r.producers.map((p) => (
                    <tr key={p.id}>
                      <th scope="row">{p.name}</th>{multi && <td>{where(p.id)}</td>}
                      <td className="num">{rate(p.offered)}</td><td className="num">{rate(p.accepted)}</td>
                      <td className="num">{f.num(p.flowShare * 100)} %</td><td className="num">{f.num(p.blockedShare * 100)} %</td>
                      <td className="num">{rate(p.unroutable)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {r.consumers.length > 0 && (
            <section aria-labelledby="tp-c">
              <h2 id="tp-c">{t("list.consumers")}</h2>
              <div className="table-wrap">
                <table className="tbl">
                  <thead>
                    <tr>
                      <th scope="col">{t("insp.name")}</th>{multi && <th scope="col">{t("insp.cluster")}</th>}
                      <th scope="col" className="num">{t("tp.rate")}</th><th scope="col" className="num">{t("tp.capacity")}</th>
                      <th scope="col" className="num">{t("tp.utilisation")}</th><th scope="col" className="num">{t("tp.lag")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.consumers.map((c) => (
                      <tr key={c.id}>
                        <th scope="row">{c.name}</th>{multi && <td>{where(c.id)}</td>}
                        <td className="num">{rate(c.rate)}</td><td className="num">{rate(c.capacity)}</td>
                        <td className="num">{f.num(c.utilisation * 100)} %</td><td className="num">{c.lag === null ? "–" : f.num(c.lag)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {r.links.length > 0 && (
            <section aria-labelledby="tp-l">
              <h2 id="tp-l">{t("tp.links")}</h2>
              <div className="table-wrap">
                <table className="tbl">
                  <thead><tr><th scope="col">{t("insp.name")}</th><th scope="col" className="num">{t("tp.rate")}</th><th scope="col" className="num">{t("tp.capacity")}</th></tr></thead>
                  <tbody>
                    {r.links.map((l) => (
                      <tr key={l.id}><th scope="row">{l.name}</th><td className="num">{rate(l.rate)}</td><td className="num">{rate(l.capacity)}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <section aria-labelledby="tp-r">
            <h2 id="tp-r">{t("tp.resources")}</h2>
            <dl className="tp-res">
              <dt>{t("insp.memoryUsed")}</dt>
              <dd>{f.bytes(r.memory.at(-1) ?? 0)} <Spark values={r.memory} limit={scenario.broker.memoryLimit} /></dd>
              <dt>{t("insp.diskUsed")}</dt>
              <dd>{f.bytes(r.disk.at(-1) ?? 0)} <Spark values={r.disk} limit={scenario.broker.diskLimit} /></dd>
            </dl>
          </section>
        </>
      )}

      <details className="tp-assumptions">
        <summary>{t("tp.assumptions")}</summary>
        <ul>
          <li>{t("tp.a.capacity", { classic: f.num(A.queueCapacity.classic), quorum: f.num(A.queueCapacity.quorum), stream: f.num(A.queueCapacity.stream) })}</li>
          <li>{t("tp.a.bandwidth", { classic: f.bytes(A.queueBandwidth.classic), quorum: f.bytes(A.queueBandwidth.quorum), stream: f.bytes(A.queueBandwidth.stream) })}</li>
          <li>{t("tp.a.stream", { factor: A.streamProtocolFactor, batch: A.maxBatchFactor })}</li>
          <li>{t("tp.a.compression", { gzip: A.compressionRatio.gzip, snappy: A.compressionRatio.snappy, lz4: A.compressionRatio.lz4, zstd: A.compressionRatio.zstd })}</li>
          <li>{t("tp.a.consumers")}</li>
          <li>{t("tp.a.routing")}</li>
          <li>{t("tp.a.notModelled")}</li>
        </ul>
      </details>
    </div>
  );
}
