import { useTranslation } from "react-i18next";
import { SPEEDS } from "../../sim/protocol";
import { announce } from "../announce";
import { simSend, useSim } from "../simStore";
import { useFormat } from "./format";

function Icon({ d }: { d: string }) {
  return <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d={d} fill="currentColor" /></svg>;
}

export function SimControls() {
  const { t } = useTranslation();
  const f = useFormat();
  const running = useSim((s) => s.snap?.running ?? false);
  const speed = useSim((s) => s.snap?.speed ?? 1);
  const time = useSim((s) => s.snap?.time ?? 0);
  const overloaded = useSim((s) => s.snap?.overloaded ?? false);
  const idle = useSim((s) => s.snap !== null && !s.snap.hasPendingWork);

  return (
    <div className="simbar" role="group" aria-label={t("sim.label")}>
      <button
        type="button" className={`ctl icon${running ? "" : " primary"}`} aria-label={running ? t("sim.pause") : t("sim.play")} title={running ? t("sim.pause") : t("sim.play")}
        onClick={() => { simSend({ type: running ? "pause" : "play" }); announce(running ? t("sim.paused") : t("sim.running")); }}
      >
        {running ? <Icon d="M4 3h3v10H4zM9 3h3v10H9z" /> : <Icon d="M4 2.5v11l9-5.5z" />}
      </button>
      <button type="button" className="ctl icon" aria-label={t("sim.step")} title={t("sim.step")} onClick={() => simSend({ type: "step" })}>
        <Icon d="M3 2.5v11l7-5.5zM11 3h2v10h-2z" />
      </button>
      <button type="button" className="ctl icon" aria-label={t("sim.reset")} title={t("sim.reset")} onClick={() => { simSend({ type: "reset" }); announce(t("sim.wasReset")); }}>
        <Icon d="M8 2a6 6 0 1 1-5.6 3.9l1.9.7A4 4 0 1 0 8 4v2L4.5 3 8 0z" />
      </button>
      <label className="sr-only" htmlFor="sim-speed">{t("sim.speed")}</label>
      <select id="sim-speed" className="ctl" value={speed} onChange={(e) => simSend({ type: "speed", speed: Number(e.target.value) })}>
        {SPEEDS.map((s) => <option key={s} value={s}>{`${f.rate(s)}×`}</option>)}
      </select>
      <span className="clock" title={t("sim.clock")}>
        <span className="sr-only">{t("sim.clock")}: </span>{f.time(time)}
      </span>
      {overloaded && <span className="badge warn">{t("sim.overloaded")}</span>}
      {idle && <span className="badge">{t("sim.idle")}</span>}
    </div>
  );
}
