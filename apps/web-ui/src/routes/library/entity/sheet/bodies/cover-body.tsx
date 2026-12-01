/**
 * A cover, as the canvas draws it (`N-Entity-Modal-Cover`, `N-Entity-Cover-More`): a picture of
 * what it covers - a window with its blind, a garage door, curtains drawn from the sides - beside
 * its controls. The picture follows the device class; the controls follow what the cover can do:
 *
 * - open and close only: three wide buttons, and a line saying it knows no more than that;
 * - a position: a vertical bar beside the picture, the percentage, round buttons, and quick
 *   positions under it (a curtain's bar runs sideways, as it opens);
 * - a tilt: the slat angle, as a row of slats; alone, it is the whole control.
 *
 * While it moves, Stop comes first.
 */
import { useTranslation } from 'react-i18next';

import { AppIcon, cn, type UiIconId } from '@nebulahome/ui';

import { paramsOf } from '@/library/entity-control';
import { CoverPicture } from '@/routes/library/entity/sheet/illustrations/cover-picture';
import { RoundAction, useSinceLine } from '@/routes/library/entity/sheet/parts/sheet-controls';
import type { SheetBodyProps } from '@/routes/library/entity/sheet/sheet-types';
import { usePendingValue } from '@/routes/library/entity/use-pending-value';

/** What the slat row needs. */
type SlatsProps = {
  readonly degrees: number;
  readonly range: 90 | 180;
  readonly onChange: (degrees: number) => void;
  readonly onCommit: (degrees: number) => void;
  readonly disabled: boolean;
  readonly label: string;
};

/**
 * The slat angle, as a row of slats turned to it.
 *
 * @param props - See {@link SlatsProps}.
 * @returns The control.
 */
function SlatAngle(props: SlatsProps) {
  const { t } = useTranslation();
  const { degrees, range, onChange, onCommit, disabled, label } = props;
  const count = 11;

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-baseline justify-between">
        <span className="text-ui">{label}</span>
        <span className="font-mono text-mono-caption text-foreground-muted">
          {t('entity.sheet.cover.degrees', '{{value}}°', { value: Math.round(degrees) })}
        </span>
      </div>
      <div className="relative h-11 overflow-hidden rounded-inner border border-border-strong bg-surface-raised">
        <div
          aria-hidden="true"
          className="absolute inset-0 flex items-center justify-around px-3.5"
        >
          {[...Array.from({ length: count }).keys()].map((index) => {
            const angle = range === 90 ? -60 + index * 12 : index * 18;
            const isLit =
              range === 90
                ? index <= Math.round((degrees / 90) * (count - 1))
                : index === Math.round((degrees / 180) * (count - 1));

            return (
              <span
                key={index}
                className={cn(
                  'h-6.5 w-0.75 rounded-[2px] transition-colors duration-200',
                  isLit ? 'bg-primary' : 'bg-[#2d3352]',
                )}
                // eslint-disable-next-line react/forbid-dom-props -- each slat at its own angle
                style={{ transform: `rotate(${String(angle)}deg)` }}
              />
            );
          })}
        </div>
        <input
          type="range"
          min={0}
          max={range}
          value={degrees}
          disabled={disabled}
          aria-label={label}
          onChange={(event) => {
            onChange(Number(event.target.value));
          }}
          onPointerUp={(event) => {
            onCommit(Number(event.currentTarget.value));
          }}
          onKeyUp={(event) => {
            onCommit(Number(event.currentTarget.value));
          }}
          className="entity-range absolute inset-0 m-0 size-full cursor-grab opacity-0 active:cursor-grabbing"
        />
      </div>
      <div className="flex justify-between font-mono text-micro text-foreground-subtle">
        <span>{t('entity.sheet.cover.closed', 'Closed')}</span>
        <span>{t('entity.sheet.cover.open', 'Open')}</span>
        {range === 180 ? <span>{t('entity.sheet.cover.closed', 'Closed')}</span> : null}
      </div>
    </div>
  );
}

/**
 * The body of a cover.
 *
 * @param props - See {@link SheetBodyProps}.
 * @returns The body.
 */
export function CoverBody(props: SheetBodyProps) {
  const { t } = useTranslation();
  const { entity, state, commander, disabled, reportedAt } = props;
  const since = useSinceLine(entity);
  const params = paramsOf(entity, 'cover');
  const position = usePendingValue(
    state.cover?.position ?? 0,
    reportedAt,
    commander.busy.has('cover'),
  );
  const tilt = usePendingValue(state.cover?.tilt ?? 0, reportedAt, commander.busy.has('cover'));
  const cover = state.cover;

  if (cover === undefined || params === null) {
    return null;
  }

  const hasPosition = params.hasPosition;
  const hasTilt = params.hasTilt;
  const isTiltOnly = hasTilt && !hasPosition;
  const isMoving = cover.motion !== 'stopped';
  const isCurtain = entity.deviceClass === 'curtain';
  const shown = Math.round(position.shown);
  const degrees = Math.round((tilt.shown / 100) * 90);
  const word =
    cover.motion === 'opening'
      ? t('entity.sheet.cover.opening', 'Opening')
      : cover.motion === 'closing'
        ? t('entity.sheet.cover.closing', 'Closing')
        : cover.position === 0
          ? t('entity.sheet.cover.closed', 'Closed')
          : t('entity.sheet.cover.open', 'Open');

  /**
   * Sends one of the cover's commands.
   *
   * @param command - The command, with what it takes.
   */
  const send = (command: Record<string, string | number>): void => {
    commander.send('cover', command);
  };

  /**
   * Moves the cover to a position.
   *
   * @param next - The position.
   */
  const moveTo = (next: number): void => {
    position.sent(next);
    send({ command: 'set_position', position: next });
  };

  /**
   * Does what a round button says: open, stop or close - the slats, on a cover that only tilts.
   *
   * @param key - Which button.
   */
  const perform = (key: string): void => {
    if (key === 'stop' || !isTiltOnly) {
      send({ command: key });

      return;
    }

    const next = key === 'open' ? 100 : 0;

    tilt.sent(next);
    send({ command: 'set_tilt', tilt: next });
  };

  const actions: { key: string; icon: UiIconId; label: string }[] = [
    {
      key: 'open',
      icon: isCurtain ? 'chevrons-left-right' : 'chevron-up',
      label: isTiltOnly
        ? t('entity.sheet.cover.openSlats', 'Open slats')
        : t('entity.sheet.cover.openAction', 'Open'),
    },
    {
      key: 'stop',
      icon: 'square',
      label: t('entity.sheet.cover.stop', 'Stop'),
    },
    {
      key: 'close',
      icon: isCurtain ? 'chevrons-right-left' : 'chevron-down',
      label: isTiltOnly
        ? t('entity.sheet.cover.closeSlats', 'Close slats')
        : t('entity.sheet.cover.closeAction', 'Close'),
    },
  ];

  const picture = (
    <CoverPicture
      position={isTiltOnly ? 100 : shown}
      tilt={hasTilt ? degrees : null}
      deviceClass={entity.deviceClass}
      isTiltOnly={isTiltOnly}
    />
  );

  if (!hasPosition && !hasTilt) {
    return (
      <div className="flex grow flex-col justify-center gap-4.5">
        <div className="flex items-stretch gap-5">
          {picture}
          <div className="flex min-w-0 grow flex-col justify-between gap-3">
            <div className="flex flex-col gap-1">
              <span className="text-[28px] font-medium tracking-[-0.02em] select-text">{word}</span>
              <span className="text-ui-sm text-foreground-subtle">{since}</span>
            </div>
            <div className="flex flex-col gap-2">
              {actions.map((action) => (
                <button
                  key={action.key}
                  type="button"
                  aria-label={action.label}
                  disabled={disabled}
                  onClick={() => {
                    perform(action.key);
                  }}
                  className={cn(
                    'press inline-flex h-12 cursor-pointer items-center gap-2.5 rounded-card border px-3.5 text-ui font-medium transition-colors duration-300 disabled:cursor-not-allowed',
                    // While it moves, Stop is lit: the way to halt it, where it always is.
                    isMoving && action.key === 'stop'
                      ? 'border-primary/50 bg-primary/12 text-primary'
                      : 'border-border-strong bg-surface-raised text-foreground',
                  )}
                >
                  <AppIcon id={action.icon} size={17} />
                  {action.label}
                </button>
              ))}
            </div>
          </div>
        </div>
        <span className="text-ui-sm text-foreground-subtle">
          {t(
            'entity.sheet.cover.onlyOpenClosed',
            'This cover only knows open and closed, not how far.',
          )}
        </span>
      </div>
    );
  }

  return (
    <div className="flex grow flex-col justify-center gap-4.5">
      <div className="flex items-stretch gap-4">
        {picture}
        {hasPosition && !isCurtain ? (
          <div className="entity-slider relative w-11 shrink-0 overflow-hidden rounded-card border border-border-strong bg-surface-raised">
            <div
              className="entity-track absolute inset-x-0 top-0 bg-linear-to-b from-primary/25 to-primary/60"
              // eslint-disable-next-line react/forbid-dom-props -- the bar fills from the top as far as it is closed
              style={{ height: `${String(100 - shown)}%` }}
            />
            <span
              className="entity-track absolute inset-x-2.25 h-1.5 rounded-pill bg-knob shadow-[0_0_12px_color-mix(in_oklab,var(--color-primary)_80%,transparent)]"
              // eslint-disable-next-line react/forbid-dom-props -- the handle at the foot of the blind
              style={{ top: `calc(${String(100 - shown)}% - 3px)` }}
            />
            <input
              type="range"
              min={0}
              max={100}
              value={shown}
              disabled={disabled}
              aria-label={t('entity.sheet.cover.position', 'Position')}
              aria-orientation="vertical"
              onChange={(event) => {
                position.hold(Number(event.target.value));
              }}
              onPointerUp={(event) => {
                moveTo(Number(event.currentTarget.value));
              }}
              onKeyUp={(event) => {
                moveTo(Number(event.currentTarget.value));
              }}
              className="entity-range absolute inset-0 m-0 size-full cursor-grab opacity-0 [direction:rtl] [writing-mode:vertical-lr] active:cursor-grabbing"
            />
          </div>
        ) : null}
        <div className="flex min-w-0 grow flex-col justify-between gap-3">
          <div className="flex flex-col gap-1">
            <span className="text-[40px] leading-none font-medium tracking-[-0.04em] tabular select-text">
              {isTiltOnly
                ? t('entity.sheet.cover.degrees', '{{value}}°', { value: degrees })
                : hasPosition
                  ? t('entity.sheet.percent', '{{value}}%', { value: shown })
                  : word}
            </span>
            <span className="text-ui-sm text-foreground-subtle">
              {isTiltOnly || (isMoving && !hasPosition)
                ? since
                : [word, isCurtain ? t('entity.sheet.cover.curtain', 'curtain') : null]
                    .filter(Boolean)
                    .join(' · ')}
            </span>
          </div>
          <div className="flex flex-col gap-2">
            {actions.map((action) => (
              <RoundAction
                key={action.key}
                icon={action.icon}
                label={action.label}
                size="medium"
                isLit={isMoving && action.key === 'stop'}
                disabled={disabled}
                onClick={() => {
                  perform(action.key);
                }}
              />
            ))}
          </div>
        </div>
      </div>

      {hasPosition && isCurtain ? (
        <div className="entity-slider relative h-11 overflow-hidden rounded-inner border border-border-strong bg-surface-raised">
          <span
            className="entity-track absolute inset-y-0 left-0 bg-linear-to-r from-primary/20 to-primary/60"
            // eslint-disable-next-line react/forbid-dom-props -- the bar fills as far as it is open
            style={{ width: `${String(shown)}%` }}
          />
          <span
            className="entity-track absolute inset-y-2.5 w-1.5 rounded-pill bg-knob"
            // eslint-disable-next-line react/forbid-dom-props -- the handle at the curtain's edge
            style={{ left: `calc(${String(shown)}% - 3px)` }}
          />
          <input
            type="range"
            min={0}
            max={100}
            value={shown}
            disabled={disabled}
            aria-label={t('entity.sheet.cover.position', 'Position')}
            onChange={(event) => {
              position.hold(Number(event.target.value));
            }}
            onPointerUp={(event) => {
              moveTo(Number(event.currentTarget.value));
            }}
            onKeyUp={(event) => {
              moveTo(Number(event.currentTarget.value));
            }}
            className="entity-range absolute inset-0 m-0 size-full cursor-grab opacity-0 active:cursor-grabbing"
          />
        </div>
      ) : null}

      {hasTilt ? (
        <SlatAngle
          label={t('entity.sheet.cover.slatAngle', 'Slat angle')}
          degrees={isTiltOnly ? Math.round(tilt.shown * 1.8) : degrees}
          range={isTiltOnly ? 180 : 90}
          disabled={disabled}
          onChange={(next) => {
            tilt.hold(isTiltOnly ? next / 1.8 : next / 0.9);
          }}
          onCommit={(next) => {
            const value = Math.round(isTiltOnly ? next / 1.8 : next / 0.9);

            tilt.sent(value);
            send({ command: 'set_tilt', tilt: value });
          }}
        />
      ) : null}

      {hasPosition && !hasTilt ? (
        <div className="grid grid-cols-4 gap-2">
          {[0, 25, 50, 100].map((each) => (
            <button
              key={each}
              type="button"
              disabled={disabled}
              onClick={() => {
                moveTo(each);
              }}
              className={cn(
                'press h-9 cursor-pointer rounded-tile border px-3 text-ui-sm font-medium tabular transition-colors duration-200 disabled:cursor-not-allowed',
                shown === each
                  ? 'entity-pop border-primary/50 bg-primary/12 text-primary'
                  : 'border-border-strong bg-surface-raised text-foreground hover:border-foreground-subtle',
              )}
            >
              {each === 0
                ? t('entity.sheet.cover.closed', 'Closed')
                : each === 100
                  ? t('entity.sheet.cover.open', 'Open')
                  : t('entity.sheet.percent', '{{value}}%', { value: each })}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
