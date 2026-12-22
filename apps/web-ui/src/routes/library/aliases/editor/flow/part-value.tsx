/**
 * A value of the alias as its row shows it: a number with its unit, a word, the colour itself, the
 * picture, or that there is none.
 */
import { useTranslation } from 'react-i18next';

import type { AliasPartDef } from '@nebulahome/contracts';
import { cn, Loading } from '@nebulahome/ui';

import { formatPartValue } from '@/library/alias-model';
import { hsColor } from '@/library/entity-control';
import type { ReadingEntity } from '@/library/reading-format';
import { useEntityImage } from '@/library/use-entity-image';

/** The names that say nothing is happening, drawn quietly. */
const QUIET = new Set<unknown>(['off', 'idle', 'stopped', 'docked', 'none', 'standby', false]);

/**
 * Whether a value is a colour.
 *
 * @param value - The value.
 * @returns True for a hue and a saturation.
 */
function isColour(value: unknown): value is { readonly hue: number; readonly saturation: number } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'hue' in value &&
    'saturation' in value &&
    typeof value.hue === 'number' &&
    typeof value.saturation === 'number'
  );
}

/**
 * Renders the value.
 *
 * @param props - The value.
 * @param props.def - What it is.
 * @param props.value - What it is now.
 * @param props.reading - What the alias's own number is written from.
 * @param props.className - Anything extra.
 * @returns The value.
 */
export function PartValue(props: {
  readonly def: AliasPartDef;
  readonly value: unknown;
  readonly reading: ReadingEntity;
  readonly className?: string;
}) {
  const { def, value, reading, className } = props;
  const { t } = useTranslation();

  if (def.kind === 'color' && isColour(value)) {
    return (
      <span
        role="img"
        aria-label={formatPartValue(def, value)}
        title={formatPartValue(def, value)}
        className="size-6 shrink-0 rounded-full ring-1 ring-white/16"
        // eslint-disable-next-line react/forbid-dom-props -- the colour itself, which is no token
        style={{ backgroundColor: hsColor(value.hue, value.saturation) }}
      />
    );
  }

  const isNone = value === undefined || value === null;
  const words = isNone
    ? def.kind === 'press'
      ? ''
      : t('aliasEditor.part.none', 'No value')
    : formatPartValue(def, value, reading);

  return (
    <span
      // A new value slides in: a new element for each.
      key={words}
      title={words}
      className={cn(
        'alias-value max-w-[56%] shrink-0 truncate text-right text-[16.5px] tracking-tight tabular-nums',
        isNone || QUIET.has(value) ? 'text-foreground-subtle' : 'font-medium text-foreground',
        className,
      )}
    >
      {words}
    </span>
  );
}

/**
 * Renders a picture of the alias, or the ground it stands on while there is none.
 *
 * @param props - The picture.
 * @param props.entityId - The entity whose picture it is.
 * @param props.revision - Which picture, as its state has it.
 * @param props.contentType - What it is.
 * @returns The picture.
 */
export function PartPicture(props: {
  readonly entityId: string;
  readonly revision: string | null;
  readonly contentType: string;
}) {
  const { entityId, revision, contentType } = props;
  const { address, hasFailed } = useEntityImage(entityId, revision, contentType);

  return (
    <span className="mt-2 flex h-32 w-full items-center justify-center overflow-hidden rounded-inner bg-well">
      {address !== null ? (
        <img alt="" src={address} className="size-full object-cover" />
      ) : revision === null || hasFailed ? null : (
        <Loading />
      )}
    </span>
  );
}
