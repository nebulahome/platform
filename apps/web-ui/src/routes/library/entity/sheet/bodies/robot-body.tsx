/**
 * A robot vacuum and a robot mower, as the canvas draws them (`N-Entity-Modal-Vacuum`,
 * `N-Entity-Vacuum-More`, `N-Entity-Modal-Vacuum-Areas`, `N-Entity-Modal-Mower`,
 * `N-Entity-Mower-More`). Both are built from the commands they take:
 *
 * - a picture: the vacuum's map, its rooms to tap in the order they should be cleaned; the
 *   mower's garden, the mower where its activity puts it;
 * - the battery ring (from the device's battery sensor) or its glyph, the activity and since;
 * - one main button - Start, Clean 2 rooms, Pause, Start again - and round ones beside it: Stop,
 *   Dock, Locate, a spot clean;
 * - for a vacuum, its clean mode, suction and water as their lists say.
 *
 * An error is said in red over all of it.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { JsonObject } from '@nebulahome/contracts';
import { AppIcon, cn, Note, type UiIconId } from '@nebulahome/ui';

import { defineMessage, text, type Message } from '@/i18n/messages';
import { clockText } from '@/lib/format-time';
import { paramsOf } from '@/library/entity-control';
import { Garden } from '@/routes/library/entity/sheet/illustrations/garden';
import { RoomMap } from '@/routes/library/entity/sheet/illustrations/room-map';
import { OptionList } from '@/routes/library/entity/sheet/parts/option-list';
import {
  BatteryRing,
  BlockHead,
  LevelSteps,
  RoundAction,
  useSinceLine,
} from '@/routes/library/entity/sheet/parts/sheet-controls';
import type { SheetBodyProps } from '@/routes/library/entity/sheet/sheet-types';
import { TONE_TEXT, type SheetTone } from '@/routes/library/entity/sheet/tones';

/** The words of a robot's activities. */
const ACTIVITIES: Readonly<Record<string, Message>> = {
  cleaning: defineMessage('entity.sheet.robot.cleaning', 'Cleaning'),
  mowing: defineMessage('entity.sheet.robot.mowing', 'Mowing'),
  paused: defineMessage('entity.sheet.robot.paused', 'Paused'),
  returning: defineMessage('entity.sheet.robot.returning', 'Returning'),
  docked: defineMessage('entity.sheet.robot.docked', 'Docked'),
  idle: defineMessage('entity.sheet.robot.idle', 'Idle'),
  error: defineMessage('entity.sheet.robot.error', 'Error'),
};

/** The words of a vacuum's clean modes. */
const CLEAN_MODES: Readonly<Record<string, Message>> = {
  vacuum: defineMessage('entity.sheet.robot.vacuum', 'Vacuum'),
  mop: defineMessage('entity.sheet.robot.mop', 'Mop'),
  vacuum_and_mop: defineMessage('entity.sheet.robot.both', 'Both'),
};

/** The main button's look: filled in the robot's colour. */
const MAIN_FILL: Readonly<Partial<Record<SheetTone, string>>> = {
  cyan: 'bg-cyan text-canvas shadow-[0_10px_28px_-14px_color-mix(in_oklab,var(--color-cyan)_90%,transparent)]',
  success:
    'bg-success text-canvas shadow-[0_10px_28px_-14px_color-mix(in_oklab,var(--color-success)_90%,transparent)]',
};

/** One round button beside the main one. */
type RoundSpec = {
  readonly key: string;
  readonly icon: UiIconId;
  readonly label: string;
  readonly command: string;
  readonly disabled?: boolean;
};

/** What the shared part of a robot's body needs. */
type RobotFrameProps = {
  /** The body's props. */
  readonly body: SheetBodyProps;

  /** The robot's colour. */
  readonly tone: SheetTone;

  /** Its glyph, for a robot without a battery reading. */
  readonly icon: UiIconId;

  /** Its activity. */
  readonly activity: string;

  /** The line under the activity. */
  readonly line: string;

  /** The main button's glyph, words and action; filled unless said otherwise. */
  readonly main: { icon: UiIconId; label: string; command: string; isFilled: boolean };

  /** Sends a button's command. */
  readonly onCommand: (command: string) => void;

  /** The round buttons beside it. */
  readonly rounds: readonly RoundSpec[];

  /** Whether a command is on its way. */
  readonly isSending: boolean;
};

/**
 * The status and the buttons both robots share.
 *
 * @param props - See {@link RobotFrameProps}.
 * @returns The status row and the button row.
 */
function RobotStatus(props: RobotFrameProps) {
  const { t } = useTranslation();
  const { body, tone, icon, activity, line, main, rounds, isSending } = props;
  // At work - cleaning, mowing, on its way home - a ring turns round it.
  const isWorking = ['cleaning', 'mowing', 'returning'].includes(activity);

  return (
    <>
      {activity === 'error' ? (
        <Note tone="danger">
          {t('entity.sheet.robot.errorAt', 'Error reported at {{time}}.', {
            time: clockText(body.entity.lastChanged?.getTime() ?? body.now),
          })}
        </Note>
      ) : null}
      <div className="flex items-center gap-4">
        <span className="relative flex shrink-0">
          {isWorking ? (
            <svg
              aria-hidden="true"
              viewBox="0 0 76 76"
              className={cn('entity-ring absolute -inset-2 size-19', TONE_TEXT[tone])}
            >
              <circle
                cx={38}
                cy={38}
                r={36}
                fill="none"
                stroke="currentColor"
                strokeWidth={1.5}
                strokeDasharray="3 7"
                strokeLinecap="round"
                opacity={0.6}
              />
            </svg>
          ) : null}
          <BatteryRing level={body.battery} tone={tone} icon={icon} />
        </span>
        <div className="flex min-w-0 flex-col gap-1">
          <span
            key={activity}
            className="entity-tick text-[22px] font-medium tracking-[-0.02em] select-text"
          >
            {text(
              ACTIVITIES[activity] ??
                ACTIVITIES['idle'] ??
                defineMessage('entity.sheet.robot.idle', 'Idle'),
            )}
          </span>
          <span className="text-ui-sm text-foreground-subtle">{line}</span>
        </div>
      </div>
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          disabled={body.disabled}
          onClick={() => {
            props.onCommand(main.command);
          }}
          className={cn(
            'press inline-flex h-13 min-w-0 flex-1 cursor-pointer items-center justify-center gap-2.25 rounded-card px-4.5 text-title font-medium transition-colors duration-200',
            'disabled:cursor-not-allowed disabled:opacity-50',
            main.isFilled
              ? MAIN_FILL[tone]
              : 'border border-border-strong bg-surface-raised text-foreground',
          )}
        >
          {isSending ? (
            <span className="entity-spin flex">
              <AppIcon id="loader-circle" size={18} />
            </span>
          ) : (
            <AppIcon key={main.icon} id={main.icon} size={18} className="entity-pop" />
          )}
          <span key={main.label} className="entity-tick truncate">
            {main.label}
          </span>
        </button>
        {rounds.map((round) => (
          <RoundAction
            key={round.key}
            icon={round.icon}
            label={round.label}
            disabled={body.disabled || round.disabled === true}
            onClick={() => {
              props.onCommand(round.command);
            }}
          />
        ))}
      </div>
    </>
  );
}

/**
 * The body of a robot vacuum.
 *
 * @param props - See {@link SheetBodyProps}.
 * @returns The body.
 */
export function VacuumBody(props: SheetBodyProps) {
  const { t } = useTranslation();
  const { entity, state, commander, disabled, battery } = props;
  const since = useSinceLine(entity);
  const params = paramsOf(entity, 'vacuum');
  const [picked, setPicked] = useState<readonly string[]>([]);
  const vacuum = state.vacuum;

  if (vacuum === undefined || params === null) {
    return null;
  }

  const activity = vacuum.activity;
  const isWorking = activity === 'cleaning';
  const rooms = params.canCleanRooms ? vacuum.rooms : [];
  const names = picked
    .map((id) => rooms.find((room) => room.id === id)?.name)
    .filter((name): name is string => name !== undefined);

  /**
   * Sends one of the vacuum's commands.
   *
   * @param command - The command, with what it takes.
   */
  const send = (command: JsonObject): void => {
    commander.send('vacuum', command);
  };

  /**
   * Sends a button's command: the rooms picked go with a clean of rooms, and are let go of.
   *
   * @param command - The command's name.
   */
  const onCommand = (command: string): void => {
    if (command === 'clean_rooms') {
      send({ command, rooms: [...picked] });
      setPicked([]);
    } else {
      send({ command });
    }
  };

  const main = isWorking
    ? params.canPause
      ? {
          icon: 'pause' as const,
          label: t('entity.sheet.robot.pause', 'Pause'),
          command: 'pause',
          isFilled: true,
        }
      : {
          icon: 'square' as const,
          label: t('entity.sheet.robot.stop', 'Stop'),
          command: 'stop',
          isFilled: true,
        }
    : {
        icon: 'play' as const,
        label:
          activity === 'error'
            ? t('entity.sheet.robot.startAgain', 'Start again')
            : activity === 'paused' && vacuum.isResumable && params.canResume
              ? t('entity.sheet.robot.resume', 'Resume')
              : names.length === 1
                ? t('entity.sheet.robot.cleanRoom', 'Clean {{room}}', { room: names[0] })
                : names.length > 1
                  ? t('entity.sheet.robot.cleanRooms', 'Clean {{count}} rooms', {
                      count: names.length,
                    })
                  : t('entity.sheet.robot.start', 'Start'),
        command:
          picked.length > 0
            ? 'clean_rooms'
            : activity === 'paused' && vacuum.isResumable && params.canResume
              ? 'resume'
              : 'start',
        isFilled: true,
      };
  const rounds: RoundSpec[] = [
    ...(params.canStop && !params.canDock
      ? [
          {
            key: 'stop',
            icon: 'square' as const,
            label: t('entity.sheet.robot.stop', 'Stop'),
            command: 'stop',
            disabled: !isWorking,
          },
        ]
      : []),
    ...(activity === 'returning' && params.canPause
      ? [
          {
            key: 'pause',
            icon: 'pause' as const,
            label: t('entity.sheet.robot.pause', 'Pause'),
            command: 'pause',
          },
        ]
      : []),
    ...(params.canDock && activity !== 'returning'
      ? [
          {
            key: 'dock',
            icon: 'house' as const,
            label:
              activity === 'error'
                ? t('entity.sheet.robot.returnToDock', 'Return to dock')
                : t('entity.sheet.robot.dock', 'Dock'),
            command: 'dock',
            disabled: activity === 'docked',
          },
        ]
      : []),
    ...(params.canCleanSpot
      ? [
          {
            key: 'spot',
            icon: 'crosshair' as const,
            label: t('entity.sheet.robot.spot', 'Clean a spot'),
            command: 'clean_spot',
          },
        ]
      : []),
    ...(params.canLocate
      ? [
          {
            key: 'locate',
            icon: 'locate-fixed' as const,
            label: t('entity.sheet.robot.locate', 'Locate'),
            command: 'locate',
          },
        ]
      : []),
  ];
  const line =
    activity === 'returning'
      ? t('entity.sheet.robot.goingBack', 'Going back to charge')
      : activity === 'docked' && battery !== null
        ? battery >= 100
          ? t('entity.sheet.robot.charged', 'Charged')
          : t('entity.sheet.robot.charging', 'Charging')
        : activity === 'error' && battery !== null
          ? t('entity.sheet.robot.sinceBattery', '{{since}} · battery {{battery}}%', {
              since,
              battery: Math.round(battery),
            })
          : since;

  return (
    <div className="flex grow flex-col justify-center gap-5">
      {rooms.length === 0 ? null : (
        <>
          <RoomMap
            rooms={rooms}
            picked={picked}
            isCleaning={isWorking}
            disabled={disabled || isWorking}
            onToggle={(id) => {
              setPicked(
                picked.includes(id) ? picked.filter((each) => each !== id) : [...picked, id],
              );
            }}
          />
          <div className="-mt-2 flex items-center justify-between gap-3">
            <span className="truncate text-ui-sm text-foreground-muted">
              {names.length === 0
                ? t('entity.sheet.robot.wholeHome', 'Whole home')
                : names.join(t('entity.sheet.robot.then', ', then '))}
            </span>
            {names.length === 0 ? (
              <span className="shrink-0 text-caption text-foreground-subtle">
                {t('entity.sheet.robot.nonePicked', 'None picked = whole home')}
              </span>
            ) : (
              <button
                type="button"
                className="shrink-0 cursor-pointer text-caption text-foreground-muted"
                onClick={() => {
                  setPicked([]);
                }}
              >
                {t('entity.sheet.robot.clear', 'Clear')}
              </button>
            )}
          </div>
        </>
      )}

      <RobotStatus
        body={props}
        tone="cyan"
        icon="circle-dot"
        activity={activity}
        line={line}
        main={main}
        rounds={rounds}
        isSending={commander.busy.has('vacuum')}
        onCommand={onCommand}
      />

      {params.cleanModes.length === 0 ? null : (
        <div className="flex flex-col gap-2.5">
          <BlockHead title={t('entity.sheet.robot.mode', 'Mode')} />
          <OptionList
            title={t('entity.sheet.robot.mode', 'Mode')}
            options={params.cleanModes.map((value) => ({
              value,
              label: text(
                CLEAN_MODES[value] ??
                  CLEAN_MODES['vacuum'] ??
                  defineMessage('entity.sheet.robot.vacuum', 'Vacuum'),
              ),
            }))}
            value={vacuum.cleanMode ?? null}
            tone="cyan"
            hasIcons={false}
            isTinted
            disabled={disabled}
            onPick={(cleanMode) => {
              send({ command: 'set_clean_mode', cleanMode });
            }}
          />
        </div>
      )}

      {(
        [
          ['fanSpeeds', 'fanSpeed', 'set_fan_speed', t('entity.sheet.robot.suction', 'Suction')],
          ['waterLevels', 'waterLevel', 'set_water_level', t('entity.sheet.robot.water', 'Water')],
        ] as const
      ).map(([list, field, command, title]) =>
        params[list].length === 0 ? null : (
          <div key={list} className="flex flex-col gap-2.5">
            <BlockHead
              title={title}
              {...(params[list].length > 10 && vacuum[field] !== undefined
                ? {
                    aside: t('entity.sheet.robot.ofCount', '{{step}} of {{count}}', {
                      step: params[list].indexOf(vacuum[field] ?? '') + 1,
                      count: params[list].length,
                    }),
                  }
                : {})}
            />
            <LevelSteps
              title={title}
              levels={params[list].map((value) => ({ value, label: value }))}
              value={vacuum[field] ?? null}
              tone="cyan"
              disabled={disabled}
              onPick={(value) => {
                send({ command, [field]: value });
              }}
            />
          </div>
        ),
      )}
    </div>
  );
}

/**
 * The body of a robot mower.
 *
 * @param props - See {@link SheetBodyProps}.
 * @returns The body.
 */
export function MowerBody(props: SheetBodyProps) {
  const { t } = useTranslation();
  const { entity, state, commander, battery } = props;
  const since = useSinceLine(entity);
  const params = paramsOf(entity, 'lawn_mower');
  const mower = state.lawn_mower;

  if (mower === undefined || params === null) {
    return null;
  }

  const activity = mower.activity;
  const isWorking = activity === 'mowing';

  /**
   * Sends one of the mower's commands.
   *
   * @param command - The command.
   */
  const send = (command: string): void => {
    commander.send('lawn_mower', { command });
  };

  const main =
    isWorking && params.canPause
      ? {
          icon: 'pause' as const,
          label: t('entity.sheet.robot.pause', 'Pause'),
          command: 'pause',
          isFilled: true,
        }
      : {
          icon: 'play' as const,
          label:
            activity === 'paused' && mower.isResumable && params.canResume
              ? t('entity.sheet.robot.resume', 'Resume')
              : isWorking
                ? t('entity.sheet.robot.start', 'Start')
                : t('entity.sheet.robot.startMowing', 'Start mowing'),
          command:
            activity === 'paused' && mower.isResumable && params.canResume ? 'resume' : 'start',
          // A mower already out mowing with no pause has nothing better to offer than Start.
          isFilled: !isWorking,
        };
  const rounds: RoundSpec[] = params.canDock
    ? [
        {
          key: 'dock',
          icon: 'house',
          label: t('entity.sheet.robot.dock', 'Dock'),
          command: 'dock',
          disabled: activity === 'docked',
        },
      ]
    : [];
  const line =
    activity === 'returning'
      ? t('entity.sheet.robot.goingBack', 'Going back to charge')
      : activity === 'docked' && battery !== null
        ? battery >= 100
          ? t('entity.sheet.robot.charged', 'Charged')
          : t('entity.sheet.robot.charging', 'Charging')
        : since;

  return (
    <div className="flex grow flex-col justify-center gap-5">
      <Garden activity={activity} />
      <RobotStatus
        body={props}
        tone="success"
        icon="sprout"
        activity={activity}
        line={line}
        main={main}
        rounds={rounds}
        isSending={commander.busy.has('lawn_mower')}
        onCommand={send}
      />
    </div>
  );
}
