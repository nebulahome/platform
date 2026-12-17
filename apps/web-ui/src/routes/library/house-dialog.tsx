/**
 * The house view of the Areas page's dialog: what the house is called, where it stands and how
 * far round it its map is kept - making the house the first time, editing it after.
 *
 * Where it stands is set three ways that agree with each other: the pin dragged (or the map
 * clicked), the two coordinate boxes typed in (a comma taken as the decimal point), and the ring's
 * handle for the area kept on the hub. The boxes are there because a person may know their
 * coordinates better than the map knows their street, and because a map is nothing to a screen
 * reader. A line in the footer says what saving will do. Only what changed is sent, and the page
 * is told whether the house moved or its ring changed: that is what fetches the map again.
 */
import type { ReactNode } from 'react';

import { HOUSE_RADIUS_DEFAULT, type AreaUpdate, type AreaView } from '@nebulahome/contracts';
import {
  Button,
  cn,
  FIELD_LABEL_CLASSES,
  FormMessage,
  ModalActions,
  TextField,
} from '@nebulahome/ui';

import { toMessage } from '@/lib/error-message';
import { parsePosition, type HousePosition } from '@/lib/house-position';
import { createArea, updateArea } from '@/library/api';
import type {
  AreasDialogContext,
  AreasFrame,
  AreasView,
} from '@/routes/library/areas/areas-dialogs';
import { refreshAreas } from '@/routes/library/areas/room-form-view';
import { HouseMap } from '@/routes/library/house-map';

/** The catalogue icon every house is drawn with. */
export const HOUSE_ICON = 'house';

/** The house's form, as it stands. */
export type HouseView = {
  readonly kind: 'house';

  /** The house being edited; null while there is none. */
  readonly houseId: string | null;
  readonly name: string;
  readonly latitudeText: string;
  readonly longitudeText: string;

  /** How far round the house its map is kept, in metres. */
  readonly radius: number;
  readonly isBusy: boolean;
  readonly problem: string | null;
  readonly back?: AreasView;
};

/**
 * Writes a coordinate for its box: four decimals.
 *
 * @param value - The coordinate, or null.
 * @returns The text.
 */
function coordinateText(value: number | null): string {
  return value === null ? '' : value.toFixed(4);
}

/**
 * The house's form.
 *
 * @param house - The house, or null to make one.
 * @returns The view.
 */
export function houseView(house: AreaView | null): HouseView {
  return {
    kind: 'house',
    houseId: house?.id ?? null,
    name: house?.name ?? '',
    latitudeText: coordinateText(house?.latitude ?? null),
    longitudeText: coordinateText(house?.longitude ?? null),
    radius: house?.radius ?? HOUSE_RADIUS_DEFAULT,
    isBusy: false,
    problem: null,
  };
}

/**
 * Reads the boxes, a comma taken for the decimal point.
 *
 * @param view - The form.
 * @returns The position, none, or what is wrong.
 */
function positionOf(view: HouseView): ReturnType<typeof parsePosition> {
  return parsePosition(view.latitudeText.replace(',', '.'), view.longitudeText.replace(',', '.'));
}

/**
 * Whether a position is not where the house stood.
 *
 * @param position - Where it stands now, or nowhere.
 * @param house - The house as it was.
 * @returns True when it moved.
 */
function isMovedFrom(position: HousePosition | null, house: AreaView | undefined): boolean {
  const latitude = house?.latitude ?? null;
  const longitude = house?.longitude ?? null;
  const before = latitude === null || longitude === null ? null : { latitude, longitude };

  if (position === null || before === null) {
    return position !== before;
  }

  return (
    Math.abs(position.latitude - before.latitude) > 1e-7 ||
    Math.abs(position.longitude - before.longitude) > 1e-7
  );
}

/**
 * Lays the house's form out in the dialog.
 *
 * @param view - The form.
 * @param context - The dialog's context.
 * @returns The frame.
 */
export function houseFrame(view: HouseView, context: AreasDialogContext): AreasFrame {
  const { t } = context;
  const house = view.houseId === null ? undefined : context.areaOf(view.houseId);
  const parsed = positionOf(view);
  const position = 'position' in parsed ? parsed.position : null;
  const isValid = 'position' in parsed && view.name.trim() !== '';
  const isMoved =
    'position' in parsed &&
    (isMovedFrom(position, house) || view.radius !== (house?.radius ?? HOUSE_RADIUS_DEFAULT));
  const isRenamed = view.name.trim() !== (house?.name ?? '');
  const canSave = isValid && (house === undefined || isMoved || isRenamed);

  /**
   * Changes the form.
   *
   * @param patch - What changes.
   */
  const patch = (patch: Partial<HouseView>): void => {
    context.update('house', (current) => ({ ...current, ...patch, problem: null }));
  };

  /** Makes the house or sends what changed, then tells the page. */
  const save = async (): Promise<void> => {
    if (!canSave || view.isBusy) {
      return;
    }

    const name = view.name.trim();

    patch({ isBusy: true });

    try {
      if (house === undefined) {
        const made = await createArea({
          kind: 'house',
          name,
          icon: HOUSE_ICON,
          ...(position ?? {}),
        });

        await refreshAreas(context);
        context.onHouseSaved(made, position !== null);
      } else {
        const isPlaceMoved = isMovedFrom(position, house);
        const radius = house.radius ?? HOUSE_RADIUS_DEFAULT;
        const change: AreaUpdate = {
          ...(isRenamed ? { name } : {}),
          ...(isPlaceMoved ? (position ?? { latitude: null, longitude: null }) : {}),
          ...(view.radius === radius ? {} : { radius: view.radius }),
        };
        const saved = await updateArea(house.id, change);

        await refreshAreas(context);
        context.onHouseSaved(saved, isMoved);
      }

      context.closeAll();
    } catch (error) {
      context.update('house', (current) => ({
        ...current,
        isBusy: false,
        problem: toMessage(error),
      }));
    }
  };

  const status: {
    readonly tone: 'danger' | 'wait' | 'warning' | 'success';
    readonly text: string;
  } =
    'problem' in parsed
      ? {
          tone: 'danger',
          text: t('library.houseDialog.outOfRange', 'The coordinates are out of range.'),
        }
      : isMoved
        ? {
            tone: 'wait',
            text: t(
              'library.houseDialog.fetchedOnSave',
              'The map for the new area is fetched when you save.',
            ),
          }
        : isRenamed
          ? { tone: 'warning', text: t('library.houseDialog.unsaved', 'Unsaved changes.') }
          : { tone: 'success', text: t('library.areas.mapSaved', 'Map saved for offline use') };

  const statusLine: ReactNode =
    house === undefined && position === null ? null : (
      <p className="flex items-center gap-2 text-ui-sm text-foreground-muted max-sm:basis-full">
        <span
          aria-hidden="true"
          className={cn(
            'size-1.75 shrink-0 rounded-full',
            status.tone === 'danger' && 'bg-danger',
            status.tone === 'wait' && 'animate-blink bg-warning',
            status.tone === 'warning' && 'bg-warning',
            status.tone === 'success' && 'bg-success',
          )}
        />
        {status.text}
      </p>
    );

  /**
   * Saves on Enter in a box.
   *
   * @param event - The key.
   * @param event.key - Which key.
   * @param event.preventDefault - Keeps the form from submitting itself.
   */
  const onEnter = (event: { key: string; preventDefault: () => void }): void => {
    if (event.key === 'Enter') {
      event.preventDefault();
      void save();
    }
  };

  return {
    key: 'house',
    title:
      house === undefined
        ? t('library.houseDialog.yourHouse', 'Your house')
        : t('library.houseDialog.editHouse', 'Edit house'),
    body: (
      <div className="flex flex-col gap-5.5">
        <TextField
          label={t('library.houseDialog.name', 'Name')}
          size="medium"
          value={view.name}
          required
          autoComplete="off"
          onChange={(event) => {
            patch({ name: event.target.value });
          }}
          onKeyDown={onEnter}
        />
        <div className="flex flex-col gap-2">
          <span className={FIELD_LABEL_CLASSES}>
            {t('library.houseDialog.whereItStands', 'Where it stands')}
          </span>
          <HouseMap
            value={position}
            radius={view.radius}
            onChange={(next) => {
              patch({
                latitudeText: coordinateText(next.latitude),
                longitudeText: coordinateText(next.longitude),
              });
            }}
            onRadiusChange={(radius) => {
              patch({ radius });
            }}
            className="aspect-2/1 h-auto rounded-inner border-border-strong"
          />
          <p className="text-caption text-foreground-subtle">
            {t(
              'library.houseDialog.mapHint',
              'Drag the house to move it, and the handle on the ring to change the area around it. The map inside the ring is kept on the hub, so it shows even without internet.',
            )}
          </p>
          <div className="mt-1 grid grid-cols-2 gap-2 max-[420px]:grid-cols-1">
            <TextField
              label={t('library.houseDialog.latitude', 'Latitude')}
              size="medium"
              inputMode="decimal"
              autoComplete="off"
              placeholder="45.4642"
              className="font-mono"
              value={view.latitudeText}
              onChange={(event) => {
                patch({ latitudeText: event.target.value });
              }}
              onKeyDown={onEnter}
            />
            <TextField
              label={t('library.houseDialog.longitude', 'Longitude')}
              size="medium"
              inputMode="decimal"
              autoComplete="off"
              placeholder="9.1900"
              className="font-mono"
              value={view.longitudeText}
              onChange={(event) => {
                patch({ longitudeText: event.target.value });
              }}
              onKeyDown={onEnter}
            />
          </div>
        </div>
        {view.problem === null ? null : <FormMessage>{view.problem}</FormMessage>}
      </div>
    ),
    footer: (
      <ModalActions start={statusLine}>
        <Button variant="ghost" disabled={view.isBusy} onClick={context.cancel}>
          {t('common.cancel', 'Cancel')}
        </Button>
        <Button
          disabled={!canSave}
          isBusy={view.isBusy}
          onClick={() => {
            void save();
          }}
        >
          {t('common.save', 'Save')}
        </Button>
      </ModalActions>
    ),
  };
}
