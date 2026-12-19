import { useEffect, useLayoutEffect, useRef, useState, type ComponentType, type SVGProps } from 'react';
import { useFlow } from './lib/store';
import { Icon, Wordmark } from './components/ui';
import { IntegrationsIndicator } from './components/Integrations';
import { HomeView } from './features/home/HomeView';
import { ProcessView } from './features/process/ProcessView';
import { AlarmsView } from './features/alarms/AlarmsView';
import { ProductsView } from './features/products/ProductsView';
import { TwinLaunchView } from './features/twin/TwinLaunchView';
import { SettingsView } from './features/machine/SettingsView';
import { ScenariosView } from './features/simulation/ScenariosView';
import { isa, isShown } from './lib/line';
import { STATE_LABEL } from './lib/format';
import { AliveLayer } from './components/Alive';

type IconC = ComponentType<SVGProps<SVGSVGElement>>;
const PAGES: { id: string; label: string; short?: string; icon: IconC; group: 'run' | 'setup' }[] = [
  { id: 'home', label: 'Overview', icon: Icon.home, group: 'run' },
  { id: 'process', label: 'Production', icon: Icon.gauge, group: 'run' },
  { id: 'alerts', label: 'Alerts', icon: Icon.bell, group: 'run' },
  { id: 'scenarios', label: 'Scenarios', icon: Icon.play, group: 'run' },
  { id: 'products', label: 'Products', icon: Icon.sliders, group: 'setup' },
  { id: 'machine', label: 'Machine settings', short: 'Machine', icon: Icon.wrench, group: 'setup' },
  { id: 'twin', label: 'Digital twin', short: 'Twin', icon: Icon.cube, group: 'setup' },
];
type PageId = (typeof PAGES)[number]['id'];

// hashes of the previous dashboards keep working
const ALIASES: Record<string, PageId> = {
  line: 'home', overview: 'home', alarms: 'alerts', scenario: 'scenarios', simulation: 'scenarios', filler: 'process', settings: 'machine', plan: 'home', schedule: 'home', planning: 'home',
  // The Consumption page was removed: its figures live on Production
  sensors: 'process', performance: 'process', consumption: 'process',
  config: 'products', configuration: 'products',
};

const fromHash = (): PageId => {
  const h = location.hash.replace(/^#\/?/, '');
  return PAGES.find((v) => v.id === h)?.id ?? ALIASES[h] ?? 'home';
};

type Theme = 'light' | 'dark';
const readTheme = (): Theme => {
  const q = new URLSearchParams(location.search).get('theme');
  if (q === 'light' || q === 'dark') return q;
  try {
    const t = localStorage.getItem('flowguard-theme-v2');
    if (t === 'light' || t === 'dark') return t;
  } catch {
    /* storage blocked */
  }
  return 'dark';
};

export default function App() {
  const [page, setPage] = useState<PageId>(fromHash());
  const [theme, setTheme] = useState<Theme>(readTheme);
  const flow = useFlow();
  const [now, setNow] = useState(new Date());

  useEffect(() => {
    const onHash = () => {
      setPage(fromHash());
      document.getElementById('main')?.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', onHash);
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => {
      window.removeEventListener('hashchange', onHash);
      clearInterval(t);
    };
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#0e1124' : '#eef0f7');
    try {
      localStorage.setItem('flowguard-theme-v2', theme);
    } catch {
      /* storage blocked */
    }
  }, [theme]);
  const current = PAGES.find((x) => x.id === page)!;
  const tabsRef = useRef<HTMLElement>(null);
  const [ink, setInk] = useState<{ x: number; w: number } | null>(null);
  useLayoutEffect(() => {
    const measure = () => {
      const el = tabsRef.current?.querySelector<HTMLElement>('[aria-current="page"]');
      if (el) setInk({ x: el.offsetLeft, w: el.offsetWidth });
    };
    measure();
    const ro = new ResizeObserver(measure);
    tabsRef.current?.querySelectorAll('.tab').forEach((t) => ro.observe(t));
    document.fonts?.ready.then(measure);
    return () => ro.disconnect();
  }, [page]);
  useEffect(() => {
    document.title = `${current.label} · FlowGuard`;
  }, [current]);

  const line = flow.line;
  const unack = Object.values(flow.alerts).filter((a) => isShown(a) && !a.acknowledged && isa(a) !== 'CLEARED');
  const stale = flow.conn !== 'open' || !flow.lineWallMs || Date.now() - flow.lineWallMs > 5000;
  const tone = !line || stale ? 'off' : line.state === 'RUNNING' ? 'run' : line.state === 'FAULT' ? 'fault' : 'stop';

  return (
    <div className="app">
      <div className="app-bg" aria-hidden />
      <AliveLayer />
      <a className="skip" href="#main">Skip to content</a>

      <header className="bar">
        <a className="bar-brand" href="#/home" aria-label="FlowGuard, overview">
          <Wordmark size={26} />
        </a>

        <nav className="tabs" aria-label="Pages" ref={tabsRef}>
          {ink && <span className="tab-ink" aria-hidden style={{ transform: `translateX(${ink.x}px)`, width: ink.w }} />}
          {PAGES.map((p, i) => (
            <a
              key={p.id}
              href={`#/${p.id}`}
              className={`tab${i > 0 && PAGES[i - 1].group !== p.group ? ' tab-split' : ''}`}
              aria-current={p.id === page ? 'page' : undefined}
              title={p.label}
            >
              <p.icon width={17} height={17} />
              <span>{p.short ?? p.label}</span>
              {p.id === 'alerts' && unack.length > 0 && <b className="nav-count" aria-label={`${unack.length} not acknowledged`}>{unack.length}</b>}
            </a>
          ))}
        </nav>

        <div className="top-tools">
          <IntegrationsIndicator />
          <button
            type="button"
            className="icon-btn"
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            title={theme === 'dark' ? 'Light theme' : 'Dark theme'}
          >
            {theme === 'dark' ? <Icon.sun /> : <Icon.moon />}
          </button>
          <time className="clock" dateTime={now.toISOString()}>{now.toLocaleTimeString('en-GB', { hour12: false })}</time>
        </div>
      </header>

      <div className="content">
        <div className="top">
          <div className="top-title">
            <h1>{current.label}</h1>
          </div>
          <div className="line-chip" role="status" aria-live="polite">
            <span className={`state tone-${tone}`}>
              <i aria-hidden />
              {!line || stale ? (flow.conn === 'open' ? 'No data' : 'Offline') : STATE_LABEL[line.state]}
            </span>
            <a className="line-chip-product" href="#/products" title="Product running now">{line?.recipe ?? '–'}</a>
          </div>
        </div>

        {stale && (
          <div className="conn-bar" role="status" aria-live="polite">
            {flow.conn === 'open' ? 'Connected, but no line data in the last 5 s.' : flow.conn === 'connecting' ? 'Connecting to the FlowGuard server…' : 'Server offline. Retrying…'} Values may be old.
          </div>
        )}

        <main className="main" id="main" tabIndex={-1}>
          <div className="route" key={page}>
          {page === 'home' && <HomeView />}
          {page === 'process' && <ProcessView />}
          {page === 'alerts' && <AlarmsView />}
          {page === 'scenarios' && <ScenariosView />}
          {page === 'products' && <ProductsView />}
          {page === 'machine' && <SettingsView />}
          {page === 'twin' && <TwinLaunchView />}
          </div>
        </main>
      </div>
    </div>
  );
}
