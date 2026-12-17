/**
 * The devices in no room, the view the house card's pill opens: each with a tick and a "Choose
 * room" button, ticked ones put in a room together from the footer. A search (name or
 * integration) once there are more than eight; more than eight shown are grouped by kind, each
 * group's heading ticking the rows it shows. Putting devices in a room rings its tile, with Undo.
 */
import { Trans, useTranslation } from 'react-i18next';

import {
  AppIcon,
  Button,
  CheckGroup,
  CheckRow,
  IconWell,
  markMatch,
  matchesQuery,
  ModalActions,
  ModalMark,
  queryWords,
  SearchField,
} from '@nebulahome/ui';

import { text } from '@/i18n/messages';
import { DEVICE_GROUP_TITLES, DEVICE_GROUPS, DEVICE_KIND_NAMES } from '@/lib/device-kind';
import type {
  AreasDialogContext,
  AreasFrame,
  AreasView,
} from '@/routes/library/areas/areas-dialogs';
import { AREA_MARK } from '@/routes/library/areas/floor-block';
import { MoveButton, moveDevices } from '@/routes/library/areas/move-devices';
import type { RoomDevice } from '@/routes/library/areas/use-room-summaries';
import { DeviceIcon } from '@/routes/library/device-icon';

/** The devices in no room, as their view stands. */
export type LooseView = {
  readonly kind: 'loose';

  /** What was typed in its search. */
  readonly query: string;

  /** The ticked devices, by id; kept whatever the search shows. */
  readonly selected: readonly string[];
  readonly back?: AreasView;
};

/** More than this many, and the list can be searched and is grouped. */
const GROUPED_FROM = 8;

/**
 * The devices in no room.
 *
 * @param query - The search it starts with: the page's, when a search found them.
 * @returns The view.
 */
export function looseView(query = ''): LooseView {
  return { kind: 'loose', query, selected: [] };
}

/**
 * The tick of some rows: all, none or some ticked.
 *
 * @param ids - The rows.
 * @param selected - The ticked ones.
 * @returns The state.
 */
function stateOf(ids: readonly string[], selected: ReadonlySet<string>): boolean | 'mixed' {
  const ticked = ids.filter((id) => selected.has(id)).length;

  return ticked === 0 ? false : ticked === ids.length ? true : 'mixed';
}

/**
 * The devices, ticks and searches.
 *
 * @param props - The view and the dialog's context.
 * @param props.view - The view.
 * @param props.context - The dialog's context.
 * @returns The body.
 */
function LooseBody(props: { readonly view: LooseView; readonly context: AreasDialogContext }) {
  const { t } = useTranslation();
  const { view, context } = props;
  const all = context.loose;
  const isSearched = all.length > GROUPED_FROM || view.query !== '';
  const words = queryWords(view.query);
  const shown = all
    .filter((item) => matchesQuery([item.device.name, item.vendorName], view.query))
    .sort((one, other) => one.device.name.localeCompare(other.device.name));
  const selected = new Set(view.selected);
  const shownIds = shown.map((item) => item.device.id);

  /**
   * Ticks or unticks some rows.
   *
   * @param ids - The rows.
   */
  const toggle = (ids: readonly string[]): void => {
    const isAll = stateOf(ids, selected) === true;

    context.update('loose', (current) => ({
      ...current,
      selected: isAll
        ? current.selected.filter((id) => !ids.includes(id))
        : [...new Set([...current.selected, ...ids])],
    }));
  };

  if (all.length === 0) {
    return (
      <div className="flex flex-col items-center gap-1 px-4 pt-6.5 pb-7.5 text-center">
        <AppIcon id="circle-check-big" size={30} className="mb-2 text-success" />
        <p className="text-title font-semibold">
          {t('library.areas.everyDevicePlaced', 'Every device has a room')}
        </p>
        <p className="text-ui text-foreground-muted">
          {t('library.areas.newDevicesLand', 'New devices land here until you put them somewhere.')}
        </p>
      </div>
    );
  }

  /**
   * One device's row.
   *
   * @param item - The device.
   * @returns The row.
   */
  const row = (item: RoomDevice) => (
    <CheckRow
      key={item.device.id}
      state={selected.has(item.device.id)}
      isSelected={selected.has(item.device.id)}
      onToggle={() => {
        toggle([item.device.id]);
      }}
      label={t('library.areas.selectName', 'Select {{name}}', { name: item.device.name })}
      lead={
        <IconWell size={32}>
          <DeviceIcon
            icon={item.device.icon === null ? undefined : context.icons.get(item.device.icon)}
            device={item.device}
            size={16}
          />
        </IconWell>
      }
      title={markMatch(item.device.name, words, AREA_MARK)}
      subtitle={`${text(DEVICE_KIND_NAMES[item.group])} · ${item.vendorName}`}
      {...(context.canWrite
        ? {
            trailing: (
              <MoveButton
                heading={
                  <Trans
                    i18nKey="library.areas.putDeviceIn"
                    defaults="Put <0>{{device}}</0> in"
                    values={{ device: item.device.name }}
                    components={[<b key="device" className="font-medium text-foreground" />]}
                  />
                }
                value={null}
                hasNone={false}
                onPick={(areaId) => {
                  const room = areaId === null ? undefined : context.areaOf(areaId);

                  if (room !== undefined) {
                    void moveDevices(context.queryClient, [item.device], room, context.pulse);
                  }
                }}
              >
                {({ ref, isOpen, onPress }) => (
                  <Button
                    ref={ref}
                    variant="ghost"
                    size="compact"
                    onClick={onPress}
                    className={
                      isOpen
                        ? undefined
                        : 'opacity-0 transition-opacity duration-140 group-hover/row:opacity-100 focus-visible:opacity-100 [.row-lit:focus-within_&]:opacity-100 [.row-lit:hover_&]:opacity-100 [@media(hover:none)]:opacity-100'
                    }
                  >
                    {t('library.areas.chooseRoom', 'Choose room')}
                  </Button>
                )}
              </MoveButton>
            ),
          }
        : {})}
    />
  );

  const groups = DEVICE_GROUPS.flatMap((group) => {
    const members = shown.filter((item) => item.group === group);

    return members.length === 0 ? [] : [{ group, members }];
  });
  const allState = stateOf(shownIds, selected);

  return (
    <>
      {isSearched ? (
        <SearchField
          look="box"
          isSticky
          value={view.query}
          placeholder={t('library.areas.searchLoose', 'Search by name or integration…')}
          label={t('library.areas.searchLooseLabel', 'Search devices without a room')}
          onChange={(next) => {
            context.update('loose', (current) => ({ ...current, query: next }));
          }}
        />
      ) : null}

      {shown.length === 0 ? (
        <p className="px-1.5 py-4.5 text-ui text-foreground-muted">
          {t('library.areas.noLooseMatches', 'No device without a room matches “{{query}}”.', {
            query: view.query.trim(),
          })}
        </p>
      ) : (
        <div className="flex flex-col">
          <div className="border-b border-border pb-2">
            <CheckRow
              state={allState}
              onToggle={() => {
                toggle(shownIds);
              }}
              label={t('library.areas.selectAllLabel', 'Select all')}
              title={
                allState === true
                  ? t('library.areas.unselectAll', 'Unselect all')
                  : view.query.trim() === ''
                    ? t('library.areas.selectAll', 'Select all {{count}}', {
                        count: shownIds.length,
                      })
                    : t('library.areas.selectAllShown', 'Select all {{count}} shown', {
                        count: shownIds.length,
                      })
              }
            />
          </div>
          {shown.length <= GROUPED_FROM
            ? shown.map(row)
            : groups.map(({ group, members }) => {
                const ids = members.map((item) => item.device.id);

                return (
                  <CheckGroup
                    key={group}
                    label={text(DEVICE_GROUP_TITLES[group])}
                    summary={String(members.length)}
                    state={stateOf(ids, selected)}
                    checkLabel={text(DEVICE_GROUP_TITLES[group])}
                    onToggle={() => {
                      toggle(ids);
                    }}
                  >
                    {members.map(row)}
                  </CheckGroup>
                );
              })}
        </div>
      )}
    </>
  );
}

/**
 * The footer: a hint and Done, or what is ticked with Clear and "Put in a room".
 *
 * @param props - The view and the dialog's context.
 * @param props.view - The view.
 * @param props.context - The dialog's context.
 * @returns The footer.
 */
function LooseFooter(props: { readonly view: LooseView; readonly context: AreasDialogContext }) {
  const { t } = useTranslation();
  const { view, context } = props;
  const chosen = context.loose
    .filter((item) => view.selected.includes(item.device.id))
    .map((item) => item.device);

  if (chosen.length === 0) {
    return (
      <ModalActions
        start={
          context.loose.length === 0 ? undefined : (
            <p className="text-ui-sm text-foreground-muted">
              {t('library.areas.tickSeveral', 'Tick several to put them in the same room.')}
            </p>
          )
        }
      >
        <Button onClick={context.closeAll}>{t('library.areas.done', 'Done')}</Button>
      </ModalActions>
    );
  }

  const count = t('library.areas.devices', {
    count: chosen.length,
    defaultValue_one: '{{count}} device',
    defaultValue_other: '{{count}} devices',
  });

  return (
    <ModalActions
      start={
        <span className="flex items-center gap-2">
          <span className="text-ui font-medium text-foreground">
            {t('library.areas.selected', '{{count}} selected', { count: chosen.length })}
          </span>
          <Button
            variant="ghost"
            size="compact"
            onClick={() => {
              context.update('loose', (current) => ({ ...current, selected: [] }));
            }}
          >
            {t('library.areas.clear', 'Clear')}
          </Button>
        </span>
      }
    >
      <MoveButton
        heading={
          <Trans
            i18nKey="library.areas.putDeviceIn"
            defaults="Put <0>{{device}}</0> in"
            values={{ device: count }}
            components={[<b key="device" className="font-medium text-foreground" />]}
          />
        }
        value={null}
        hasNone={false}
        onPick={(areaId) => {
          const room = areaId === null ? undefined : context.areaOf(areaId);

          if (room !== undefined) {
            void moveDevices(context.queryClient, chosen, room, context.pulse).then((isDone) => {
              if (isDone) {
                context.update('loose', (current) => ({
                  ...current,
                  selected: current.selected.filter(
                    (id) => !chosen.some((device) => device.id === id),
                  ),
                }));
              }
            });
          }
        }}
      >
        {({ ref, onPress }) => (
          <Button ref={ref} onClick={onPress}>
            {t('library.areas.putInRoom', 'Put in a room')}
          </Button>
        )}
      </MoveButton>
    </ModalActions>
  );
}

/**
 * Lays the devices in no room out in the dialog.
 *
 * @param view - The view.
 * @param context - The dialog's context.
 * @returns The frame.
 */
export function looseFrame(view: LooseView, context: AreasDialogContext): AreasFrame {
  const { t } = context;
  const count = context.loose.length;

  return {
    key: 'loose',
    title: t('library.areas.withoutRoomTitle', 'Without a room'),
    description:
      count === 0
        ? t('library.areas.everyInRoom', 'Every device is in a room')
        : t('library.areas.toPut', {
            count,
            defaultValue_one: '{{count}} device to put in a room',
            defaultValue_other: '{{count}} devices to put in a room',
          }),
    lead: (
      <ModalMark tone="warning">
        <AppIcon id="inbox" size={21} />
      </ModalMark>
    ),
    body: <LooseBody view={view} context={context} />,
    footer: <LooseFooter view={view} context={context} />,
  };
}
