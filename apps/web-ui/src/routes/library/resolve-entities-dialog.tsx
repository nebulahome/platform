/**
 * The entities, areas, and tags an import names that this house does not have, for the person to
 * point at their own.
 *
 * Entities use {@link EntityField} filtered by required capabilities; areas use {@link RoomPicker}
 * (including floors and the house); tags use a {@link SelectField} with each tag's swatch and icon.
 * Nothing has to be picked: what is left goes in as it is, and what names it is marked in error
 * until pointed at something. Below, what the port left out, when it left anything.
 */
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { ReferenceRenames } from '@nebulahome/contracts';
import {
  AppIcon,
  Button,
  Card,
  cn,
  Collapse,
  IconWell,
  Modal,
  Note,
  SelectField,
  type SelectOption,
} from '@nebulahome/ui';

import { TAG_ICON_FALLBACK } from '@/lib/tag-icons';
import { hasCapability } from '@/library/entity-control';
import type { ImportNote } from '@/library/ha-import';
import type { MissingReferences } from '@/library/library-import';
import { DeviceIcon } from '@/routes/library/device-icon';
import { EntityField } from '@/routes/library/entity-field';
import { RoomPicker } from '@/routes/library/room-picker';
import { useTargetDirectory } from '@/routes/library/targets/use-target-directory';

/** What the modal needs. */
export type ResolveEntitiesDialogProps = {
  readonly isOpen: boolean;

  /** The entities, areas, and tags the house does not have. */
  readonly missing: MissingReferences;

  /** What the port left out, item by item. */
  readonly notes?: readonly ImportNote[];

  /** What the main button says: "Import 12", "Use it". */
  readonly confirmLabel: string;

  /** Whether the import is under way. */
  readonly isBusy?: boolean;

  /** Called with old-to-new maps for entities, areas, and tags. */
  readonly onConfirm: (renames: ReferenceRenames) => void;

  readonly onClose: () => void;
};

/**
 * Updates a map by setting or deleting one entry.
 *
 * @param current - Previous map.
 * @param from - Source id or key.
 * @param to - Target id or key; empty string clears the mapping.
 * @returns A new map with the change applied.
 */
function withMapping(
  current: ReadonlyMap<string, string>,
  from: string,
  to: string,
): Map<string, string> {
  const next = new Map(current);

  if (to === '') {
    next.delete(from);
  } else {
    next.set(from, to);
  }

  return next;
}

/**
 * Renders the modal.
 *
 * @param props - See {@link ResolveEntitiesDialogProps}.
 * @returns The modal.
 */
export function ResolveEntitiesDialog(props: ResolveEntitiesDialogProps) {
  const { t } = useTranslation();

  const { isOpen, missing, notes = [], confirmLabel, isBusy = false, onConfirm, onClose } = props;
  const directory = useTargetDirectory(missing.tags.length > 0);
  const [pickedEntities, setPickedEntities] = useState<ReadonlyMap<string, string>>(new Map());
  const [pickedAreas, setPickedAreas] = useState<ReadonlyMap<string, string>>(new Map());
  const [pickedTags, setPickedTags] = useState<ReadonlyMap<string, string>>(new Map());
  const [isNotesOpen, setNotesOpen] = useState(false);
  const notesId = useId();

  const totalMissing = missing.entities.length + missing.areas.length + missing.tags.length;
  const left =
    missing.entities.filter((entry) => !pickedEntities.has(entry.entityId)).length +
    missing.areas.filter((entry) => !pickedAreas.has(entry.key)).length +
    missing.tags.filter((entry) => !pickedTags.has(entry.key)).length;

  const tagOptions: SelectOption[] = directory.tags.map((tag) => ({
    value: tag.key,
    label: tag.name,
    leading: (
      <IconWell size={28} tagColor={tag.color}>
        <DeviceIcon
          icon={tag.icon === null ? undefined : directory.icons.get(tag.icon)}
          size={15}
          fallback={TAG_ICON_FALLBACK}
        />
      </IconWell>
    ),
  }));

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      size="medium"
      title={
        totalMissing === 0
          ? t('library.resolveEntities.readyTitle', 'Ready to import')
          : t('library.resolveEntities.title', 'Entities not found')
      }
      description={
        totalMissing === 0
          ? t('library.resolveEntities.allFound', 'Every entity the file names is in this house.')
          : t(
              'library.resolveEntities.description',
              'The file names entities this house calls something else, or does not have. Point each at one of yours, or leave it: what is left is marked in error and does not run until you pick one.',
            )
      }
      footer={
        <>
          <Button variant="ghost" disabled={isBusy} onClick={onClose}>
            {t('common.cancel', 'Cancel')}
          </Button>
          <Button
            isBusy={isBusy}
            onClick={() => {
              onConfirm({
                entities: pickedEntities,
                areas: pickedAreas,
                tags: pickedTags,
              });
            }}
          >
            <AppIcon id="check" size={15} />
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {totalMissing === 0 ? null : (
          <ul className="flex flex-col gap-3">
            {missing.entities.map((entry) => (
              <Card
                as="li"
                radius="inner"
                className="grid gap-3 px-3.5 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] sm:items-center"
                key={`entity:${entry.entityId}`}
              >
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 font-mono text-ui break-all text-foreground">
                    <AppIcon
                      id={pickedEntities.has(entry.entityId) ? 'check' : 'triangle-alert'}
                      size={14}
                      className={
                        pickedEntities.has(entry.entityId)
                          ? 'shrink-0 text-success'
                          : 'shrink-0 text-warning'
                      }
                    />
                    {entry.entityId}
                  </p>
                  {entry.hint === undefined ? null : (
                    <p className="text-caption text-foreground-muted">{entry.hint}</p>
                  )}
                  <p className="text-caption text-foreground-subtle">
                    {t('library.resolveEntities.uses', {
                      count: entry.uses,
                      defaultValue_one: 'Used once',
                      defaultValue_other: 'Used {{count}} times',
                    })}
                    {entry.capabilities.length === 0 ? '' : ` · ${entry.capabilities.join(', ')}`}
                  </p>
                </div>
                <EntityField
                  label={t('library.resolveEntities.standsFor', 'Use instead')}
                  isLabelHidden
                  isOptional
                  value={pickedEntities.get(entry.entityId) ?? ''}
                  accept={(entity) =>
                    entry.capabilities.every((capability) => hasCapability(entity, capability))
                  }
                  onChange={(entityId) => {
                    setPickedEntities((current) => withMapping(current, entry.entityId, entityId));
                  }}
                />
              </Card>
            ))}

            {missing.areas.map((entry) => (
              <Card
                as="li"
                radius="inner"
                className="grid gap-3 px-3.5 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] sm:items-center"
                key={`area:${entry.key}`}
              >
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 font-mono text-ui break-all text-foreground">
                    <AppIcon
                      id={pickedAreas.has(entry.key) ? 'check' : 'triangle-alert'}
                      size={14}
                      className={
                        pickedAreas.has(entry.key)
                          ? 'shrink-0 text-success'
                          : 'shrink-0 text-warning'
                      }
                    />
                    {t('library.resolveEntities.area', 'Area {{key}}', { key: entry.key })}
                  </p>
                  {entry.hint === undefined ? null : (
                    <p className="text-caption text-foreground-muted">{entry.hint}</p>
                  )}
                  <p className="text-caption text-foreground-subtle">
                    {t('library.resolveEntities.uses', {
                      count: entry.uses,
                      defaultValue_one: 'Used once',
                      defaultValue_other: 'Used {{count}} times',
                    })}
                  </p>
                </div>
                <RoomPicker
                  by="key"
                  label={t('library.resolveEntities.standsFor', 'Use instead')}
                  isLabelHidden
                  canPickFloors
                  canPickHouse
                  canAddRoom={false}
                  none={null}
                  value={pickedAreas.get(entry.key) ?? null}
                  onChange={(areaKey) => {
                    setPickedAreas((current) => withMapping(current, entry.key, areaKey ?? ''));
                  }}
                />
              </Card>
            ))}

            {missing.tags.map((entry) => (
              <Card
                as="li"
                radius="inner"
                className="grid gap-3 px-3.5 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] sm:items-center"
                key={`tag:${entry.key}`}
              >
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 font-mono text-ui break-all text-foreground">
                    <AppIcon
                      id={pickedTags.has(entry.key) ? 'check' : 'triangle-alert'}
                      size={14}
                      className={
                        pickedTags.has(entry.key)
                          ? 'shrink-0 text-success'
                          : 'shrink-0 text-warning'
                      }
                    />
                    {t('library.resolveEntities.tag', 'Tag {{key}}', { key: entry.key })}
                  </p>
                  {entry.hint === undefined ? null : (
                    <p className="text-caption text-foreground-muted">{entry.hint}</p>
                  )}
                  <p className="text-caption text-foreground-subtle">
                    {t('library.resolveEntities.uses', {
                      count: entry.uses,
                      defaultValue_one: 'Used once',
                      defaultValue_other: 'Used {{count}} times',
                    })}
                  </p>
                </div>
                <SelectField
                  label={t('library.resolveEntities.standsFor', 'Use instead')}
                  isLabelHidden
                  options={tagOptions}
                  value={pickedTags.get(entry.key) ?? ''}
                  onChange={(tagKey) => {
                    setPickedTags((current) => withMapping(current, entry.key, tagKey));
                  }}
                />
              </Card>
            ))}
          </ul>
        )}

        {left > 0 ? (
          <Note tone="warning">
            {t('library.resolveEntities.left', {
              count: left,
              defaultValue_one: '1 entity is left as it is: what names it will be marked in error.',
              defaultValue_other:
                '{{count}} entities are left as they are: what names them will be marked in error.',
            })}
          </Note>
        ) : null}

        {notes.length === 0 ? null : (
          <Card radius="inner">
            <button
              type="button"
              aria-expanded={isNotesOpen}
              aria-controls={notesId}
              onClick={() => {
                setNotesOpen((open) => !open);
              }}
              className="flex w-full cursor-pointer items-center gap-1.5 rounded-inner px-3.5 py-3 text-left text-ui font-medium text-foreground focus-visible:-outline-offset-2"
            >
              <AppIcon
                id="chevron-right"
                size={14}
                className={cn(
                  'shrink-0 text-foreground-subtle transition-transform duration-200',
                  isNotesOpen && 'rotate-90',
                )}
              />
              {t('library.resolveEntities.notes', {
                count: notes.length,
                defaultValue_one: '1 thing was left out or changed',
                defaultValue_other: '{{count}} things were left out or changed',
              })}
            </button>
            <Collapse isOpen={isNotesOpen} id={notesId} className="px-3.5 pb-3">
              <ul className="flex flex-col gap-1.5">
                {notes.map((note, index) => (
                  // Notes repeat word for word across items; their place is what tells them apart.
                  // eslint-disable-next-line react/no-array-index-key
                  <li key={index} className="text-caption text-foreground-muted">
                    <span className="font-medium text-foreground">{note.item}</span> ·{' '}
                    {note.message}
                  </li>
                ))}
              </ul>
            </Collapse>
          </Card>
        )}
      </div>
    </Modal>
  );
}
