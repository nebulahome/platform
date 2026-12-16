/**
 * "What {tag} groups": every device of the house room by room, each with its entities under it, to
 * tick what carries the tag. A room's tick takes all its shown devices at once; a device and its
 * entities are ticked apart (TD7). Nothing is sent until Save, which sends only what changed and
 * offers Undo; Cancel, the close button and the backdrop drop the ticks.
 */
import { useEffect, useRef } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import type { TagView } from '@nebulahome/contracts';
import {
  AppIcon,
  Badge,
  Button,
  CheckGroup,
  CheckRow,
  cn,
  Collapse,
  IconButton,
  IconWell,
  markMatch,
  matchesQuery,
  ModalActions,
  ModalMark,
  queryWords,
  SearchField,
  toast,
} from '@nebulahome/ui';

import { toMessage } from '@/lib/error-message';
import { retag, type Retag } from '@/routes/library/tags/retag';
import { TAG_MARK, TagGlyph, ThingGlyph } from '@/routes/library/tags/tag-tile';
import type { TagsDialogContext, TagsFrame, TagsView } from '@/routes/library/tags/tags-dialogs';
import {
  carriersOf,
  describeTag,
  type TagHouse,
  type TagThing,
} from '@/routes/library/tags/use-tag-carriers';

/** The ticks, as they stand. */
export type TagPickView = {
  readonly kind: 'pick';
  readonly tagId: string;

  /** Just made: "Tag made.", and Skip for Cancel. */
  readonly fresh: boolean;

  /** The devices and the entities ticked now. */
  readonly devices: readonly string[];
  readonly entities: readonly string[];

  /** The devices and the entities that carried the tag when the view opened. */
  readonly savedDevices: readonly string[];
  readonly savedEntities: readonly string[];

  /** The rooms open, by key ("" for no room), and the devices whose entities are shown. */
  readonly openRooms: readonly string[];
  readonly openDevices: readonly string[];

  /** What was typed in the search. */
  readonly query: string;
  readonly isBusy: boolean;

  /** The view Cancel goes back to. */
  readonly back?: TagsView;
};

/** Below this width the dialog is a sheet, and the keyboard is not raised for it. */
const PHONE_QUERY = '(max-width: 639.98px)';

/**
 * The ticks of a tag, as it stands.
 *
 * @param tag - The tag.
 * @param house - The house.
 * @param options - How it opened.
 * @param options.fresh - The tag was just made.
 * @param options.back - The view Cancel goes back to.
 * @returns The view.
 */
export function tagPickView(
  tag: TagView,
  house: TagHouse,
  options: { readonly fresh?: boolean; readonly back?: TagsView } = {},
): TagPickView {
  const carriers = carriersOf(tag, house);
  const devices = carriers.devices.map((device) => device.id);
  const entities = carriers.entities.map((entity) => entity.id);
  const deviceRooms = new Map(house.devices.map((device) => [device.id, device.roomId]));
  const openDevices = [...new Set(carriers.entities.flatMap((entity) => entity.deviceId ?? []))];
  const openRooms = [
    ...new Set([...devices, ...openDevices].map((deviceId) => deviceRooms.get(deviceId) ?? '')),
  ];

  return {
    kind: 'pick',
    tagId: tag.id,
    fresh: options.fresh ?? false,
    devices,
    entities,
    savedDevices: devices,
    savedEntities: entities,
    openRooms,
    openDevices,
    query: '',
    isBusy: false,
    ...(options.back === undefined ? {} : { back: options.back }),
  };
}

/**
 * Adds an id, or takes it away.
 *
 * @param list - The ids.
 * @param id - The id.
 * @param isIn - Whether it is to be in.
 * @returns The ids.
 */
function toggled(list: readonly string[], id: string, isIn: boolean): readonly string[] {
  const without = list.filter((each) => each !== id);

  return isIn ? [...without, id] : without;
}

/**
 * What a pick would change, each thing with the tags it would carry.
 *
 * @param view - The ticks.
 * @param tag - The tag.
 * @param house - The house.
 * @returns The changes, and what each thing carried before.
 */
export function pickChanges(
  view: TagPickView,
  tag: Pick<TagView, 'id'>,
  house: TagHouse,
): {
  readonly changes: Retag[];
  readonly before: Retag[];
  readonly added: number;
  readonly removed: number;
} {
  const changes: Retag[] = [];
  const before: Retag[] = [];
  let added = 0;
  let removed = 0;

  /**
   * Notes one thing, when its tick differs from what it carried.
   *
   * @param thing - The device or the entity.
   * @param isTicked - Whether it is ticked now.
   * @param wasTicked - Whether it carried the tag.
   */
  const note = (thing: TagThing, isTicked: boolean, wasTicked: boolean): void => {
    if (isTicked === wasTicked) {
      return;
    }

    const without = thing.tagIds.filter((id) => id !== tag.id);

    changes.push({
      kind: thing.kind,
      id: thing.id,
      tagIds: isTicked ? [...without, tag.id] : without,
    });
    before.push({ kind: thing.kind, id: thing.id, tagIds: thing.tagIds });

    if (isTicked) {
      added += 1;
    } else {
      removed += 1;
    }
  };

  for (const device of house.devices) {
    note(device, view.devices.includes(device.id), view.savedDevices.includes(device.id));
  }

  for (const entity of house.entities) {
    note(entity, view.entities.includes(entity.id), view.savedEntities.includes(entity.id));
  }

  return { changes, before, added, removed };
}

/**
 * "Added" or "Removed", when a tick differs from what was saved.
 *
 * @param props - Whether it is ticked, and was.
 * @param props.isTicked - Ticked now.
 * @param props.wasTicked - Carried the tag.
 * @returns The badge, or nothing.
 */
function ChangeBadge(props: { readonly isTicked: boolean; readonly wasTicked: boolean }) {
  const { t } = useTranslation();

  const { isTicked, wasTicked } = props;

  if (isTicked === wasTicked) {
    return null;
  }

  return isTicked ? (
    <Badge tone="success" size="small">
      {t('library.tags.added', 'Added')}
    </Badge>
  ) : (
    <Badge tone="danger" size="small">
      {t('library.tags.removed', 'Removed')}
    </Badge>
  );
}

/**
 * The rooms, their devices and those devices' entities, to tick.
 *
 * @param props - The view and the dialog's context.
 * @param props.view - The ticks.
 * @param props.context - The dialog's context.
 * @returns The body.
 */
function TagPickBody(props: { readonly view: TagPickView; readonly context: TagsDialogContext }) {
  const { t } = useTranslation();

  const { view, context } = props;
  const { house } = context;
  const search = useRef<HTMLDivElement>(null);
  const query = view.query;
  const isSearching = query.trim() !== '';
  const words = queryWords(query);

  // The search has the keys once the dialog is open - on a desktop, where it raises no keyboard.
  useEffect(() => {
    if (globalThis.matchMedia(PHONE_QUERY).matches) {
      return undefined;
    }

    const timer = globalThis.setTimeout(() => {
      search.current?.querySelector('input')?.focus();
    });

    return () => {
      globalThis.clearTimeout(timer);
    };
  }, []);

  /**
   * Changes the ticks.
   *
   * @param change - From the view as it is to the view as it becomes.
   */
  const update = (change: (current: TagPickView) => TagPickView): void => {
    context.update('pick', change);
  };

  const sections = house.rooms.flatMap((room) => {
    const rows = house.devices
      .filter((device) => device.roomId === room.id)
      .flatMap((device) => {
        const all = house.entitiesOf.get(device.id) ?? [];
        const isWhole = matchesQuery([device.name, device.subtitle, room.name], query);
        const entities = isWhole
          ? all
          : all.filter((entity) => matchesQuery([entity.name, entity.id, device.name], query));

        return !isWhole && entities.length === 0
          ? []
          : [
              {
                device,
                all,
                entities,
                // A search that finds only some entities shows them, with their device open.
                isOpen: view.openDevices.includes(device.id) || (isSearching && !isWhole),
              },
            ];
      });

    return rows.length === 0 ? [] : [{ room, rows }];
  });

  return (
    <>
      <div ref={search} className="contents">
        <SearchField
          look="box"
          isSticky
          value={query}
          placeholder={t('library.tags.searchHouse', 'Search devices, entities, rooms…')}
          label={t('library.tags.searchHouseLabel', 'Search devices and entities')}
          onChange={(next) => {
            update((current) => ({ ...current, query: next }));
          }}
        />
      </div>

      {sections.length === 0 ? (
        <p className="px-1.5 py-4.5 text-ui text-foreground-muted">
          {t('library.tags.nothingMatches', 'Nothing matches “{{query}}”.', {
            query: query.trim(),
          })}
        </p>
      ) : (
        <div className="flex flex-col">
          {sections.map(({ room, rows }) => {
            const key = room.id ?? '';
            const shown = rows.map((row) => row.device.id);
            const ticked = shown.filter((id) => view.devices.includes(id)).length;
            const tickedEntities = rows
              .flatMap((row) => row.all)
              .filter((entity) => view.entities.includes(entity.id)).length;
            const devicesPart =
              ticked === 0
                ? t('library.tags.devices', {
                    count: shown.length,
                    defaultValue_one: '{{count}} device',
                    defaultValue_other: '{{count}} devices',
                  })
                : t('library.tags.devicesTicked', {
                    count: shown.length,
                    ticked,
                    defaultValue_one: '{{ticked}} of {{count}} device',
                    defaultValue_other: '{{ticked}} of {{count}} devices',
                  });
            const entitiesPart =
              tickedEntities === 0
                ? ''
                : ` · ${t('library.tags.entities', {
                    count: tickedEntities,
                    defaultValue_one: '{{count}} entity',
                    defaultValue_other: '{{count}} entities',
                  })}`;

            return (
              <CheckGroup
                key={key}
                label={room.name}
                {...(room.floor === null ? {} : { note: room.floor })}
                summary={`${devicesPart}${entitiesPart}`}
                isSummaryLit={ticked > 0 || tickedEntities > 0}
                state={ticked === 0 ? false : ticked === shown.length ? true : 'mixed'}
                checkLabel={t('library.tags.everyDeviceIn', 'Every device in {{room}}', {
                  room: room.name,
                })}
                onToggle={() => {
                  const isAll = ticked === shown.length;

                  update((current) => ({
                    ...current,
                    devices: isAll
                      ? current.devices.filter((id) => !shown.includes(id))
                      : [...new Set([...current.devices, ...shown])],
                  }));
                }}
                isOpen={isSearching || view.openRooms.includes(key)}
                onOpenChange={(isOpen) => {
                  update((current) => ({
                    ...current,
                    openRooms: toggled(current.openRooms, key, isOpen),
                  }));
                }}
              >
                <div className="flex flex-col gap-0.5 pb-1">
                  {rows.map(({ device, all, entities, isOpen }) => {
                    const isTicked = view.devices.includes(device.id);
                    const entityTicks = all.filter((entity) =>
                      view.entities.includes(entity.id),
                    ).length;
                    const entityWords = t('library.tags.entities', {
                      count: all.length,
                      defaultValue_one: '{{count}} entity',
                      defaultValue_other: '{{count}} entities',
                    });

                    return (
                      <div key={device.id}>
                        <CheckRow
                          state={isTicked}
                          onToggle={() => {
                            update((current) => ({
                              ...current,
                              devices: toggled(current.devices, device.id, !isTicked),
                            }));
                          }}
                          label={device.name}
                          lead={
                            <IconWell size={32}>
                              <ThingGlyph thing={device} icons={context.icons} size={16} />
                            </IconWell>
                          }
                          title={markMatch(device.name, words, TAG_MARK)}
                          subtitle={
                            <>
                              {markMatch(device.subtitle, words, TAG_MARK)}
                              {entityTicks === 0 ? null : (
                                <>
                                  {' · '}
                                  <span className="text-primary">
                                    {t('library.tags.entitiesOf', '{{ticked}} of {{entities}}', {
                                      ticked: entityTicks,
                                      entities: entityWords,
                                    })}
                                  </span>
                                </>
                              )}
                            </>
                          }
                          badge={
                            <ChangeBadge
                              isTicked={isTicked}
                              wasTicked={view.savedDevices.includes(device.id)}
                            />
                          }
                          {...(all.length === 0
                            ? {}
                            : {
                                trailing: (
                                  <IconButton
                                    aria-expanded={isOpen}
                                    label={
                                      isOpen
                                        ? t(
                                            'library.tags.hideEntities',
                                            'Hide the {{entities}} of {{device}}',
                                            {
                                              entities: entityWords,
                                              device: device.name,
                                            },
                                          )
                                        : t(
                                            'library.tags.showEntities',
                                            'Show the {{entities}} of {{device}}',
                                            {
                                              entities: entityWords,
                                              device: device.name,
                                            },
                                          )
                                    }
                                    title={
                                      isOpen
                                        ? t('library.tags.hideIts', 'Hide its {{entities}}', {
                                            entities: entityWords,
                                          })
                                        : t('library.tags.showIts', 'Show its {{entities}}', {
                                            entities: entityWords,
                                          })
                                    }
                                    className="size-8"
                                    onClick={() => {
                                      update((current) => ({
                                        ...current,
                                        openDevices: toggled(
                                          current.openDevices,
                                          device.id,
                                          !isOpen,
                                        ),
                                      }));
                                    }}
                                  >
                                    <AppIcon
                                      id="chevron-down"
                                      size={16}
                                      className={cn(
                                        'transition-transform duration-240 ease-[cubic-bezier(0.16,1,0.3,1)]',
                                        isOpen && 'rotate-180',
                                      )}
                                    />
                                  </IconButton>
                                ),
                              })}
                        />
                        {all.length === 0 ? null : (
                          <Collapse isOpen={isOpen} pace="calm" isAlwaysRendered>
                            <div className="mb-1.5 ml-4.25 flex flex-col gap-0.5 border-l border-border-strong pl-4.25 max-sm:ml-5.5">
                              {entities.map((entity) => {
                                const isEntityTicked = view.entities.includes(entity.id);

                                return (
                                  <CheckRow
                                    key={entity.id}
                                    state={isEntityTicked}
                                    onToggle={() => {
                                      update((current) => ({
                                        ...current,
                                        entities: toggled(
                                          current.entities,
                                          entity.id,
                                          !isEntityTicked,
                                        ),
                                      }));
                                    }}
                                    label={entity.label}
                                    lead={
                                      <IconWell size={28} shape="round">
                                        <ThingGlyph
                                          thing={entity}
                                          icons={context.icons}
                                          size={14}
                                        />
                                      </IconWell>
                                    }
                                    title={markMatch(entity.name, words, TAG_MARK)}
                                    subtitle={
                                      <span className="font-mono text-mono-caption text-foreground-subtle">
                                        {markMatch(entity.id, words, TAG_MARK)}
                                      </span>
                                    }
                                    badge={
                                      <ChangeBadge
                                        isTicked={isEntityTicked}
                                        wasTicked={view.savedEntities.includes(entity.id)}
                                      />
                                    }
                                  />
                                );
                              })}
                            </div>
                          </Collapse>
                        )}
                      </div>
                    );
                  })}
                </div>
              </CheckGroup>
            );
          })}
        </div>
      )}
    </>
  );
}

/**
 * Lays the ticks out in the dialog.
 *
 * @param view - The ticks.
 * @param tag - The tag.
 * @param context - The dialog's context.
 * @returns The frame.
 */
export function tagPickFrame(
  view: TagPickView,
  tag: TagView,
  context: TagsDialogContext,
): TagsFrame {
  const { t } = context;
  const { changes, before, added, removed } = pickChanges(view, tag, context.house);
  const ticked = describeTag({
    deviceCount: view.devices.length,
    entityCount: view.entities.length,
  });
  const state =
    view.devices.length + view.entities.length === 0
      ? t('library.tags.nothingTicked', 'Nothing ticked yet')
      : t('library.tags.ticked', 'Ticked: {{counts}}', { counts: ticked });

  /** Sends what changed, then goes back, with Undo in the toast. */
  const save = async (): Promise<void> => {
    context.update('pick', (current) => ({ ...current, isBusy: true }));

    try {
      await retag(context.queryClient, changes);
      context.pulse(tag.id);
      context.cancel();

      const parts = [
        added === 0 ? null : t('library.tags.addedCount', '{{count}} added', { count: added }),
        removed === 0
          ? null
          : t('library.tags.takenOffCount', '{{count}} taken off', { count: removed }),
      ].filter((part) => part !== null);

      toast.success({
        title: t('library.tags.pickSaved', '{{tag}}: {{changes}}', {
          tag: tag.name,
          changes: parts.join(', '),
        }),
        action: {
          label: t('library.tags.undo', 'Undo'),

          /** Puts back what each changed thing carried. */
          onSelect: () => {
            void retag(context.queryClient, before);
          },
        },
      });
    } catch (error) {
      context.update('pick', (current) => ({ ...current, isBusy: false }));
      toast.error({
        title: t('library.tags.couldNotSave', 'Could not save {{tag}}', { tag: tag.name }),
        message: toMessage(error),
      });
    }
  };

  const summary = [
    added === 0 ? null : (
      <Trans
        key="added"
        i18nKey="library.tags.toAdd"
        defaults="<0>{{count}}</0> to add"
        values={{ count: added }}
        components={[<b key="count" className="font-medium text-foreground" />]}
      />
    ),
    removed === 0 ? null : (
      <Trans
        key="removed"
        i18nKey="library.tags.toTakeOff"
        defaults="<0>{{count}}</0> to take off"
        values={{ count: removed }}
        components={[<b key="count" className="font-medium text-foreground" />]}
      />
    ),
  ].filter((part) => part !== null);

  return {
    key: `pick:${tag.id}`,
    title: t('library.tags.whatGroups', 'What {{name}} groups', { name: tag.name }),
    description: view.fresh ? `${t('library.tags.tagMade', 'Tag made.')} ${state}` : state,
    lead: (
      <ModalMark tagColor={tag.color}>
        <TagGlyph icon={tag.icon} icons={context.tagIcons} size={21} />
      </ModalMark>
    ),
    size: 'large',
    height: 'tall',
    body: <TagPickBody view={view} context={context} />,
    footer: (
      <ModalActions
        start={
          <span className="text-ui text-foreground-muted">
            {summary.map((part, index) => (
              <span key={part.key}>
                {index === 0 ? null : ' · '}
                {part}
              </span>
            ))}
          </span>
        }
      >
        <Button variant="ghost" disabled={view.isBusy} onClick={context.cancel}>
          {view.fresh ? t('library.tags.skip', 'Skip') : t('common.cancel', 'Cancel')}
        </Button>
        <Button
          disabled={changes.length === 0}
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
