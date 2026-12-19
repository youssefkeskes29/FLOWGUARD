// Small outline of the three bottle forms the line fills (same forms as the digital twin).
import type { BottleShape } from '../api/contract';

export const SHAPE_LABEL: Record<BottleShape, string> = { round: 'Round', oval: 'Oval', jerrycan: 'Jerrycan' };

const PATHS: Record<BottleShape, string> = {
  // round bottle with a long shoulder (STANDARD 650 ml)
  round: 'M10 2h4v3c0 1.5 3 3 3 6v10a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 7 21V11c0-3 3-4.5 3-6z',
  // flat oval dish-soap bottle, narrow neck
  oval: 'M10.5 2h3v4l2.5 3v12.5a1.5 1.5 0 0 1-1.5 1.5h-5A1.5 1.5 0 0 1 8 21.5V9l2.5-3z',
  // jerrycan with handle
  jerrycan: 'M9 2.5h3v2.5h3.5l1.5-2h2v3.5l-1 1v13A1.5 1.5 0 0 1 16.5 22h-10A1.5 1.5 0 0 1 5 20.5V8.5L9 5z M16 5.5h2',
};

export function BottleGlyph({ shape, size = 20 }: { shape: BottleShape; size?: number }) {
  return (
    <svg className={`bottle-glyph shape-${shape}`} viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden>
      <path d={PATHS[shape]} />
    </svg>
  );
}
