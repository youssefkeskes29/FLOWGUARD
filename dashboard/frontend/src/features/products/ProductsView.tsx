// Products: the day plan and the recipe book.
//   Day plan: two products a day at most; between them the line is drained and rinsed for 1 h (site data).
//   Recipe book: for each product, bottle size, nozzles used, the HMI setpoints to enter, the expected cycle, and what
//   follows from them (bottles per IBC, last row). "Run this" tells FlowGuard what the line is filling; it does not
//   change anything on the machine.
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { api, errorFields } from '../../api/http';
import { usePoll } from '../../lib/store';
import { Icon, PageIntro } from '../../components/ui';
import { fmt } from '../../lib/format';
import { sizeLabel, SIZES_ML, useProducts } from '../../lib/products';
import type { BottleShape, Product, ProductInput, ProductSource } from '../../api/contract';
import { BottleGlyph, SHAPE_LABEL } from '../../components/BottleGlyph';

const SHAPES: BottleShape[] = ['round', 'oval', 'jerrycan'];

const blank = (): ProductInput => ({
  name: '', volumeMl: 650, nozzlesUsed: 6, cycleS: 18, pumpSpeed: null, pumpSlowSpeed: null, fillSlowPct: null,
  conveyorSpeed: null, bottleDiameterMm: null, bottlesPerCarton: 12, setpoints: null, bottleShape: 'round', source: 'assumption', notes: '',
});

type Draft = Record<keyof ProductInput, string>;
const toDraft = (p: ProductInput): Draft => ({
  name: p.name,
  volumeMl: String(p.volumeMl),
  nozzlesUsed: String(p.nozzlesUsed),
  cycleS: String(p.cycleS),
  pumpSpeed: p.pumpSpeed?.toString() ?? '',
  pumpSlowSpeed: p.pumpSlowSpeed?.toString() ?? '',
  fillSlowPct: p.fillSlowPct?.toString() ?? '',
  conveyorSpeed: p.conveyorSpeed?.toString() ?? '',
  bottleDiameterMm: p.bottleDiameterMm?.toString() ?? '',
  bottlesPerCarton: p.bottlesPerCarton?.toString() ?? '',
  setpoints: p.setpoints?.join(', ') ?? '',
  bottleShape: p.bottleShape ?? 'round',
  source: p.source,
  notes: p.notes,
});
const n =(s: string) => (s.trim() === '' ? null : Number(s));
const fromDraft = (d: Draft): ProductInput => ({
  name: d.name.trim(),
  volumeMl: Number(d.volumeMl),
  nozzlesUsed: Number(d.nozzlesUsed),
  cycleS: Number(d.cycleS),
  pumpSpeed: n(d.pumpSpeed),
  pumpSlowSpeed: n(d.pumpSlowSpeed),
  fillSlowPct: n(d.fillSlowPct),
  conveyorSpeed: n(d.conveyorSpeed),
  bottleDiameterMm: n(d.bottleDiameterMm),
  bottlesPerCarton: n(d.bottlesPerCarton),
  setpoints: d.setpoints.trim() === '' ? null : d.setpoints.split(/[,\s;]+/).filter(Boolean).map(Number),
  bottleShape: d.bottleShape as BottleShape,
  source: d.source as ProductSource,
  notes: d.notes,
});

function Field({ label, name, d, set, err, unit, hint, type = 'text', inputMode }: {
  label: string; name: keyof Draft; d: Draft; set: (k: keyof Draft, v: string) => void; err?: string; unit?: string; hint?: string;
  type?: string; inputMode?: 'numeric' | 'decimal';
}) {
  const id = `f-${name}`;
  return (
    <div className={`field${err ? ' has-err' : ''}`}>
      <label htmlFor={id}>{label}</label>
      <div className="field-input">
        <input id={id} name={name} type={type} inputMode={inputMode} value={d[name]} onChange={(e) => set(name, e.target.value)} aria-invalid={!!err} aria-describedby={err || hint ? `${id}-h` : undefined} autoComplete="off" />
        {unit && <span className="field-unit">{unit}</span>}
      </div>
      {(err || hint) && <span id={`${id}-h`} className={err ? 'field-err' : 'field-hint'}>{err ?? hint}</span>}
    </div>
  );
}

function Editor({ initial, id, onDone, onCancel, onDelete }: { initial: ProductInput; id: string | null; onDone: () => void; onCancel: () => void; onDelete?: () => void }) {
  const [d, setD] = useState<Draft>(toDraft(initial));
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof Draft, v: string) => setD((x) => ({ ...x, [k]: v }));
  const preview = useMemo(() => {
    const v = Number(d.volumeMl), nz = Number(d.nozzlesUsed), cy = Number(d.cycleS);
    if (!(v > 0 && nz > 0 && cy > 0)) return null;
    const perIbc = Math.floor(1_000_000 / v);
    // same rule as the backend (domain/ibc-plan.js): 3 L the pump cannot pick up (assumption)
    const usable = Math.floor(((1000 - 3) * 1000 + 1e-6) / v);
    return { perIbc, lpb: (nz * v) / 1000, ibcMin: Math.round(((perIbc / nz) * cy) / 60), lastRow: usable % nz };
  }, [d.volumeMl, d.nozzlesUsed, d.cycleS]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    setErrs({});
    try {
      const body = fromDraft(d);
      if (id) await api.updateProduct(id, body);
      else await api.createProduct(body);
      onDone();
    } catch (err) {
      const f = errorFields(err);
      if (f) setErrs(f);
      setMsg((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="editor" onSubmit={submit} noValidate>
      <header className="editor-head">
        <h2>{id ? `Edit ${initial.name}` : 'New product'}</h2>
        <button type="button" className="btn quiet" onClick={onCancel}>Cancel</button>
      </header>

      <fieldset>
        <legend>Product</legend>
        <Field label="Name" name="name" d={d} set={set} err={errs.name} hint="As shown on the HMI recipe page" />
        <div className="field">
          <span className="field-label" id="size-l">Bottle size</span>
          <div className="seg" role="group" aria-labelledby="size-l">
            {SIZES_ML.map((v) => (
              <button key={v} type="button" aria-pressed={Number(d.volumeMl) === v} onClick={() => set('volumeMl', String(v))}>{sizeLabel(v)}</button>
            ))}
          </div>
          <div className="field-input narrow">
            <input aria-label="Other size in ml" inputMode="numeric" value={d.volumeMl} onChange={(e) => set('volumeMl', e.target.value)} aria-invalid={!!errs.volumeMl} />
            <span className="field-unit">ml</span>
          </div>
          {errs.volumeMl && <span className="field-err">{errs.volumeMl}</span>}
        </div>
        <div className="field">
          <span className="field-label" id="shape-l">Bottle form</span>
          <div className="seg" role="group" aria-labelledby="shape-l">
            {SHAPES.map((s) => (
              <button key={s} type="button" aria-pressed={d.bottleShape === s} onClick={() => set('bottleShape', s)}>
                <BottleGlyph shape={s} size={16} /> {SHAPE_LABEL[s]}
              </button>
            ))}
          </div>
        </div>
        <Field label="Bottle diameter" name="bottleDiameterMm" d={d} set={set} err={errs.bottleDiameterMm} unit="mm" inputMode="decimal" />
        <Field label="Bottles per carton" name="bottlesPerCarton" d={d} set={set} err={errs.bottlesPerCarton} inputMode="numeric" />
      </fieldset>

      <fieldset>
        <legend>Line settings</legend>
        <div className="field">
          <span className="field-label" id="nz-l">Nozzles used</span>
          <div className="seg" role="group" aria-labelledby="nz-l">
            {[1, 2, 3, 4, 5, 6].map((v) => (
              <button key={v} type="button" aria-pressed={Number(d.nozzlesUsed) === v} onClick={() => set('nozzlesUsed', String(v))}>{v}</button>
            ))}
          </div>
          {errs.nozzlesUsed && <span className="field-err">{errs.nozzlesUsed}</span>}
        </div>
        <Field label="Batch cycle" name="cycleS" d={d} set={set} err={errs.cycleS} unit="s" inputMode="decimal" hint="Load + fill + release, one batch" />
        <Field label="Pump speed" name="pumpSpeed" d={d} set={set} err={errs.pumpSpeed} inputMode="decimal" />
        <Field label="Pump slow speed" name="pumpSlowSpeed" d={d} set={set} err={errs.pumpSlowSpeed} inputMode="decimal" />
        <Field label="Switch to slow at" name="fillSlowPct" d={d} set={set} err={errs.fillSlowPct} unit="%" inputMode="numeric" />
        <Field label="Nozzle setpoints 1–6" name="setpoints" d={d} set={set} err={errs.setpoints} hint="Six values, comma separated" />
      </fieldset>

      <fieldset>
        <Field label="Notes" name="notes" d={d} set={set} />
      </fieldset>

      {preview && (
        <dl className="editor-preview" aria-live="polite">
          <div><dt>Per batch</dt><dd className="num">{fmt(preview.lpb, 2)} L</dd></div>
          <div><dt>One IBC fills</dt><dd className="num">{fmt(preview.perIbc)} bottles</dd></div>
          <div><dt>IBC lasts</dt><dd className="num">{fmt(preview.ibcMin)} min</dd></div>
          <div><dt>Last row of an IBC</dt><dd className="num">{preview.lastRow ? `${preview.lastRow} bottle${preview.lastRow > 1 ? 's' : ''}` : 'full row'}</dd></div>
        </dl>
      )}

      {msg && <p className="note err" role="alert">{msg}</p>}
      <div className="editor-actions">
        <button className="btn primary" type="submit" disabled={busy}>{busy ? 'Saving…' : id ? 'Save changes' : 'Add product'}</button>
        {onDelete && <button type="button" className="btn quiet danger" onClick={onDelete} disabled={busy}>Delete this product</button>}
      </div>
    </form>
  );
}

function ProductRow({ p, onEdit, onRun, busy }: { p: Product; onEdit: () => void; onRun: () => void; busy: boolean }) {
  return (
    <tr className={p.active ? 'row-active' : undefined}>
      <th scope="row">
        <span className="prod-name">{p.name}</span>
        {p.active && <span className="tag tag-run">running</span>}
      </th>
      <td className="r num">
        <span className="bottle-cell" title={`${SHAPE_LABEL[p.bottleShape ?? 'round']} bottle`}>
          <BottleGlyph shape={p.bottleShape ?? 'round'} size={18} />
          {sizeLabel(p.volumeMl)}
        </span>
      </td>
      <td className="r">
        <span className="nozzle-dots" aria-label={`${p.nozzlesUsed} of 6 nozzles`}>
          {[1, 2, 3, 4, 5, 6].map((i) => <i key={i} className={i <= p.nozzlesUsed ? 'on' : ''} />)}
        </span>
      </td>
      <td className="r num">{fmt(p.cycleS, 1)} s</td>
      <td className="r num">{p.pumpSpeed ?? '–'} / {p.pumpSlowSpeed ?? '–'}</td>
      <td className="r num">{fmt(p.derived.bottlesPerIbc)}</td>
      <td className="r num" title="Bottles in the short last row of a full IBC (the other nozzles OFF on the HMI)">
        {p.derived.lastCycleBottles ? `${p.derived.lastCycleBottles} of ${p.nozzlesUsed}` : 'full'}
      </td>
      <td className="r actions">
        {!p.active && <button className="btn sm" onClick={onRun} disabled={busy}>Run this</button>}
        <button className="btn sm quiet" onClick={onEdit}>Edit</button>
      </td>
    </tr>
  );
}

/** Day plan: first product → drain and rinse (1 h, site data) → second product (or none) from the change time. */
function DayPlanCard() {
  const { products } = useProducts();
  const plan = usePoll(() => api.schedule(), [], 15000);
  const [firstId, setFirstId] = useState('');
  const [secondId, setSecondId] = useState('');
  const [changeAt, setChangeAt] = useState('12:00');
  const dirty = useRef(false);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // load the saved plan into the form, unless the owner is editing it
  useEffect(() => {
    const p = plan.data;
    if (!p || dirty.current) return;
    setFirstId(p.firstId);
    setSecondId(p.secondId ?? '');
    setChangeAt(p.changeAt);
  }, [plan.data]);

  const edit = <T,>(fn: (v: T) => void) => (v: T) => {
    fn(v);
    dirty.current = true;
    setMsg(null);
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrs({});
    setMsg(null);
    try {
      const saved = await api.saveSchedule({ by: 'owner', firstId, secondId: secondId || null, changeAt });
      dirty.current = false;
      setFirstId(saved.firstId);
      setSecondId(saved.secondId ?? '');
      setChangeAt(saved.changeAt);
      plan.reload();
      setMsg('Day plan saved.');
    } catch (err) {
      const f = errorFields(err);
      if (f) setErrs(f);
      setMsg((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const known = new Set(['firstId', 'secondId', 'changeAt']);
  const other = Object.entries(errs).filter(([k]) => !known.has(k));

  return (
    <section className="card dayplan" aria-labelledby="dayplan-h">
      <header className="card-head">
        <h2 id="dayplan-h">Day plan</h2>
        {plan.data?.now && (
          <span className="muted">
            {plan.data.now.step === 'DRAIN'
              ? `Draining now${plan.data.now.drainLeftMin != null ? `, ${Math.round(plan.data.now.drainLeftMin)} min left` : ''}`
              : `Now: ${plan.data.now.product}`}
          </span>
        )}
      </header>
      {plan.error && !plan.data ? (
        <p className="note err">Could not load the day plan: {plan.error}</p>
      ) : (
        <form className="dayplan-row" onSubmit={save} noValidate>
          <label>
            First product
            <select className="input" value={firstId} onChange={(e) => edit(setFirstId)(e.target.value)} aria-invalid={!!errs.firstId}>
              {!firstId && <option value="">Choose…</option>}
              {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            {errs.firstId && <span className="dayplan-err">{errs.firstId}</span>}
          </label>
          <label>
            Second product
            <select className="input" value={secondId} onChange={(e) => edit(setSecondId)(e.target.value)} aria-invalid={!!errs.secondId}>
              <option value="">None</option>
              {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            {errs.secondId && <span className="dayplan-err">{errs.secondId}</span>}
          </label>
          <label>
            Change at
            <input className="input num" type="time" value={changeAt} onChange={(e) => edit(setChangeAt)(e.target.value)} disabled={!secondId} aria-invalid={!!errs.changeAt} />
            {errs.changeAt && <span className="dayplan-err">{errs.changeAt}</span>}
          </label>
          <button className="btn primary" type="submit" disabled={busy || !firstId}>{busy ? 'Saving…' : 'Save'}</button>
        </form>
      )}
      {other.map(([k, v]) => <p key={k} className="dayplan-err">{v}</p>)}
      {msg && <p className={`note${Object.keys(errs).length ? ' err' : ''}`} role="status">{msg}</p>}
    </section>
  );
}

export function ProductsView() {
  const { products, reload, error, loaded } = useProducts();
  const [editing, setEditing] = useState<{ id: string | null; initial: ProductInput } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const act = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      await reload();
      setMsg(done);
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`view view-products${editing ? ' with-editor' : ''}`}>
      <div className="products-main">
        <PageIntro
          tools={<button className="btn primary" onClick={() => setEditing({ id: null, initial: blank() })}><Icon.plus width={16} height={16} />Add product</button>}
        />

        <DayPlanCard />

        {error && <p className="note err">Could not load products: {error}</p>}
        {msg && <p className="note" role="status">{msg}</p>}
        {loaded && (
          <div className="table-scroll">
            <table className="table products">
              <thead>
                <tr>
                  <th>Product</th><th className="r">Bottle</th><th className="r">Nozzles</th><th className="r">Batch time</th>
                  <th className="r">Pump / slow</th><th className="r">Per IBC</th><th className="r">Last row</th><th className="r"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {products.map((p) => (
                  <ProductRow
                    key={p.id}
                    p={p}
                    busy={busy}
                    onEdit={() => setEditing({ id: p.id, initial: p })}
                    onRun={() => act(() => api.selectProduct(p.id), `${p.name} is now the running product.`)}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {editing && (
        <aside className="editor-pane" aria-label="Product editor">
          <Editor
            key={editing.id ?? 'new'}
            id={editing.id}
            initial={editing.initial}
            onCancel={() => setEditing(null)}
            onDelete={editing.id && !products.find((p) => p.id === editing.id)?.active ? () => {
              const p = products.find((x) => x.id === editing.id);
              if (p && window.confirm(`Delete ${p.name}? This removes it from the recipe book.`)) {
                setEditing(null);
                act(() => api.deleteProduct(p.id), `${p.name} deleted.`);
              }
            } : undefined}
            onDone={() => {
              setEditing(null);
              reload();
              setMsg('Saved.');
            }}
          />
        </aside>
      )}
    </div>
  );
}
