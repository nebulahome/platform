/**
 * The Room, Floor, and Tag tabs of {@link TargetPicker}.
 *
 * Each row counts the enabled, visible, accepted entities inside that group, disables groups with
 * zero matching entities, and expands a chip strip under the currently chosen group showing what it
 * covers.
 */
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { membersOf, type EntityView, type TargetChoice } from '@nebulahome/contracts';
import { AppIcon, cn, GroupLabel, IconWell, matchesQuery } from '@nebulahome/ui';

import { collator } from '@/i18n/formatters';
import { buildAreaTree } from '@/lib/area-tree';
import { ROOM_ICON_FALLBACK, roomColorOf } from '@/lib/room-icons';
import { byTagName, TAG_ICON_FALLBACK } from '@/lib/tag-icons';
import { capabilityStateOf } from '@/library/entity-control';
import { entityKindOf } from '@/library/entity-kind';
import { isActiveState } from '@/library/history-series';
import { DeviceIcon } from '@/routes/library/device-icon';
import { EntityTile } from '@/routes/library/entity-tile';
import type { PickKind } from '@/routes/library/targets/pick';
import { moveBetweenRows } from '@/routes/library/targets/target-picker-entities';
import { countWords } from '@/routes/library/targets/target-words';
import type { TargetDirectory } from '@/routes/library/targets/use-target-directory';

/** Maximum number of covered-entity chips drawn under a chosen group row. */
const MAX_COVER_CHIPS = 4;

/** Props for {@link TargetPickerGroups}. */
export type TargetPickerGroupsProps = {
  /** Active group tab. */
  readonly tab: 'room' | 'floor' | 'tag';

  /** Allowed target kinds (controls whether Whole house and floors appear on the Floor tab). */
  readonly pick: readonly PickKind[];

  /** Target directory containing areas, tags, entities, icons, live readings, and house snapshot. */
  readonly directory: TargetDirectory;

  /** Optional entity filter; counts and covered chips reflect only accepted entities. */
  readonly accept?: ((entity: EntityView) => boolean) | undefined;

  /** Search query. */
  readonly query: string;

  /** Currently chosen target, if any. */
  readonly choice: TargetChoice | null;

  /** Called when a group row is pressed. */
  readonly onChoose: (choice: TargetChoice) => void;
};

/**
 * Renders the chip strip under a chosen group row showing up to 4 covered entities plus `+N`.
 *
 * @param props - Covers strip properties.
 * @param props.members - Accepted entities in the group.
 * @param props.directory - Icons and live readings.
 * @param props.indentClass - Horizontal indent aligning chips with the row label.
 * @param props.moreLabel - Label for the overflow chip.
 * @returns The covers row.
 */
function CoversStrip(props: {
  readonly members: readonly EntityView[];
  readonly directory: TargetDirectory;
  readonly indentClass: string;
  readonly moreLabel: string;
}) {
  const { members, directory, indentClass, moreLabel } = props;

  if (members.length === 0) {
    return null;
  }

  const shown = members.slice(0, MAX_COVER_CHIPS);

  return (
    <div
      className={cn(
        'flex animate-rise flex-wrap items-center gap-1.5 pt-1.5 pr-2.5 pb-3',
        indentClass,
      )}
    >
      {shown.map((entity) => {
        const live = directory.readings[entity.entityId];

        return (
          <span
            key={entity.entityId}
            className="flex h-6.5 items-center gap-1.5 rounded-pill border border-border bg-surface-raised pr-2.5 pl-1 text-[12.5px] text-foreground-muted"
          >
            <EntityTile
              size="tiny"
              icon={entity.icon === null ? undefined : directory.icons.get(entity.icon)}
              kind={entityKindOf(entity)}
              isActive={isActiveState(capabilityStateOf(entity, live))}
              isAvailable={live?.isAvailable ?? entity.isAvailable}
            />
            <span className="max-w-40 truncate">{entity.name}</span>
          </span>
        );
      })}
      {members.length > MAX_COVER_CHIPS ? (
        <span className="flex h-6.5 items-center rounded-pill border border-border bg-surface-raised px-2.5 font-mono text-[12px] text-foreground-subtle tabular-nums">
          {moreLabel}
        </span>
      ) : null}
    </div>
  );
}

/**
 * Renders the Room, Floor, or Tag group list.
 *
 * @param props - See {@link TargetPickerGroupsProps}.
 * @returns The scrollable group list.
 */
export function TargetPickerGroups(props: TargetPickerGroupsProps) {
  const { t, i18n } = useTranslation();
  const { tab, pick, directory, accept, query, choice, onChoose } = props;

  if (directory.isPending) {
    return (
      <div className="h-113 overflow-y-auto px-2.5 pb-2.5">
        <p role="status" className="py-6 text-center text-ui text-foreground-muted">
          {t('entityPicker.entityPicker.reading', 'Reading…')}
        </p>
      </div>
    );
  }

  const entityById = new Map<string, EntityView>(
    directory.entities.map((entity) => [entity.entityId, entity]),
  );
  const trimmedQuery = query.trim();

  /**
   * Resolves accepted entity views for a group choice.
   *
   * @param target - Group target choice.
   * @returns Accepted entity views in resolver order.
   */
  const membersFor = (target: Extract<TargetChoice, { kind: 'area' | 'tag' }>): EntityView[] =>
    membersOf({ ...target, exclude: [] }, directory.house).flatMap((id) => {
      const view = entityById.get(id);
      return view !== undefined && (accept?.(view) ?? true) ? [view] : [];
    });

  /**
   * Renders one selectable group row and its covers strip when chosen.
   *
   * @param options - Visual and target parameters for the row.
   * @param options.key - Stable React key for the row.
   * @param options.target - Group choice emitted when pressed.
   * @param options.label - Primary row label.
   * @param options.subline - Optional secondary line under the label.
   * @param options.lead - Optional leading icon well.
   * @param options.isChosen - Whether this group is currently selected.
   * @param options.coversIndent - Left padding class aligning the covers chips with the label.
   * @returns The row element.
   */
  const renderRow = (options: {
    readonly key: string;
    readonly target: Extract<TargetChoice, { kind: 'area' | 'tag' }>;
    readonly label: string;
    readonly subline?: string;
    readonly lead?: ReactNode;
    readonly isChosen: boolean;
    readonly coversIndent: string;
  }): ReactNode => {
    const members = membersFor(options.target);
    const isEmpty = members.length === 0;
    const trailing = isEmpty
      ? t('targets.picker.noEntities', 'No entities')
      : countWords(members.length);

    return (
      <li key={options.key}>
        <div
          className={cn(
            'rounded-field border transition-colors',
            options.isChosen ? 'border-primary/40 bg-primary/12' : 'border-transparent',
          )}
        >
          <button
            type="button"
            data-picker-row
            aria-pressed={options.isChosen}
            disabled={isEmpty}
            onClick={() => {
              onChoose(options.target);
            }}
            className={cn(
              'row-lit flex min-h-11.5 w-full items-center gap-2.75 rounded-field py-1.5 pr-3 text-left transition-colors focus-visible:shadow-focus focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50',
              options.lead === undefined ? 'pl-3.5' : 'pl-2.5',
            )}
          >
            {options.lead}
            <span className="flex min-w-0 grow flex-col">
              <span className="truncate text-ui font-medium text-foreground">{options.label}</span>
              {options.subline === undefined ? null : (
                <span className="truncate text-caption text-foreground-subtle">
                  {options.subline}
                </span>
              )}
            </span>
            <span className="shrink-0 text-ui-sm text-foreground-muted tabular-nums">
              {trailing}
            </span>
          </button>

          {options.isChosen ? (
            <CoversStrip
              members={members}
              directory={directory}
              indentClass={options.coversIndent}
              moreLabel={t('targets.picker.more', '+{{count}}', {
                count: members.length - MAX_COVER_CHIPS,
              })}
            />
          ) : null}
        </div>
      </li>
    );
  };

  const emptyMessage = (
    <p role="status" className="py-6 text-center text-ui text-foreground-muted">
      {t(
        'entityPicker.entityPicker.nothingMatchesTryFewer',
        'Nothing matches. Try fewer words, or another kind.',
      )}
    </p>
  );

  if (tab === 'room') {
    const houseTree = buildAreaTree(directory.areas);
    const compare = collator({ sensitivity: 'base' });
    const sections = (houseTree?.floors ?? []).flatMap((floorNode) => {
      const rooms = [...floorNode.rooms]
        .sort(
          (left, right) =>
            left.sortOrder - right.sortOrder || compare.compare(left.name, right.name),
        )
        .filter(
          (room) =>
            trimmedQuery === '' || matchesQuery([room.name, floorNode.floor.name], trimmedQuery),
        );

      return rooms.length === 0 ? [] : [{ floor: floorNode.floor, rooms }];
    });

    return (
      // Arrow keys navigate between real button rows, as in a listbox.
      // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- see above
      <div
        className="flex h-113 animate-fade-in flex-col gap-2 overflow-y-auto px-2.5 pb-2.5"
        onKeyDown={moveBetweenRows}
      >
        {sections.length === 0
          ? emptyMessage
          : sections.map((section) => (
              <section
                key={section.floor.id}
                aria-label={section.floor.name}
                className="flex flex-col gap-0.5"
              >
                <GroupLabel as="h3" className="sticky top-0 z-10 bg-surface px-2 pt-3.5 pb-1.5">
                  {section.floor.name}
                </GroupLabel>
                <ul className="flex flex-col gap-0.5">
                  {section.rooms.map((room) =>
                    renderRow({
                      key: room.key,
                      target: { kind: 'area', areaKey: room.key },
                      label: room.name,
                      lead: (
                        <IconWell size={28} tagColor={roomColorOf(room) ?? undefined}>
                          <DeviceIcon
                            icon={room.icon === null ? undefined : directory.icons.get(room.icon)}
                            size={15}
                            fallback={ROOM_ICON_FALLBACK}
                          />
                        </IconWell>
                      ),
                      isChosen: choice?.kind === 'area' && choice.areaKey === room.key,
                      coversIndent: 'pl-12.5',
                    }),
                  )}
                </ul>
              </section>
            ))}
      </div>
    );
  }

  if (tab === 'floor') {
    const houseTree = buildAreaTree(directory.areas);
    const houseLabel = t('targets.field.wholeHouse', 'Whole house');
    const showHouse =
      pick.includes('house') &&
      houseTree !== null &&
      (trimmedQuery === '' || matchesQuery([houseLabel], trimmedQuery));
    const floors = pick.includes('floor')
      ? (houseTree?.floors ?? []).filter(
          (floorNode) => trimmedQuery === '' || matchesQuery([floorNode.floor.name], trimmedQuery),
        )
      : [];

    return (
      // Arrow keys navigate between real button rows, as in a listbox.
      // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- see above
      <div
        className="flex h-113 animate-fade-in flex-col gap-1 overflow-y-auto px-2.5 pb-2.5"
        onKeyDown={moveBetweenRows}
      >
        {!showHouse && floors.length === 0 ? (
          emptyMessage
        ) : (
          <section
            aria-label={t('targets.picker.house', 'House')}
            className="flex flex-col gap-0.5"
          >
            <GroupLabel as="h3" className="sticky top-0 z-10 bg-surface px-2 pt-3.5 pb-1.5">
              {t('targets.picker.house', 'House')}
            </GroupLabel>
            <ul className="flex flex-col gap-0.5">
              {showHouse
                ? renderRow({
                    key: houseTree.house.key,
                    target: { kind: 'area', areaKey: houseTree.house.key },
                    label: houseLabel,
                    lead: (
                      <IconWell size={28} tone="neutral">
                        <AppIcon id="house" size={15} />
                      </IconWell>
                    ),
                    isChosen: choice?.kind === 'area' && choice.areaKey === houseTree.house.key,
                    coversIndent: 'pl-12.5',
                  })
                : null}
              {floors.map((floorNode) =>
                renderRow({
                  key: floorNode.floor.key,
                  target: { kind: 'area', areaKey: floorNode.floor.key },
                  label: floorNode.floor.name,
                  subline: t('targets.picker.rooms', {
                    count: floorNode.rooms.length,
                    defaultValue_one: '{{count}} room',
                    defaultValue_other: '{{count}} rooms',
                  }),
                  isChosen: choice?.kind === 'area' && choice.areaKey === floorNode.floor.key,
                  coversIndent: 'pl-3.5',
                }),
              )}
            </ul>
          </section>
        )}
      </div>
    );
  }

  const tags = byTagName(directory.tags, i18n.language).filter(
    (tag) => trimmedQuery === '' || matchesQuery([tag.name], trimmedQuery),
  );

  return (
    // Arrow keys navigate between real button rows, as in a listbox.
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- see above
    <div
      className="flex h-113 animate-fade-in flex-col gap-1 overflow-y-auto px-2.5 pb-2.5"
      onKeyDown={moveBetweenRows}
    >
      {tags.length === 0 ? (
        emptyMessage
      ) : (
        <section aria-label={t('targets.picker.tags', 'Tags')} className="flex flex-col gap-0.5">
          <GroupLabel as="h3" className="sticky top-0 z-10 bg-surface px-2 pt-3.5 pb-1.5">
            {t('targets.picker.tags', 'Tags')}
          </GroupLabel>
          <ul className="flex flex-col gap-0.5">
            {tags.map((tag) =>
              renderRow({
                key: tag.key,
                target: { kind: 'tag', tagKey: tag.key },
                label: tag.name,
                lead: (
                  <IconWell size={28} tagColor={tag.color}>
                    <DeviceIcon
                      icon={tag.icon === null ? undefined : directory.icons.get(tag.icon)}
                      size={15}
                      fallback={TAG_ICON_FALLBACK}
                    />
                  </IconWell>
                ),
                isChosen: choice?.kind === 'tag' && choice.tagKey === tag.key,
                coversIndent: 'pl-12.5',
              }),
            )}
          </ul>
        </section>
      )}
    </div>
  );
}
