/**
 * A tag's contents, the view its tile opens: what it is on, room by room - the devices, then the
 * entities - with a search once there are more than eight, and a way to take the tag off each
 * thing. Taking it off is at once, with Undo in the toast.
 */
import { useQueryClient } from '@tanstack/react-query';
import { Trans, useTranslation } from 'react-i18next';

import type { TagView } from '@nebulahome/contracts';
import {
  AppIcon,
  Button,
  Callout,
  CheckGroup,
  GroupLabel,
  IconButton,
  IconWell,
  ListRow,
  markMatch,
  matchesQuery,
  ModalActions,
  ModalMark,
  playMotion,
  queryWords,
  SearchField,
  toast,
} from '@nebulahome/ui';

import { listFormat } from '@/i18n/formatters';
import { toMessage } from '@/lib/error-message';
import { retag } from '@/routes/library/tags/retag';
import { editTagForm } from '@/routes/library/tags/tag-form-view';
import { tagPickView } from '@/routes/library/tags/tag-pick-view';
import { TAG_MARK, TagGlyph, ThingGlyph } from '@/routes/library/tags/tag-tile';
import type { TagsDialogContext, TagsFrame, TagsView } from '@/routes/library/tags/tags-dialogs';
import {
  carriersOf,
  describeTag,
  rolesCarrying,
  type TagRoom,
  type TagThing,
} from '@/routes/library/tags/use-tag-carriers';

/** A tag's contents, as they stand. */
export type TagContentsView = {
  readonly kind: 'contents';
  readonly tagId: string;

  /** What was typed in its search. */
  readonly query: string;

  /** The rooms folded shut, by key (the area's id, or "" for no room). */
  readonly shut: readonly string[];

  /** The view Cancel goes back to. */
  readonly back?: TagsView;
};

/** More than this many things, and the contents can be searched. */
const SEARCHED_FROM = 8;

/** The curve a row leaves on. */
const EASE = 'cubic-bezier(0.16, 1, 0.3, 1)';

/**
 * The contents of a tag.
 *
 * @param tag - The tag.
 * @returns The view.
 */
export function tagContentsView(tag: TagView): TagContentsView {
  return { kind: 'contents', tagId: tag.id, query: '', shut: [] };
}

/**
 * A section's key.
 *
 * @param room - The room.
 * @returns Its id, or "" for "No room".
 */
function roomKeyOf(room: TagRoom): string {
  return room.id ?? '';
}

/**
 * One thing the tag is on, with the button that takes it off.
 *
 * @param props - The thing, the tag, the search and the dialog's context.
 * @param props.thing - The device or the entity.
 * @param props.tag - The tag.
 * @param props.words - The search's words.
 * @param props.context - The dialog's context.
 * @returns The row.
 */
function ContentsRow(props: {
  readonly thing: TagThing;
  readonly tag: TagView;
  readonly words: readonly string[];
  readonly context: TagsDialogContext;
}) {
  const { t } = useTranslation();

  const { thing, tag, words, context } = props;
  const queryClient = useQueryClient();
  const isEntity = thing.kind === 'entity';

  /**
   * Takes the tag off: the row fades out, then the thing is sent without it.
   *
   * @param row - The row, to fade.
   */
  const takeOff = async (row: HTMLElement | null): Promise<void> => {
    const leaving =
      row === null
        ? null
        : playMotion(row, [{ opacity: 1 }, { opacity: 0, transform: 'translateX(8px)' }], {
            duration: 160,
            easing: EASE,
            fill: 'forwards',
          });

    await leaving?.finished.catch(() => undefined);

    try {
      await retag(queryClient, [
        { kind: thing.kind, id: thing.id, tagIds: thing.tagIds.filter((id) => id !== tag.id) },
      ]);
      toast.success({
        title: t('library.tags.tookOff', 'Took {{tag}} off {{name}}', {
          tag: tag.name,
          name: thing.label,
        }),
        action: {
          label: t('library.tags.undo', 'Undo'),

          /** Puts the tag back on. */
          onSelect: () => {
            void retag(queryClient, [{ kind: thing.kind, id: thing.id, tagIds: thing.tagIds }]);
          },
        },
      });
    } catch (error) {
      leaving?.cancel();
      toast.error({
        title: t('library.tags.couldNotTakeOff', 'Could not take {{tag}} off {{name}}', {
          tag: tag.name,
          name: thing.label,
        }),
        message: toMessage(error),
      });
    }
  };

  return (
    <div data-tag-row="">
      <ListRow
        look="lit"
        lead={
          <IconWell size={isEntity ? 28 : 32} {...(isEntity ? { shape: 'round' as const } : {})}>
            <ThingGlyph thing={thing} icons={context.icons} size={isEntity ? 14 : 16} />
          </IconWell>
        }
        title={
          // An entity's address shows on hover.
          <span {...(isEntity ? { title: thing.id } : {})}>
            {markMatch(thing.name, words, TAG_MARK)}
          </span>
        }
        subtitle={markMatch(thing.subtitle, words, TAG_MARK)}
        {...(thing.canWrite
          ? {
              trailing: (
                <IconButton
                  label={t('library.tags.takeOff', 'Take {{tag}} off {{name}}', {
                    tag: tag.name,
                    name: thing.label,
                  })}
                  title={t('library.tags.takeTheTagOff', 'Take the tag off')}
                  className="size-7.5 opacity-0 transition-opacity duration-140 group-hover/row:opacity-100 focus-visible:opacity-100 max-sm:opacity-100 [@media(hover:none)]:opacity-100"
                  onClick={(event) => {
                    void takeOff(event.currentTarget.closest('[data-tag-row]'));
                  }}
                >
                  <AppIcon id="x" size={15} />
                </IconButton>
              ),
            }
          : {})}
      />
    </div>
  );
}

/**
 * What the tag is on, room by room.
 *
 * @param props - The view, the tag and the dialog's context.
 * @param props.view - The contents.
 * @param props.tag - The tag.
 * @param props.context - The dialog's context.
 * @returns The body.
 */
function TagContentsBody(props: {
  readonly view: TagContentsView;
  readonly tag: TagView;
  readonly context: TagsDialogContext;
}) {
  const { t } = useTranslation();

  const { view, tag, context } = props;
  const carriers = carriersOf(tag, context.house);
  const roles = rolesCarrying(tag, context.roles);
  const isSearched = carriers.total > SEARCHED_FROM;
  const query = isSearched ? view.query : '';
  const words = queryWords(query);
  const roomNames = new Map(context.house.rooms.map((room) => [room.id, room.name]));

  const devices = carriers.devices.filter((device) =>
    matchesQuery([device.name, device.subtitle, roomNames.get(device.roomId)], query),
  );
  const entities = carriers.entities.filter((entity) =>
    matchesQuery([entity.name, entity.id, entity.subtitle], query),
  );
  const sections = context.house.rooms.flatMap((room) => {
    const inRoom = {
      room,
      devices: devices.filter((device) => device.roomId === room.id),
      entities: entities.filter((entity) => entity.roomId === room.id),
    };

    return inRoom.devices.length + inRoom.entities.length === 0 ? [] : [inRoom];
  });

  const roleNote =
    roles.length === 0 ? null : (
      <Callout
        tone="info"
        icon="key-round"
        title={
          <Trans
            i18nKey="library.tags.roleNote"
            defaults="People with the role <0>{{role}}</0> can use only what carries this tag."
            values={{
              role: listFormat({ type: 'conjunction' }).format(roles.map((role) => role.name)),
            }}
            components={[<b key="role" className="font-medium text-foreground" />]}
          />
        }
      />
    );

  if (carriers.total === 0) {
    return (
      <>
        <div className="flex flex-col items-center gap-1 px-4 pt-6.5 pb-7.5 text-center">
          <IconWell size={48} className="mb-2">
            <TagGlyph icon={tag.icon} icons={context.tagIcons} size={24} />
          </IconWell>
          <p className="text-title font-semibold">
            {t('library.tags.nothingOnIt', 'No devices or entities')}
          </p>
          <p className="text-ui text-foreground-muted">
            {t('library.tags.notOnAnything', "{{name}} isn't on anything yet.", {
              name: tag.name,
            })}
          </p>
        </div>
        {roleNote}
      </>
    );
  }

  return (
    <>
      {isSearched ? (
        <SearchField
          look="box"
          isSticky
          value={view.query}
          placeholder={t('library.tags.searchIn', 'Search in {{name}}…', { name: tag.name })}
          label={t('library.tags.searchInLabel', 'Search in {{name}}', { name: tag.name })}
          onChange={(next) => {
            context.update('contents', (current) => ({ ...current, query: next }));
          }}
        />
      ) : null}

      {sections.length === 0 ? (
        <p className="px-1.5 py-4.5 text-ui text-foreground-muted">
          {t('library.tags.nothingInMatches', 'Nothing in {{name}} matches “{{query}}”.', {
            name: tag.name,
            query: query.trim(),
          })}
        </p>
      ) : (
        <div className="flex flex-col">
          {sections.map(({ room, devices: roomDevices, entities: roomEntities }) => {
            const key = roomKeyOf(room);
            const hasBoth = roomDevices.length > 0 && roomEntities.length > 0;

            return (
              <CheckGroup
                key={key}
                label={room.name}
                {...(room.floor === null ? {} : { note: room.floor })}
                summary={describeTag({
                  deviceCount: roomDevices.length,
                  entityCount: roomEntities.length,
                })}
                // A search opens every room.
                isOpen={query.trim() !== '' || !view.shut.includes(key)}
                onOpenChange={(isOpen) => {
                  context.update('contents', (current) => ({
                    ...current,
                    shut: isOpen
                      ? current.shut.filter((each) => each !== key)
                      : [...current.shut, key],
                  }));
                }}
              >
                <div className="flex flex-col gap-0.5 pb-1.5">
                  {hasBoth ? (
                    <GroupLabel tone="muted" className="mx-1.5 mt-0.5 mb-1.5">
                      {t('library.tags.devicesCaption', 'Devices')}
                    </GroupLabel>
                  ) : null}
                  {roomDevices.map((device) => (
                    <ContentsRow
                      key={device.id}
                      thing={device}
                      tag={tag}
                      words={words}
                      context={context}
                    />
                  ))}
                  {roomEntities.length === 0 ? null : (
                    <GroupLabel
                      tone="muted"
                      className={hasBoth ? 'mx-1.5 mt-2.5 mb-1.5' : 'mx-1.5 mt-0.5 mb-1.5'}
                    >
                      {t('library.tags.entitiesCaption', 'Entities')}
                    </GroupLabel>
                  )}
                  {roomEntities.map((entity) => (
                    <ContentsRow
                      key={entity.id}
                      thing={entity}
                      tag={tag}
                      words={words}
                      context={context}
                    />
                  ))}
                </div>
              </CheckGroup>
            );
          })}
        </div>
      )}

      {roleNote}
    </>
  );
}

/**
 * Lays the contents out in the dialog.
 *
 * @param view - The contents.
 * @param tag - The tag.
 * @param context - The dialog's context.
 * @returns The frame.
 */
export function tagContentsFrame(
  view: TagContentsView,
  tag: TagView,
  context: TagsDialogContext,
): TagsFrame {
  const { t } = context;
  const carriers = carriersOf(tag, context.house);
  const rooms = new Set(
    [...carriers.devices, ...carriers.entities].flatMap((thing) =>
      thing.roomId === null ? [] : [thing.roomId],
    ),
  ).size;
  const roomCount = t('library.tags.rooms', {
    count: rooms,
    defaultValue_one: '{{count}} room',
    defaultValue_other: '{{count}} rooms',
  });

  return {
    key: `contents:${tag.id}`,
    title: tag.name,
    description: carriers.total === 0 ? describeTag(tag) : `${describeTag(tag)} · ${roomCount}`,
    lead: (
      <ModalMark tagColor={tag.color}>
        <TagGlyph icon={tag.icon} icons={context.tagIcons} size={21} />
      </ModalMark>
    ),
    ...(context.canWrite
      ? {
          trail: (
            <IconButton
              label={t('library.tags.editTag', 'Edit {{name}}', { name: tag.name })}
              title={t('library.tags.edit', 'Edit')}
              onClick={() => {
                context.go(editTagForm(tag, view));
              }}
            >
              <AppIcon id="pencil" size={15} />
            </IconButton>
          ),
        }
      : {}),
    size: 'large',
    body: <TagContentsBody view={view} tag={tag} context={context} />,
    ...(context.canWrite
      ? {
          footer: (
            <ModalActions>
              <Button
                onClick={() => {
                  context.go(tagPickView(tag, context.house, { back: view }));
                }}
              >
                <AppIcon id="plus" size={15} />
                {t('library.tags.add', 'Add')}
              </Button>
            </ModalActions>
          ),
        }
      : {}),
  };
}
