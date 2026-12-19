// Starts the Unity twin on this computer, or opens the WebGL build when installed.
import { useState } from 'react';
import { usePoll } from '../../lib/store';
import { api, HttpError } from '../../api/http';
import { Icon } from '../../components/ui';

const TWIN_HREF = '/twin/';

export function TwinLaunchView() {
  const desk = usePoll(() => api.twinDesktop(), [], 4000);
  const health = usePoll(() => api.health(), [], 10000);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const web = health.data?.twin?.kind ?? null;
  const d = desk.data;

  const launch = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api.launchTwinDesktop();
      setMsg(r.launched ? 'Starting the twin… its window opens in a few seconds.' : r.running ? 'The twin is already open on this computer.' : 'The twin is starting, wait a few seconds.');
    } catch (e) {
      setMsg(e instanceof HttpError && e.status === 403 ? 'Start the twin from the computer it is installed on.' : `Could not start the twin: ${(e as Error).message}`);
    } finally {
      setBusy(false);
      desk.reload?.();
    }
  };

  const title = !d ? 'Checking the twin…' : d.running ? 'Twin is open' : d.available ? 'Twin ready to start' : 'Twin program not built yet';
  return (
    <div className="view">
      <section className="launch" aria-label="Digital twin">
        <div className="launch-body">
          {d && <span className={`state tone-${d.running ? 'run' : d.available ? 'stop' : 'off'}`}><i aria-hidden />{d.running ? 'Open' : d.available ? 'Ready' : 'Not built'}</span>}
          <h2>{title}</h2>
          <div className="launch-actions">
            <button className="btn primary" onClick={launch} disabled={busy || !d?.available || d?.running || d?.local === false}>
              <Icon.play width={18} height={18} /> {busy ? 'Starting…' : d?.running ? 'Twin is running' : 'Start the digital twin'}
            </button>
            {web === 'unity' && (
              <a className="btn quiet" href={TWIN_HREF} target="_blank" rel="noopener">
                Open the web version <Icon.external width={16} height={16} />
              </a>
            )}
          </div>
          {msg && <p className="note" role="status">{msg}</p>}
          {d?.local === false && <p className="note">This button only works on the computer where the twin is installed.</p>}
        </div>
      </section>
    </div>
  );
}
