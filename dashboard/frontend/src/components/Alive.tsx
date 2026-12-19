// Ambient layer: flow-field background, cursor reticle that locks onto panels, pointer spotlight on panels.
import { useEffect, useRef } from 'react';

const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const finePointer = () => window.matchMedia?.('(pointer: fine)').matches;

type P = { x: number; y: number; vx: number; vy: number; life: number; age: number; hue: number };

function FlowField() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current!;
    const ctx = cv.getContext('2d')!;
    let w = 0, h = 0, dpr = 1, raf = 0;
    const ptr = { x: -9999, y: -9999 };
    let ps: P[] = [];
    let palette = ['57,135,229', '144,133,233', '213,81,129'];
    let amp = 0.34;
    const readPalette = () => {
      const light = document.documentElement.dataset.theme === 'light';
      amp = light ? 0.2 : 0.34;
      palette = light ? ['42,120,214', '98,80,214', '232,123,164'] : ['93,160,240', '160,150,240', '225,110,155'];
    };
    const spawn = (p?: P): P => {
      const q = p ?? ({} as P);
      q.x = Math.random() * w; q.y = Math.random() * h; q.vx = 1; q.vy = 0; q.age = 0;
      q.life = 200 + Math.random() * 400; q.hue = Math.random() < 0.62 ? 0 : Math.random() < 0.7 ? 1 : 2;
      return q;
    };
    const resize = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      w = window.innerWidth; h = window.innerHeight;
      cv.width = w * dpr; cv.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const n = Math.min(170, Math.round((w * h) / 9000));
      ps = Array.from({ length: n }, () => spawn());
    };
    // the line runs left to right: the field is mostly +x with slow meanders, like product in a pipe
    const angle = (x: number, y: number, t: number) =>
      Math.sin(y * 0.0042 + t * 0.00023) * 0.55 + Math.cos(x * 0.0031 - t * 0.00017) * 0.35 + Math.sin((x + y) * 0.0012) * 0.25;
    const step = (t: number) => {
      ctx.clearRect(0, 0, w, h);
      ctx.lineCap = 'round';
      for (const p of ps) {
        const a = angle(p.x, p.y, t);
        let tx = Math.cos(a) * 0.8 + 0.45, ty = Math.sin(a) * 0.8;
        const dx = p.x - ptr.x, dy = p.y - ptr.y, d2 = dx * dx + dy * dy;
        if (d2 < 160 * 160) {
          const d = Math.sqrt(d2) || 1, f = (1 - d / 160) ** 2 * 4;
          tx += (dx / d) * f; ty += (dy / d) * f;
        }
        p.vx += (tx - p.vx) * 0.08; p.vy += (ty - p.vy) * 0.08;
        p.x += p.vx; p.y += p.vy; p.life -= 1; p.age += 1;
        if (p.life <= 0 || p.x > w + 20 || p.y < -20 || p.y > h + 20 || p.x < -40) { spawn(p); if (Math.random() < 0.6) p.x = -30; continue; }
        const alpha = Math.min(1, p.life / 90, p.age / 60) * amp;
        const k = 16;
        ctx.strokeStyle = `rgba(${palette[p.hue]},${alpha})`;
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(p.x - p.vx * k, p.y - p.vy * k); ctx.lineTo(p.x, p.y); ctx.stroke();
        ctx.fillStyle = `rgba(${palette[p.hue]},${alpha * 1.8})`;
        ctx.fillRect(p.x - 0.9, p.y - 0.9, 1.8, 1.8);
      }
    };
    const loop = (t: number) => {
      if (!document.hidden) step(t);
      raf = requestAnimationFrame(loop);
    };
    const rs = document.documentElement.style;
    const onMove = (e: PointerEvent) => {
      ptr.x = e.clientX; ptr.y = e.clientY;
      rs.setProperty('--cx', `${e.clientX}px`); rs.setProperty('--cy', `${e.clientY}px`);
    };
    const onLeave = () => { ptr.x = -9999; ptr.y = -9999; };
    readPalette(); resize();
    const mo = new MutationObserver(readPalette);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    window.addEventListener('resize', resize);
    window.addEventListener('pointermove', onMove, { passive: true });
    document.addEventListener('pointerleave', onLeave);
    if (reduced()) { for (let i = 0; i < 90; i++) step(i * 16); }
    else raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf); mo.disconnect();
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerleave', onLeave);
    };
  }, []);
  return <canvas ref={ref} className="alive-flow" aria-hidden />;
}

const LOCK = '[data-lock], .card, .tile, .section, details.more, .hero-ibc, .line-flow';
const PRESS = 'a, button, select, summary, [role="button"], [role="tab"], label';
const TEXT = 'input, textarea, [contenteditable="true"]';

function Reticle() {
  const dot = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const read = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!finePointer()) return;
    const root = document.documentElement;
    root.classList.add('has-reticle');
    const cur = { x: innerWidth / 2, y: innerHeight / 2 }, pos = { ...cur };
    let locked: Element | null = null, raf = 0, shown = false, lastSpot: HTMLElement | null = null;
    const still = reduced();
    const place = () => {
      const k = still ? 1 : 0.32;
      pos.x += (cur.x - pos.x) * k; pos.y += (cur.y - pos.y) * k;
      dot.current!.style.transform = `translate3d(${pos.x}px, ${pos.y}px, 0)`;
      if (locked && frame.current) {
        const r = locked.getBoundingClientRect();
        const f = frame.current.style;
        f.transform = `translate3d(${r.left - 6}px, ${r.top - 6}px, 0)`;
        f.width = `${r.width + 12}px`; f.height = `${r.height + 12}px`;
      }
      read.current!.textContent = `${String(Math.round(cur.x)).padStart(4, '0')} · ${String(Math.round(cur.y)).padStart(4, '0')}`;
      raf = requestAnimationFrame(place);
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      cur.x = e.clientX; cur.y = e.clientY;
      if (!shown) { shown = true; root.classList.add('reticle-on'); pos.x = cur.x; pos.y = cur.y; }
      const t = e.target as Element | null;
      const box = t?.closest?.(LOCK) ?? null;
      if (box !== locked) {
        locked = box;
        frame.current!.classList.toggle('on', !!box);
        const label = box?.getAttribute('aria-label') ?? box?.querySelector('h2, h3, .tile-label')?.textContent ?? '';
        frame.current!.dataset.label = label.slice(0, 48);
      }
      root.classList.toggle('reticle-press', !!t?.closest?.(PRESS));
      root.classList.toggle('reticle-text', !!t?.closest?.(TEXT));
      const spot = (t?.closest?.('.card, .tile, .section, details.more') as HTMLElement | null) ?? null;
      if (lastSpot && lastSpot !== spot) lastSpot.classList.remove('spot');
      if (spot) {
        const r = spot.getBoundingClientRect();
        spot.style.setProperty('--sx', `${e.clientX - r.left}px`);
        spot.style.setProperty('--sy', `${e.clientY - r.top}px`);
        spot.classList.add('spot');
      }
      lastSpot = spot;
    };
    const onDown = () => root.classList.add('reticle-down');
    const onUp = () => root.classList.remove('reticle-down');
    const onOut = (e: PointerEvent) => { if (!e.relatedTarget) { shown = false; root.classList.remove('reticle-on'); } };
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('pointerup', onUp);
    document.addEventListener('pointerout', onOut);
    raf = requestAnimationFrame(place);
    return () => {
      cancelAnimationFrame(raf);
      root.classList.remove('has-reticle', 'reticle-on', 'reticle-press', 'reticle-text', 'reticle-down');
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
      document.removeEventListener('pointerout', onOut);
    };
  }, []);
  return (
    <>
      <div ref={frame} className="lock-frame" aria-hidden><i /><i /><i /><i /></div>
      <div ref={dot} className="reticle" aria-hidden>
        <i className="rx" /><i className="ry" /><b />
        <span ref={read} className="reticle-read" />
      </div>
    </>
  );
}

export function AliveLayer() {
  return (
    <>
      <div className="alive-grid" aria-hidden />
      <FlowField />
      <Reticle />
    </>
  );
}
