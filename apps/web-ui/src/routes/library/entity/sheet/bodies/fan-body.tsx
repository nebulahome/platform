/**
 * A fan, as the canvas draws it (`N-Entity-Fan-OnOff`, `-Percent`, `-Steps`, `-Presets`, `-Full`).
 * The picture is the fan itself: the blades turn with its speed, blur when it is fast, turn the
 * other way in reverse, and the head swings side to side while it oscillates. Under it, the same
 * controls as a lamp's:
 *
 * - its speed: one button per speed for fewer than ten, a wide bar with 25 / 50 / 75 / 100 for
 *   more;
 * - its presets, as chips - or, with no speed, as tiles that are the main control;
 * - Oscillate and Direction, when it has them.
 */
import { useTranslation } from 'react-i18next';

import { AppIcon, cn } from '@nebulahome/ui';

import { paramsOf } from '@/library/entity-control';
import { FanPicture } from '@/routes/library/entity/sheet/illustrations/fan-picture';
import { knownIcon, OptionList } from '@/routes/library/entity/sheet/parts/option-list';
import {
  BlockHead,
  LevelBar,
  QuickPicks,
  useSinceLine,
} from '@/routes/library/entity/sheet/parts/sheet-controls';
import { BigSwitch, ValueHead } from '@/routes/library/entity/sheet/parts/sheet-parts';
import type { SheetBodyProps } from '@/routes/library/entity/sheet/sheet-types';
import { usePendingValue } from '@/routes/library/entity/use-pending-value';

/**
 * The body of a fan.
 *
 * @param props - See {@link SheetBodyProps}.
 * @returns The body.
 */
export function FanBody(props: SheetBodyProps) {
  const { t } = useTranslation();
  const { entity, state, commander, disabled, reportedAt } = props;
  const since = useSinceLine(entity);
  const params = paramsOf(entity, 'fan');
  const percentage = usePendingValue(
    state.fan?.percentage ?? 0,
    reportedAt,
    commander.busy.has('fan'),
  );
  const isOn = state.on_off?.isOn === true;
  const count = params?.speedCount ?? 0;
  const presets = params?.presets ?? [];
  const preset = state.fan?.preset ?? null;
  const shown = Math.round(percentage.shown);
  const step = count > 0 ? Math.round((shown / 100) * count) : 0;
  const isReverse = state.fan?.direction === 'reverse';
  const isOscillating = state.fan?.isOscillating === true;

  /**
   * Sets the speed, in percent: none switches the fan off.
   *
   * @param next - The speed.
   */
  const setSpeed = (next: number): void => {
    if (next <= 0) {
      commander.send('on_off', { command: 'turn_off' });

      return;
    }

    percentage.sent(next);
    commander.send('fan', { command: 'set_percentage', percentage: next });
  };

  const big = !isOn
    ? t('common.off', 'Off')
    : count >= 10
      ? String(shown)
      : count > 0
        ? String(step)
        : (preset ?? t('common.on', 'On'));
  const unit = !isOn
    ? undefined
    : count >= 10
      ? '%'
      : count > 0
        ? t('entity.sheet.fan.ofCount', 'of {{count}}', { count })
        : undefined;
  const status = !isOn
    ? count > 0
      ? t('entity.sheet.fan.wasAt', 'Was at {{speed}}', {
          speed:
            count >= 10
              ? `${String(shown)}%`
              : t('entity.sheet.fan.stepOf', '{{step}} of {{count}}', { step, count }),
        })
      : since
    : preset !== null && count > 0
      ? t('entity.sheet.fan.presetName', '{{preset}} preset', { preset })
      : isOscillating
        ? t('entity.sheet.fan.oscillating', 'Oscillating')
        : count > 0
          ? t('entity.sheet.fan.speed', 'Speed')
          : since;

  return (
    <div className="flex grow flex-col justify-center gap-4.5">
      <FanPicture
        isOn={isOn}
        speed={count > 0 ? shown / 100 : 0.55}
        isOscillating={isOscillating}
        isReverse={isReverse}
      />

      <ValueHead
        value={big}
        unit={unit}
        line={status}

        trail={
          <BigSwitch
            label={t('entity.sheet.fan.fan', 'Fan')}
            isOn={isOn}
            isSending={commander.busy.has('fan') || commander.busy.has('on_off')}
            tone="cyan"
            disabled={disabled}
            onChange={(next) => {
              commander.send('on_off', { command: next ? 'turn_on' : 'turn_off' });
            }}
          />
        }
      />

      {count >= 10 ? (
        <>
          <LevelBar
            label={t('entity.sheet.fan.speed', 'Speed')}
            value={shown}
            isOn={isOn}
            tone="cyan"
            icon="fan"
            disabled={disabled}
            onChange={percentage.hold}
            onCommit={setSpeed}
          />
          <QuickPicks
            values={[25, 50, 75, 100]}
            value={isOn ? shown : null}
            tone="cyan"
            disabled={disabled}
            onPick={setSpeed}
          />
        </>
      ) : count > 0 ? (
        <div
          role="radiogroup"
          aria-label={t('entity.sheet.fan.speed', 'Speed')}
          className="flex gap-1.5"
        >
          {[...Array.from({ length: count }).keys()].map((index) => {
            const isLit = isOn && index < step;
            const isCurrent = isOn && index === step - 1;

            return (
              <button
                key={index}
                type="button"
                role="radio"
                aria-checked={isCurrent}
                aria-label={t('entity.sheet.fan.speedNumber', 'Speed {{n}}', { n: index + 1 })}
                disabled={disabled}
                onClick={() => {
                  setSpeed(isCurrent ? 0 : Math.round(((index + 1) * 100) / count));
                }}
                className={cn(
                  'press h-14 flex-1 cursor-pointer font-mono text-ui-sm transition-colors duration-200 disabled:cursor-not-allowed',
                  index === 0
                    ? 'rounded-l-panel rounded-r-chip'
                    : index === count - 1
                      ? 'rounded-l-chip rounded-r-panel'
                      : 'rounded-chip',
                  isCurrent
                    ? 'bg-cyan font-semibold text-canvas'
                    : isLit
                      ? 'text-foreground'
                      : 'border border-border bg-surface-raised text-foreground-subtle',
                )}
                // eslint-disable-next-line react/forbid-dom-props -- the speeds below the one chosen are lit more the nearer they are
                style={
                  isLit && !isCurrent
                    ? {
                        background: `color-mix(in oklab, var(--color-cyan) ${String(Math.round((0.22 + (0.4 * (index + 1)) / step) * 100))}%, transparent)`,
                      }
                    : undefined
                }
              >
                {index + 1}
              </button>
            );
          })}
        </div>
      ) : null}

      {presets.length === 0 ? null : count === 0 ? (
        <div className="flex flex-col gap-2.5">
          <BlockHead title={t('entity.sheet.fan.preset', 'Preset')} />
          <div
            role="radiogroup"
            aria-label={t('entity.sheet.fan.preset', 'Preset')}
            className="grid grid-cols-2 gap-2"
          >
            {presets.map((name) => {
              const isChosen = isOn && preset === name;

              return (
                <button
                  key={name}
                  type="button"
                  role="radio"
                  aria-checked={isChosen}
                  disabled={disabled}
                  onClick={() => {
                    commander.send('fan', { command: 'set_preset', preset: name });
                  }}
                  className={cn(
                    'press flex h-14 cursor-pointer items-center gap-2.5 rounded-inner border px-3.5 text-ui transition-colors duration-200 disabled:cursor-not-allowed',
                    isChosen
                      ? 'border-cyan/50 bg-cyan/12 text-cyan'
                      : 'border-border-strong bg-surface-raised text-foreground',
                  )}
                >
                  <AppIcon id={knownIcon(name) ?? 'wind'} size={17} />
                  {name}
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-2.5">
          <BlockHead
            title={t('entity.sheet.fan.preset', 'Preset')}
            aside={isOn && preset !== null ? preset : t('entity.sheet.fan.manual', 'Manual')}
          />
          <OptionList
            title={t('entity.sheet.fan.preset', 'Preset')}
            options={presets.map((value) => ({ value }))}
            value={isOn ? preset : null}
            tone="cyan"
            disabled={disabled}
            onPick={(next) => {
              commander.send('fan', { command: 'set_preset', preset: next });
            }}
          />
        </div>
      )}

      {params?.canOscillate === true || params?.canReverse === true ? (
        <div className="flex flex-col gap-4">
          {params.canOscillate ? (
            <div className="flex items-center gap-4 border-t border-border pt-4">
              <div className="flex grow flex-col gap-0.5">
                <span className="text-ui">{t('entity.sheet.fan.oscillate', 'Oscillate')}</span>
                <span className="text-caption text-foreground-subtle">
                  {t('entity.sheet.fan.oscillateHint', 'Turns from side to side')}
                </span>
              </div>
              <BigSwitch
                label={t('entity.sheet.fan.oscillate', 'Oscillate')}
                size="small"
                isOn={isOscillating}
                tone="cyan"
                disabled={disabled}
                onChange={(next) => {
                  commander.send('fan', { command: 'set_oscillating', isOscillating: next });
                }}
              />
            </div>
          ) : null}
          {params.canReverse ? (
            <div className="flex items-center gap-4 border-t border-border pt-4">
              <span className="grow text-ui">{t('entity.sheet.fan.direction', 'Direction')}</span>
              <div className="w-47.5">
                <OptionList
                  title={t('entity.sheet.fan.direction', 'Direction')}
                  options={[
                    { value: 'forward', label: t('entity.sheet.fan.forward', 'Forward') },
                    { value: 'reverse', label: t('entity.sheet.fan.reverse', 'Reverse') },
                  ]}
                  value={isReverse ? 'reverse' : 'forward'}
                  tone="cyan"
                  isTinted
                  disabled={disabled}
                  onPick={(direction) => {
                    commander.send('fan', { command: 'set_direction', direction });
                  }}
                />
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
