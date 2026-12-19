// What the FlowGuard IBC sensor board adds besides the level:
//   * ProductTemp: product temperature measured by the probe in the IBC (shown as read, no limit).
//   * LastCycle:   the short last row. A 1000 L IBC almost never holds a whole number of 6-bottle rows, so the last row
//                  uses only the nozzles the product can still fill; the operator switches the others OFF on the HMI
//                  (FILLING SETTING page). Rows left = (litres − dead volume) ÷ bottle volume ÷ nozzles.
import { Icon } from './ui';
import { fmt } from '../lib/format';
import type { LineState } from '../api/contract';

/** Compact chip: "Product 22.4 °C". */
export function ProductTemp({ line }: { line: LineState }) {
  const t = line.ibc.tempC;
  return (
    <span className="temp-chip tone-neutral" title="Probe in the IBC (FlowGuard sensor)">
      <Icon.thermo width={16} height={16} />
      <span>Product</span>
      <b>{t === null || t === undefined ? '–' : `${fmt(t, 1)} °C`}</b>
    </span>
  );
}

/** Rows left in the IBC and the short last row; highlighted when the operator has to act. */
export function LastCycle({ line }: { line: LineState }) {
  const lc = line.lastCycle;
  const rows = line.ibc.fullCyclesLeft;
  const last = line.ibc.lastCycleBottles;
  if (lc && lc.planned && lc.bottles > 0) {
    return (
      <div className={`last-cycle act${lc.active ? ' running' : ''}`} role="status">
        <b>{lc.active ? `Last cycle running: ${lc.bottles} bottle${lc.bottles > 1 ? 's' : ''}` : `Last cycle: ${lc.bottles} bottle${lc.bottles > 1 ? 's' : ''} left`}</b>
        <span>
          {lc.active
            ? `Then change the IBC and switch ${lc.offLabel} back ON.`
            : `Load ${lc.bottles} bottle${lc.bottles > 1 ? 's' : ''}, switch ${lc.offLabel} OFF on the HMI (Filling setting page).`}
        </span>
        <NozzleRow on={lc.bottles} of={lc.nozzles} />
      </div>
    );
  }
  if (rows === null || rows === undefined) return null;
  const fillable = line.ibc.fillableBottles;
  return (
    <div className={`last-cycle${lc?.alert ? ' act' : ''}`}>
      <span>
        {fillable != null && <><b>{fmt(fillable)}</b> bottles fillable, </>}
        <b>{fmt(rows)}</b> full rows left{last ? <>, then a last row of <b>{last}</b> bottle{last > 1 ? 's' : ''}</> : ', then change the IBC'}
      </span>
    </div>
  );
}

function NozzleRow({ on, of }: { on: number; of: number }) {
  return (
    <span className="nz-row" aria-label={`Nozzles 1 to ${on} ON, ${on + 1} to ${of} OFF`}>
      {Array.from({ length: of }, (_, i) => (
        <i key={i} className={i < on ? 'on' : 'off'}>{i + 1}</i>
      ))}
    </span>
  );
}
