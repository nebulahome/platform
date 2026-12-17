/**
 * The Add / Edit floor view of the Areas page's dialog: a name and a level, the level typed or
 * stepped, with a line under them that says which storey it is and where among the others ("2nd
 * floor, above Secondo Piano."), or why it cannot be (taken, not a whole number). A new floor
 * starts above the highest and is named after its storey until a name is typed. A floor that
 * exists can be deleted, asked in the footer with what goes with it.
 */
import { Trans } from 'react-i18next';

import { FLOOR_LEVEL_MAXIMUM, FLOOR_LEVEL_MINIMUM, type AreaView } from '@nebulahome/contracts';
import {
  AppIcon,
  Button,
  cn,
  FormMessage,
  ModalActions,
  readTypedNumber,
  Stepper,
  TextField,
  toast,
} from '@nebulahome/ui';

import { translate } from '@/i18n/messages';
import { removalImpact, type HouseTree } from '@/lib/area-tree';
import { toMessage } from '@/lib/error-message';
import { createArea, deleteArea, updateArea } from '@/library/api';
import type {
  AreasDialogContext,
  AreasFrame,
  AreasView,
} from '@/routes/library/areas/areas-dialogs';
import { refreshAreas } from '@/routes/library/areas/room-form-view';
import { ConfirmRemoval } from '@/routes/library/confirm-removal';

/** The form, as it stands. */
export type FloorView = {
  readonly kind: 'floor';

  /** The floor being edited; null for a new one. */
  readonly floorId: string | null;
  readonly name: string;

  /** Whether the name still follows the level (a new floor, nothing typed). */
  readonly isNameAuto: boolean;

  /** The last whole level in range. */
  readonly level: number;

  /** What the level box says, when it is not that level. */
  readonly levelText: string | null;
  readonly isConfirming: boolean;
  readonly isBusy: boolean;
  readonly problem: string | null;
  readonly back?: AreasView;
};

/**
 * An English ordinal's ending: st, nd, rd, th.
 *
 * @param number - The number.
 * @returns Its ending.
 */
function englishOrdinal(number: number): string {
  const tens = number % 100;

  if (tens >= 11 && tens <= 13) {
    return 'th';
  }

  return ['th', 'st', 'nd', 'rd'][number % 10] ?? 'th';
}

/**
 * Writes a level with the real minus sign.
 *
 * @param level - The level.
 * @returns "2", "−1".
 */
export function levelFigure(level: number): string {
  return level < 0 ? `−${String(-level)}` : String(level);
}

/**
 * The name a storey goes by.
 *
 * @param level - The level.
 * @returns "Ground floor", "2nd floor", "Basement", "Basement 2".
 */
export function storeyName(level: number): string {
  if (level === 0) {
    return translate('library.areas.storeyGround', 'Ground floor');
  }

  if (level === -1) {
    return translate('library.areas.storeyBasement', 'Basement');
  }

  return level > 0
    ? translate('library.areas.storeyAbove', '{{number}}{{ordinal}} floor', {
        number: level,
        ordinal: englishOrdinal(level),
      })
    : translate('library.areas.storeyBelow', 'Basement {{number}}', { number: -level });
}

/**
 * The level of a new floor: above the highest, or the ground.
 *
 * @param tree - The house.
 * @returns The level.
 */
function nextLevel(tree: HouseTree | null): number {
  const levels = (tree?.floors ?? []).flatMap((node) =>
    node.floor.level === null ? [] : [node.floor.level],
  );

  return levels.length === 0 ? 0 : Math.max(...levels) + 1;
}

/**
 * The form of a new floor.
 *
 * @param tree - The house.
 * @returns The view.
 */
export function newFloorForm(tree: HouseTree | null): FloorView {
  const level = nextLevel(tree);

  return {
    kind: 'floor',
    floorId: null,
    name: storeyName(level),
    isNameAuto: true,
    level,
    levelText: null,
    isConfirming: false,
    isBusy: false,
    problem: null,
  };
}

/**
 * The form of a floor that exists.
 *
 * @param floor - The floor.
 * @returns The view.
 */
export function editFloorForm(floor: AreaView): FloorView {
  return {
    kind: 'floor',
    floorId: floor.id,
    name: floor.name,
    isNameAuto: false,
    level: floor.level ?? 0,
    levelText: null,
    isConfirming: false,
    isBusy: false,
    problem: null,
  };
}

/**
 * What the line under the level says, and whether the level is wrong.
 *
 * @param view - The form.
 * @param tree - The house.
 * @returns The words, and whether they are an error.
 */
export function levelHint(
  view: Pick<FloorView, 'floorId' | 'level' | 'levelText'>,
  tree: HouseTree | null,
): { readonly text: string; readonly isError: boolean } {
  const typed = view.levelText === null ? view.level : readTypedNumber(view.levelText);

  if (typed === null || typed < FLOOR_LEVEL_MINIMUM || typed > FLOOR_LEVEL_MAXIMUM) {
    return {
      text: translate(
        'library.areas.levelWhole',
        'The level is a whole number: 0 is the ground floor, 1 the one above, −1 the one below.',
      ),
      isError: true,
    };
  }

  const others = (tree?.floors ?? [])
    .map((node) => node.floor)
    .filter((floor) => floor.id !== view.floorId && floor.level !== null);
  const owner = others.find((floor) => floor.level === typed);

  if (owner !== undefined) {
    return {
      text: translate('library.areas.levelTaken', 'Level {{level}} is taken by {{name}}.', {
        level: levelFigure(typed),
        name: owner.name,
      }),
      isError: true,
    };
  }

  const up = others
    .filter((floor) => (floor.level ?? 0) > typed)
    .sort((one, other) => (one.level ?? 0) - (other.level ?? 0))[0];
  const down = others
    .filter((floor) => (floor.level ?? 0) < typed)
    .sort((one, other) => (other.level ?? 0) - (one.level ?? 0))[0];
  const where =
    up !== undefined && down !== undefined
      ? translate('library.areas.between', 'between {{below}} and {{above}}', {
          below: down.name,
          above: up.name,
        })
      : down === undefined
        ? up === undefined
          ? null
          : translate('library.areas.below', 'below {{name}}', { name: up.name })
        : translate('library.areas.above', 'above {{name}}', { name: down.name });

  return {
    text:
      where === null
        ? translate('library.areas.storeyAlone', '{{storey}}.', { storey: storeyName(typed) })
        : translate('library.areas.storeyWhere', '{{storey}}, {{where}}.', {
            storey: storeyName(typed),
            where,
          }),
    isError: false,
  };
}

/**
 * Lays the form out in the dialog.
 *
 * @param view - The form.
 * @param context - The dialog's context.
 * @returns The frame.
 */
export function floorFrame(view: FloorView, context: AreasDialogContext): AreasFrame {
  const { t, tree } = context;
  const floor = view.floorId === null ? undefined : context.areaOf(view.floorId);
  const name = view.name.trim();
  const hint = levelHint(view, tree);
  const isChanged = floor === undefined ? true : name !== floor.name || view.level !== floor.level;
  const canSave = name !== '' && !hint.isError && isChanged;

  /**
   * Changes the form.
   *
   * @param patch - What changes.
   */
  const patch = (patch: Partial<FloorView>): void => {
    context.update('floor', (current) => ({ ...current, ...patch }));
  };

  /** Adds or saves the floor. */
  const submit = async (): Promise<void> => {
    if (!canSave || view.isBusy || tree === null) {
      return;
    }

    patch({ isBusy: true, problem: null });

    try {
      if (floor === undefined) {
        const made = await createArea({
          kind: 'floor',
          name,
          parentId: tree.house.id,
          level: view.level,
        });

        await refreshAreas(context);
        context.cancel();
        context.onFloorAdded(made.id);
      } else {
        await updateArea(floor.id, {
          ...(name === floor.name ? {} : { name }),
          ...(view.level === floor.level ? {} : { level: view.level }),
        });
        await refreshAreas(context);
        context.cancel();
      }
    } catch (error) {
      patch({ isBusy: false, problem: toMessage(error) });
    }
  };

  /** Deletes the floor with its rooms. */
  const remove = async (): Promise<void> => {
    if (floor === undefined) {
      return;
    }

    patch({ isBusy: true, problem: null });

    try {
      await deleteArea(floor.id);
      await refreshAreas(context);
      context.closeAll();
      toast.success({
        title: t('library.areas.deleted', '{{name}} deleted', { name: floor.name }),
      });
    } catch (error) {
      patch({ isBusy: false, isConfirming: false, problem: toMessage(error) });
    }
  };

  const impact = floor === undefined ? null : removalImpact(tree, floor);
  const roomsText =
    impact === null
      ? ''
      : t('library.areas.roomCount', {
          count: impact.rooms,
          defaultValue_one: '{{count}} room',
          defaultValue_other: '{{count}} rooms',
        });
  const devicesText =
    impact === null
      ? ''
      : t('library.areas.devices', {
          count: impact.devices,
          defaultValue_one: '{{count}} device',
          defaultValue_other: '{{count}} devices',
        });

  const footer =
    floor === undefined ? (
      <ModalActions layout="even">
        <Button variant="ghost" disabled={view.isBusy} onClick={context.cancel}>
          {t('common.cancel', 'Cancel')}
        </Button>
        <Button
          disabled={!canSave}
          isBusy={view.isBusy}
          onClick={() => {
            void submit();
          }}
        >
          {t('library.areas.addFloor', 'Add floor')}
        </Button>
      </ModalActions>
    ) : view.isConfirming ? (
      <ConfirmRemoval
        question={
          impact === null || impact.rooms === 0 ? (
            <Trans
              i18nKey="library.areas.deleteFloorQuestion"
              defaults="Delete <0>{{name}}</0>?"
              values={{ name: floor.name }}
              components={[<b key="name" className="font-medium text-foreground" />]}
            />
          ) : impact.devices === 0 ? (
            <Trans
              i18nKey="library.areas.deleteFloorQuestionRooms"
              defaults="Delete <0>{{name}}</0>? Its {{rooms}} go with it."
              values={{ name: floor.name, rooms: roomsText }}
              components={[<b key="name" className="font-medium text-foreground" />]}
            />
          ) : (
            <Trans
              i18nKey="library.areas.deleteFloorQuestionAll"
              defaults="Delete <0>{{name}}</0>? Its {{rooms}} go with it, and their {{devices}} will have no room."
              values={{ name: floor.name, rooms: roomsText, devices: devicesText }}
              components={[<b key="name" className="font-medium text-foreground" />]}
            />
          )
        }
        label={t('common.delete', 'Delete')}
        isBusy={view.isBusy}
        onCancel={() => {
          patch({ isConfirming: false });
        }}
        onConfirm={() => {
          void remove();
        }}
      />
    ) : (
      <ModalActions
        start={
          <Button
            variant="danger"
            disabled={view.isBusy}
            onClick={() => {
              patch({ isConfirming: true, problem: null });
            }}
          >
            <AppIcon id="trash-2" size={15} />
            {t('library.areas.deleteFloor', 'Delete floor')}
          </Button>
        }
      >
        <Button variant="ghost" disabled={view.isBusy} onClick={context.cancel}>
          {t('common.cancel', 'Cancel')}
        </Button>
        <Button
          disabled={!canSave}
          isBusy={view.isBusy}
          onClick={() => {
            void submit();
          }}
        >
          {t('common.save', 'Save')}
        </Button>
      </ModalActions>
    );

  return {
    key: `floor:${view.floorId ?? 'new'}`,
    title:
      floor === undefined
        ? t('library.areas.addFloor', 'Add floor')
        : t('library.areas.editFloor', 'Edit floor'),
    body: (
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-end gap-3">
          {/* The field's class is its input's: the room to grow is the box round it. */}
          <div className="min-w-40 flex-1">
            <TextField
              label={t('library.areas.floorName', 'Name')}
              size="medium"
              value={view.name}
              placeholder={t('library.areas.floorPlaceholder', 'Ground floor, Attic…')}
              autoComplete="off"
              onChange={(event) => {
                patch({ name: event.target.value, isNameAuto: false });
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  void submit();
                }
              }}
            />
          </div>
          <Stepper
            label={t('library.areas.level', 'Level')}
            size="field"
            isTypeable
            value={view.level}
            min={FLOOR_LEVEL_MINIMUM}
            max={FLOOR_LEVEL_MAXIMUM}
            step={1}
            format={levelFigure}
            className="w-36 flex-none"
            onChange={(level) => {
              patch({
                level,
                levelText: null,
                ...(view.isNameAuto ? { name: storeyName(level) } : {}),
              });
            }}
            onText={(levelText) => {
              patch({ levelText });
            }}
          />
        </div>
        <p
          aria-live="polite"
          className={cn('text-caption', hint.isError ? 'text-danger' : 'text-foreground-muted')}
        >
          {hint.text}
        </p>
        {view.problem === null ? null : <FormMessage>{view.problem}</FormMessage>}
      </div>
    ),
    footer,
  };
}
