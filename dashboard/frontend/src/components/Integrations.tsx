// Header indicator: one dot summarising IoT broker, pods, and twin; click for the per-integration list.
import { useEffect, useRef, useState } from 'react';
import { useFlow } from '../lib/store';
import { derivedIntegrations, mergeIntegrations, overall } from '../integrations/status';
import type { IntegrationHealth } from '../api/contract';

const WORD: Record<IntegrationHealth, string> = { ok: 'Working', degraded: 'Partly working', down: 'Not working', off: 'Not set up', unknown: 'Unknown' };

export function IntegrationsIndicator() {
  const flow = useFlow();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const rows = mergeIntegrations(
    derivedIntegrations({ source: flow.source, pods: flow.pods, twinAvailable: flow.twinAvailable }),
    flow.integrations,
  );
  const all = overall(rows);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);

  return (
    <div className="integ" ref={box}>
      <button type="button" className={`integ-btn h-${all}`} aria-expanded={open} aria-controls="integ-pop" onClick={() => setOpen(!open)}>
        <i aria-hidden />
        Integrations
        <span className="sr-only">: {WORD[all]}</span>
      </button>
      {open && (
        <div className="integ-pop" id="integ-pop" role="dialog" aria-label="Integrations">
          <ul>
            {rows.map((r) => (
              <li key={r.key} className={`h-${r.status}`}>
                <i aria-hidden />
                <div>
                  <b>{r.name}</b> <span className="muted">{WORD[r.status]}</span>
                  <div className="small muted">{r.detail}</div>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
