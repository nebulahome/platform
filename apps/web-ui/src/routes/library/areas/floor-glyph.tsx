/**
 * The small section of a house on each onboarding choice: its storeys stacked over a hatched ground,
 * a basement dashed under it, a roof on top - what "Two floors" or "With a basement" looks like.
 */
import { useId } from 'react';

/** What the glyph needs. */
export type FloorGlyphProps = {
  /** The storeys, as levels: 0 the ground, 1 above it, -1 under it. */
  readonly levels: readonly number[];
};

/** How tall one storey is drawn. */
const STOREY = 13;

/** Where the ground is. */
const GROUND = 56;

/**
 * Renders the glyph.
 *
 * @param props - See {@link FloorGlyphProps}.
 * @returns The drawing.
 */
export function FloorGlyph(props: FloorGlyphProps) {
  const hatch = useId();
  const above = props.levels.filter((level) => level >= 0).length;
  const top = GROUND - above * STOREY;

  return (
    <svg viewBox="0 0 160 76" aria-hidden="true" className="h-19 w-full">
      <defs>
        <pattern id={hatch} width="6" height="6" patternUnits="userSpaceOnUse">
          <path d="M0 6 L6 0" className="stroke-border-strong" strokeWidth="1" />
        </pattern>
      </defs>
      <rect x="0" y={GROUND} width="160" height={76 - GROUND} fill={`url(#${hatch})`} />
      <line x1="0" x2="160" y1={GROUND} y2={GROUND} className="stroke-border-strong" />
      <path
        d={`M44 ${String(top)} L80 ${String(top - 14)} L116 ${String(top)} Z`}
        className="fill-primary/28 stroke-primary/60"
        strokeWidth="1"
      />
      {props.levels.map((level) => {
        const y = level >= 0 ? GROUND - (level + 1) * STOREY : GROUND - level * STOREY - STOREY;

        return level >= 0 ? (
          <rect
            key={level}
            x="48"
            y={y}
            width="64"
            height={STOREY}
            className="fill-primary/28 stroke-primary/60"
            strokeWidth="1"
          />
        ) : (
          <rect
            key={level}
            x="48"
            y={y}
            width="64"
            height={STOREY}
            className="fill-foreground-muted/14 stroke-foreground-subtle"
            strokeWidth="1"
            strokeDasharray="3 2"
          />
        );
      })}
    </svg>
  );
}
