// Live figures come from the two FlowGuard sensors (the PLC / HMI cannot be read):
//   bottles  = fills confirmed by the sync sensor × nozzles in use
//   product  = IBC level sensor (+ short last row of the IBC)
import { useFlow, usePoll } from '../../lib/store';
import { api } from '../../api/http';
import { Icon, Section, Tile } from '../../components/ui';
import { Bars } from '../../components/viz';
import { Num } from '../../components/Motion';
import { TrendChart } from '../../components/charts';
import { clock, duration, fmt } from '../../lib/format';
import { sizeLabel } from '../../lib/products';
import { LastCycle } from '../../components/IbcExtras';

export function ProcessView() {
  const { line } = useFlow();
  const hist = usePoll(() => api.history(60, 300), [], 5000);
  const prod = usePoll(() => api.production(), [], 5000);
  const shift = usePoll(() => api.shift(), [], 5000);
  if (!line) return <div className="view"><p className="empty">Waiting for line data…</p></div>;
  const pts = hist.data?.points ?? [];
  const rows = prod.data?.rows ?? [];
  const used = line.consumption?.productLitres;
  const fills = shift.data?.current?.batches;
  // bottles per 5-minute slot, from the output counter in the history (the last 6 slots)
  const bins: { label: string; value: number }[] = [];
  if (pts.length > 1) {
    const slot = 5 * 60 * 1000;
    const byKey = new Map<number, { first: number; last: number }>();
    pts.forEach((p) => {
      if (p.output === undefined) return;
      const k = Math.floor(Date.parse(p.ts) / slot);
      const e = byKey.get(k);
      if (!e) byKey.set(k, { first: p.output, last: p.output });
      else e.last = p.output;
    });
    const keys = [...byKey.keys()].sort((a, b) => a - b).slice(-6);
    keys.forEach((k, i) => {
      const e = byKey.get(k)!;
      const prev = i > 0 ? byKey.get(keys[i - 1])!.last : e.first;
      bins.push({ label: new Date(k * slot).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }), value: Math.max(0, e.last - prev) });
    });
  }

  return (
    <div className="view view-process">
      <div className="tiles-4" aria-label="This shift">
        <Tile tone="blue" icon={<Icon.stack />} label="Bottles filled" value={<Num value={line.counters.output} />} sub="this shift" />
        <Tile tone="aqua" icon={<Icon.check />} label="Fills" value={fills !== undefined ? <Num value={fills} /> : '–'} sub="rows of bottles" />
        <Tile tone="magenta" icon={<Icon.drop />} label="Product used" value={used !== undefined ? <Num value={used} digits={1} /> : '–'} unit="L" sub="this shift" />
        <Tile
          tone={line.ibc.levelPct < 5 ? 'bad' : line.ibc.levelPct < 10 ? 'warn' : 'violet'} icon={<Icon.rate />}
          label="IBC left" value={<Num value={line.ibc.litres} />} unit="L"
          sub={`${fmt(line.ibc.levelPct, 0)} % of 1000 L, ${line.consumption?.ibcChanges ?? 0} IBC changes`}
        />
      </div>

      <div className="grid">
        <Section className="span-8" title="IBC level">
          <TrendChart
            times={pts.map((p) => p.ts)}
            series={[{ name: 'IBC', color: 'var(--c1)', values: pts.map((p) => p.ibcPct ?? null) }]}
            yMin={0} yMax={100} unit="%" digits={0} height={250}
            threshold={10} thresholdLabel="Below 10 %: prepare the next IBC"
          />
          <LastCycle line={line} />
        </Section>
        <Section className="span-4" title="Bottles per 5 min">
          <Bars data={bins} highlight={bins.length - 1} height={250} />
        </Section>
      </div>

      <Section title="Production by product" aside={prod.error ? <span>{prod.error}</span> : undefined}>
        {rows.length === 0 ? (
          <p className="empty">No production logged yet.</p>
        ) : (
          <div className="table-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th>Product</th><th className="r">Bottle</th><th className="r">Filling</th><th className="r">Stopped</th>
                  <th className="r">Bottles</th><th className="r">Litres</th><th className="r">Last seen</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.productId} className={r.productId === prod.data?.activeId ? 'row-active' : undefined}>
                    <th scope="row">{r.name}{r.productId === prod.data?.activeId && <span className="tag tag-run">running</span>}</th>
                    <td className="r">{r.volumeMl ? sizeLabel(r.volumeMl) : '–'}</td>
                    <td className="r num">{duration(r.runS)}</td>
                    <td className="r num">{duration(r.stopS)}</td>
                    <td className="r num">{fmt(r.bottles)}</td>
                    <td className="r num">{r.litres !== null ? fmt(r.litres, 1) : '–'}</td>
                    <td className="r num">{clock(r.lastTs ?? undefined)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
    </div>
  );
}
