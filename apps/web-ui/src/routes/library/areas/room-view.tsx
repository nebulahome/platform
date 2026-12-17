/**
 * A room, the view its tile opens: its devices by kind - lights, climate, covers... - each with its
 * state and a button that puts it in another room (or in none), a search once there are more than
 * eight, a pencil to the room's form, and a way to the Devices page filtered on the room.
 */
import { Trans, useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';

import {
  AppIcon,
  Button,
  GroupLabel,
  IconButton,
  IconWell,
  ListRow,
  markMatch,
  matchesQuery,
  ModalActions,
  ModalMark,
  queryWords,
  SearchField,
} from '@nebulahome/ui';

import { text } from '@/i18n/messages';
import { DEVICE_GROUP_TITLES, DEVICE_GROUPS } from '@/lib/device-kind';
import { ROOM_ICON_FALLBACK, roomColorOf } from '@/lib/room-icons';
import type {
  AreasDialogContext,
  AreasFrame,
  AreasView,
} from '@/routes/library/areas/areas-dialogs';
import { AREA_MARK } from '@/routes/library/areas/floor-block';
import { MoveButton, moveDevices } from '@/routes/library/areas/move-devices';
import { editRoomForm } from '@/routes/library/areas/room-form-view';
import type { RoomDevice } from '@/routes/library/areas/use-room-summaries';
import { DeviceIcon } from '@/routes/library/device-icon';

/** A room, as its view stands. */
export type RoomView = {
  readonly kind: 'room';
  readonly roomId: string;

  /** What was typed in its search. */
  readonly query: string;

  /** The view Cancel goes back to. */
  readonly back?: AreasView;
};

/** More than this many devices, and the room can be searched. */
const SEARCHED_FROM = 8;

/**
 * A room's view.
 *
 * @param roomId - The room.
 * @returns The view.
 */
export function roomView(roomId: string): RoomView {
  return { kind: 'room', roomId, query: '' };
}

/**
 * One device of the room.
 *
 * @param props - The device, the search's words and the dialog's context.
 * @param props.item - The device.
 * @param props.words - The search's words.
 * @param props.roomId - The room it is in.
 * @param props.context - The dialog's context.
 * @returns The row.
 */
function DeviceLine(props: {
  readonly item: RoomDevice;
  readonly words: readonly string[];
  readonly roomId: string;
  readonly context: AreasDialogContext;
}) {
  const { t } = useTranslation();
  const { item, words, roomId, context } = props;
  const { device } = item;

  return (
    <ListRow
      look="lit"
      lead={
        <IconWell size={32}>
          <DeviceIcon
            icon={device.icon === null ? undefined : context.icons.get(device.icon)}
            device={device}
            size={16}
          />
        </IconWell>
      }
      title={markMatch(device.name, words, AREA_MARK)}
      meta={
        item.stateText === '' ? undefined : (
          <span className={item.isOn ? 'text-tag-amber' : undefined}>{item.stateText}</span>
        )
      }
      {...(context.canWrite
        ? {
            trailing: (
              <MoveButton
                heading={
                  <Trans
                    i18nKey="library.areas.putDeviceIn"
                    defaults="Put <0>{{device}}</0> in"
                    values={{ device: device.name }}
                    components={[<b key="device" className="font-medium text-foreground" />]}
                  />
                }
                value={roomId}
                hasNone
                onPick={(areaId) => {
                  if (areaId !== roomId) {
                    void moveDevices(
                      context.queryClient,
                      [device],
                      areaId === null ? null : (context.areaOf(areaId) ?? null),
                      context.pulse,
                    );
                  }
                }}
              >
                {({ ref, onPress }) => (
                  <IconButton
                    ref={ref}
                    label={t('library.areas.moveName', 'Move {{name}} to another room', {
                      name: device.name,
                    })}
                    title={t('library.areas.moveToRoom', 'Move to another room')}
                    className="size-8.5"
                    onClick={onPress}
                  >
                    <AppIcon id="arrow-right-left" size={15} />
                  </IconButton>
                )}
              </MoveButton>
            ),
          }
        : {})}
    />
  );
}

/**
 * The room's devices, by kind.
 *
 * @param props - The view and the dialog's context.
 * @param props.view - The room's view.
 * @param props.context - The dialog's context.
 * @returns The body.
 */
function RoomBody(props: { readonly view: RoomView; readonly context: AreasDialogContext }) {
  const { t } = useTranslation();
  const { view, context } = props;
  const summary = context.rooms.get(view.roomId);
  const devices = summary?.devices ?? [];
  const name = summary?.room.name ?? '';
  const isSearched = devices.length > SEARCHED_FROM;
  const query = isSearched ? view.query : '';
  const words = queryWords(query);
  const shown = devices.filter((item) => matchesQuery([item.device.name], query));
  const groups = DEVICE_GROUPS.flatMap((group) => {
    const members = shown
      .filter((item) => item.group === group)
      .sort((one, other) => one.device.name.localeCompare(other.device.name));

    return members.length === 0 ? [] : [{ group, members }];
  });

  if (devices.length === 0) {
    const icon = summary?.room.icon;

    return (
      <div className="flex flex-col items-center gap-1 px-4 pt-6.5 pb-7.5 text-center">
        <IconWell size={48} className="mb-2">
          <DeviceIcon
            icon={icon == null ? undefined : context.roomIcons.get(icon)}
            fallback={ROOM_ICON_FALLBACK}
            size={24}
          />
        </IconWell>
        <p className="text-title font-semibold">{t('library.areas.noDevices', 'No devices')}</p>
        <p className="text-ui text-balance text-foreground-muted">
          {t(
            'library.areas.putDeviceHere',
            'Put a device in {{room}} from its own dialog, or from the devices without a room.',
            { room: name },
          )}
        </p>
      </div>
    );
  }

  return (
    <>
      {isSearched ? (
        <SearchField
          look="box"
          isSticky
          value={view.query}
          placeholder={t('library.areas.searchRoom', 'Search {{room}}…', { room: name })}
          label={t('library.areas.searchRoomLabel', 'Search devices in {{room}}', { room: name })}
          onChange={(next) => {
            context.update('room', (current) => ({ ...current, query: next }));
          }}
        />
      ) : null}

      {groups.length === 0 ? (
        <p className="px-1.5 py-4.5 text-ui text-foreground-muted">
          {t('library.areas.noDeviceMatches', 'No device in {{room}} matches “{{query}}”.', {
            room: name,
            query: query.trim(),
          })}
        </p>
      ) : (
        <div className="flex flex-col">
          {groups.map(({ group, members }, index) => (
            <section
              key={group}
              aria-label={text(DEVICE_GROUP_TITLES[group])}
              className={index === 0 ? undefined : 'mt-3.5 border-t border-border pt-3.5'}
            >
              <GroupLabel tone="muted" className="mx-1.5 mb-1 flex gap-1.5">
                {text(DEVICE_GROUP_TITLES[group])}
                <span className="text-foreground-subtle tabular">{members.length}</span>
              </GroupLabel>
              {members.map((item) => (
                <DeviceLine
                  key={item.device.id}
                  item={item}
                  words={words}
                  roomId={view.roomId}
                  context={context}
                />
              ))}
            </section>
          ))}
        </div>
      )}
    </>
  );
}

/**
 * The footer's way to the Devices page.
 *
 * @param props - The room's key and how the dialog shuts.
 * @param props.areaKey - The room's key.
 * @param props.onDone - Shuts the dialog.
 * @returns The footer.
 */
function RoomFooter(props: { readonly areaKey: string; readonly onDone: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();

  return (
    <ModalActions
      start={
        <Button
          variant="ghost"
          onClick={() => {
            props.onDone();
            void navigate(`/devices?area=${encodeURIComponent(props.areaKey)}`);
          }}
        >
          {t('library.areas.openInDevices', 'Open in Devices')}
          <AppIcon id="arrow-up-right" size={15} />
        </Button>
      }
    >
      <Button onClick={props.onDone}>{t('library.areas.done', 'Done')}</Button>
    </ModalActions>
  );
}

/**
 * Lays the room out in the dialog.
 *
 * @param view - The room's view.
 * @param context - The dialog's context.
 * @returns The frame.
 */
export function roomFrame(view: RoomView, context: AreasDialogContext): AreasFrame {
  const { t } = context;
  const summary = context.rooms.get(view.roomId);
  const room = summary?.room ?? context.areaOf(view.roomId);
  const name = room?.name ?? '';
  const color = room === undefined ? null : roomColorOf(room);
  const floor = room?.parentId == null ? undefined : context.areaOf(room.parentId);
  const count = summary?.devices.length ?? 0;
  const devicesText = t('library.areas.devices', {
    count,
    defaultValue_one: '{{count}} device',
    defaultValue_other: '{{count}} devices',
  });
  const onCount = summary?.onCount ?? 0;

  return {
    key: `room:${view.roomId}`,
    title: name,
    description: [
      floor?.name,
      devicesText,
      onCount === 0 ? undefined : t('library.areas.onCount', '{{count}} on', { count: onCount }),
    ]
      .filter((part) => part !== undefined)
      .join(' · '),
    lead: (
      <ModalMark {...(color === null ? {} : { tagColor: color })}>
        <DeviceIcon
          icon={room?.icon == null ? undefined : context.roomIcons.get(room.icon)}
          fallback={ROOM_ICON_FALLBACK}
          size={21}
        />
      </ModalMark>
    ),
    ...(context.canWrite && room !== undefined
      ? {
          trail: (
            <IconButton
              label={t('library.areas.editName', 'Edit {{name}}', { name })}
              title={t('library.areas.edit', 'Edit')}
              onClick={() => {
                context.go(editRoomForm(room, view));
              }}
            >
              <AppIcon id="pencil" size={15} />
            </IconButton>
          ),
        }
      : {}),
    body: <RoomBody view={view} context={context} />,
    footer: <RoomFooter areaKey={room?.key ?? ''} onDone={context.closeAll} />,
  };
}
