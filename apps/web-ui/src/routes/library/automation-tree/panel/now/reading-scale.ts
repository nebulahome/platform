/**
 * The scale a number's threshold is drawn on (Appendix A.1, numeric threshold): 0–100 for a level,
 * a position, a volume or a humidity; otherwise from below the lowest of zero, the reading and the
 * line to a quarter above the highest, rounded to a step a person reads easily. The side that
 * counts is tinted: below the line for below and at most, above it for above and at least, both
 * sides for not equal.
 */
import type { ComparisonOperator, EntityView } from '@nebulahome/contracts';
import type { ReadingBarProps } from '@nebulahome/ui';

import { translate } from '@/i18n/messages';
import { readingUnit } from '@/library/reading-format';
import { comparedText, readingOf } from '@/routes/library/automation/entity-match-fields';

/** The units a 0–100 scale is meant for. */
const PERCENT = '%';

/**
 * A round step for a span: 1, 2, 5 or 10 times a power of ten.
 *
 * @param span - The span.
 * @returns The step.
 */
function niceStep(span: number): number {
  const rough = Math.max(span, 1) / 5;
  const power = 10 ** Math.floor(Math.log10(rough));

  return ([1, 2, 5, 10].find((each) => each * power >= rough) ?? 10) * power;
}

/**
 * The bar for a threshold.
 *
 * @param entity - The entity read.
 * @param operator - How it compares.
 * @param value - The line.
 * @param reading - What it reads now, or null.
 * @returns The bar's props.
 */
export function readingBarOf(
  entity: EntityView | undefined,
  operator: ComparisonOperator,
  value: number,
  reading: number | null,
): ReadingBarProps {
  const unit = readingOf(entity)?.unit ?? '';
  const isPercent = unit === PERCENT;
  const low = isPercent ? 0 : Math.min(0, value, reading ?? value);
  const high = isPercent ? 100 : Math.max(value, reading ?? value) * 1.25;
  const step = niceStep(high - low);
  const min = isPercent ? 0 : Math.floor(low / step) * step;
  const max = isPercent ? 100 : Math.max(min + step, Math.ceil(high / step) * step);
  // One unit for the whole bar, the one its far end reads best in. The places stay in the stored
  // number: only what is written changes.
  const shown =
    entity === undefined ? undefined : readingUnit(Math.max(Math.abs(min), Math.abs(max)), entity);
  /**
   * Writes a number of the bar.
   *
   * @param each - The number.
   * @returns It, to a tenth at most where it has no decimals of its own.
   */
  const write = (each: number): string =>
    comparedText(Math.round(each * 1000) / 1000, entity, shown);
  const said = write(value);
  const zones: ReadingBarProps['zones'] =
    operator === 'lt' || operator === 'lte'
      ? [{ from: min, to: value, tone: 'lane' }]
      : operator === 'gt' || operator === 'gte'
        ? [{ from: value, to: max, tone: 'lane' }]
        : operator === 'neq'
          ? [
              { from: min, to: value, tone: 'lane' },
              { from: value, to: max, tone: 'lane' },
            ]
          : [];

  return {
    label: translate(
      'automationPanels.now.readingBar',
      'Reads {{reading}}; threshold is {{line}}',
      {
        reading: reading === null ? '—' : write(reading),
        line: said,
      },
    ),
    min,
    max,
    unit,
    reading,
    line: { at: value, text: said },
    zones,
    ends: [write(min), write(max)],
  };
}
