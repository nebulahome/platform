/**
 * The wires between two columns of the flow: from one point on the left to one or more on the
 * right, with the tree's own elbows; or the dashed one that ends in an Add.
 */
import {
  WIRE_WIDTH,
  wirePath,
  type WireEnd,
} from '@/routes/library/aliases/editor/flow/flow-layout';

/** What the wires need. */
export type FlowWiresProps = {
  readonly height: number;

  /** Where they leave, and where each arrives. */
  readonly from: number;
  readonly ends: readonly WireEnd[];

  /** Which are on the path of what is chosen, and its colour. */
  readonly isLit: (key: string) => boolean;
  readonly tint: string;
};

/**
 * Renders the wires, the lit ones over the others.
 *
 * @param props - See {@link FlowWiresProps}.
 * @returns The drawing.
 */
export function FlowWires(props: FlowWiresProps) {
  const { height, from, ends, isLit, tint } = props;
  const drawn = ends
    .map((end) => ({ ...end, isLit: isLit(end.key) }))
    .sort((one, other) => Number(one.isLit) - Number(other.isLit));

  const lit: Record<string, string> = { '--lit': tint };

  return (
    <svg
      aria-hidden="true"
      width={WIRE_WIDTH}
      height={height}
      viewBox={`0 0 ${String(WIRE_WIDTH)} ${String(height)}`}
      // eslint-disable-next-line react/forbid-dom-props -- the colour of what is chosen, known at run time
      style={lit}
      className="alias-wires"
    >
      {drawn.map((end) => (
        <g key={end.key} data-lit={end.isLit ? '' : undefined}>
          <path pathLength={1} d={wirePath(from, end.y)} />
          <circle cx={WIRE_WIDTH} cy={end.y} r={3.5} />
        </g>
      ))}
      <circle cx={0} cy={from} r={3.5} data-lit={drawn.at(-1)?.isLit === true ? '' : undefined} />
    </svg>
  );
}

/**
 * Renders the dashed wire to an empty place.
 *
 * @param props - Its box.
 * @param props.height - How tall the row is.
 * @param props.isLit - Whether it is on the path of what is chosen.
 * @param props.tint - The colour of what is chosen.
 * @returns The drawing.
 */
export function FlowDash(props: {
  readonly height: number;
  readonly isLit: boolean;
  readonly tint: string;
}) {
  const { height, isLit, tint } = props;
  const middle = height / 2;

  const lit: Record<string, string> = { '--lit': tint };

  return (
    <svg
      aria-hidden="true"
      width={WIRE_WIDTH}
      height={height}
      viewBox={`0 0 ${String(WIRE_WIDTH)} ${String(height)}`}
      // eslint-disable-next-line react/forbid-dom-props -- the colour of what is chosen, known at run time
      style={lit}
      data-lit={isLit ? '' : undefined}
      className="alias-dash"
    >
      <path d={`M5 ${String(middle)}H${String(WIRE_WIDTH)}`} />
      <circle cx={0} cy={middle} r={3.5} />
    </svg>
  );
}
