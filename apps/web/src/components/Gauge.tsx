import type { NotionVisual } from "@boussole/course-pack";
import { type CSSProperties, useId, useState } from "react";
import { ignoreHeldKey } from "./held-key.ts";
import "./Gauge.css";

type Props = Pick<Extract<NotionVisual, { template: "gauge" }>, "title" | "limit" | "unit" | "segments">;

/** fr-FR and not fr-CA: only the first puts a narrow no-break space between thousands. */
const FRENCH = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 3 });
/** To the decimals shown: 0.1 + 0.2 fits a limit of 0.3. */
const rounded = (n: number) => Number(n.toFixed(3));
const sum = (segments: Props["segments"]) => rounded(segments.reduce((n, s) => n + s.value, 0));

/** The "Jauge" template: a quantity against a limit, with segments the student removes and puts back. */
export function Gauge({ title, limit, unit, segments }: Props) {
  const [removed, setRemoved] = useState<string[]>([]);
  const [changed, setChanged] = useState("");
  const titleId = useId();
  const kept = segments.filter((s) => !removed.includes(s.id));
  const total = sum(kept);
  const over = rounded(total - limit);
  // The scale never changes, so the limit stays in place and the fill shrinks back under it.
  const scale = Math.max(limit, sum(segments));
  const percent = (n: number) => `${(n / scale) * 100}%`;
  const quantity = (n: number) => `${FRENCH.format(n)}\u00a0${unit}`;
  const toggle = ({ id, label }: Props["segments"][number]) => {
    const off = removed.includes(id);
    setRemoved(off ? removed.filter((r) => r !== id) : [...removed, id]);
    setChanged(`${label} ${off ? "remis" : "retiré"}. `);
  };
  return (
    <section className="card gauge" aria-labelledby={titleId}>
      <div className="gauge-head">
        <h2 id={titleId}>{title}</h2>
        <p>
          Total : {quantity(total)} · Limite : {quantity(limit)}
        </p>
      </div>
      <div className="gauge-scale" aria-hidden="true" style={{ "--limit": percent(limit) } as CSSProperties}>
        <span className="gauge-limit">limite</span>
        <div className="gauge-bar">
          {kept
            .filter((s) => s.value > 0)
            .map((s) => (
              <span key={s.id} className={kind(s)} style={{ width: percent(s.value) }} />
            ))}
        </div>
      </div>
      <p role="status" className={over > 0 ? "over" : "fits"}>
        {changed && <span className="sr-only">{changed}</span>}
        {over > 0 ? `Ça dépasse de ${quantity(over)}.` : `Ça tient : marge de ${quantity(Math.abs(over))}.`}
      </p>
      <ul>
        {segments.map((s) => {
          const off = removed.includes(s.id);
          return (
            <li key={s.id} className={off ? "off" : ""}>
              <span className={`swatch ${kind(s)}`} />
              <span className="label">{s.label}</span>
              <span className="value">
                {quantity(s.value)}
                {off && " · retiré"}
              </span>
              {s.removable && (
                <button onKeyDown={ignoreHeldKey} onClick={() => toggle(s)}>
                  {off ? "Remettre" : "Retirer"}
                  <span className="sr-only"> {s.label}</span>
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

const kind = (s: Props["segments"][number]) => (s.removable ? "removable" : "fixed");
