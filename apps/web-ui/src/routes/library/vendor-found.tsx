/**
 * The Found tab of an integration's page: what it found on the network that the house does not
 * have, as a table to go through.
 *
 * Each row is the model with its glyph and, beside its name, a note when there is something to
 * know - new since yesterday, also reached through Matter, a device that sleeps and wakes to
 * answer, one that needs a password - then the address and the MAC in mono, when it was last
 * heard, and Adopt. Adopt on a row opens the adopt dialog, to name it and give it what its driver
 * asks. Rows can be ticked, all of a page at once, and adopted or dismissed together: adopting in
 * bulk needs no dialog - a device comes in under its model's name, with no room, and a toast says
 * so and leads to the Devices tab to name them - so a device that cannot come in without one, a
 * password or a code to type, cannot be ticked. A device the house has, found at another
 * address, offers Move here.
 *
 * What was dismissed stays set aside, hidden until asked for: shown, it is dimmed, says when it was
 * dismissed, and offers Restore instead of Adopt.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { DiscoveredDevice, IntegrationVendorView } from '@nebulahome/contracts';
import {
  AppIcon,
  Button,
  Card,
  Checkbox,
  cn,
  EmptyNote,
  TableFooter,
  toast,
  type UiIconId,
} from '@nebulahome/ui';

import { Loaded } from '@/components/loaded';
import { dateTimeFormat, listFormat } from '@/i18n/formatters';
import { toMessage } from '@/lib/error-message';
import { relativeTime } from '@/lib/format-time';
import { LIBRARY_QUERY_KEYS } from '@/library/api';
import { connectionOf } from '@/library/connections';
import { needsFields } from '@/library/found-needs';
import { adoptFound, dismissFound, fetchFound, LINK_QUERY_KEYS } from '@/library/links-api';
import { EditConnectionDialog } from '@/routes/library/add-device/edit-connection-dialog';
import { DEVICE_GLYPH, DeviceIcon, useCatalogueIcons } from '@/routes/library/device-icon';
import { useMoveDevice, type MoveGoingOn } from '@/routes/library/use-move-device';

/** The sizes a page of the table can be. */
const SIZES = [10, 20, 50] as const;

/** What a note says and looks like, the first that applies shown. */
const NOTES: readonly {
  readonly note: DiscoveredDevice['notes'][number];
  readonly icon: UiIconId | null;
  readonly tone: string;
}[] = [
  { note: 'password', icon: 'lock', tone: 'text-warning' },
  { note: 'also-on-matter', icon: 'link-2', tone: 'text-primary' },
  { note: 'wakes', icon: 'hourglass', tone: 'text-foreground-subtle' },
  { note: 'new', icon: null, tone: 'text-primary' },
];

/** What the tab needs. */
export type VendorFoundProps = {
  readonly vendor: IntegrationVendorView;

  /** Whether the person may add devices. */
  readonly canAdopt: boolean;

  /** Opens the Devices tab. */
  readonly onOpenDevices: () => void;

  /** Opens the adopt dialog for one device. */
  readonly onAdopt: (device: DiscoveredDevice) => void;
};

/**
 * Renders the tab.
 *
 * @param props - See {@link VendorFoundProps}.
 * @returns The tab's content.
 */
export function VendorFound(props: VendorFoundProps) {
  const { t } = useTranslation();
  const { vendor, canAdopt, onOpenDevices, onAdopt } = props;
  const queryClient = useQueryClient();
  // A move the hub asked something about goes on in the Change connection dialog.
  const [goingOn, setGoingOn] = useState<MoveGoingOn | null>(null);
  const mover = useMoveDevice(setGoingOn);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [page, setPage] = useState(1);
  const [size, setSize] = useState<number>(SIZES[0]);
  const [isDismissedShown, setDismissedShown] = useState(false);

  const found = useQuery({
    queryKey: [...LINK_QUERY_KEYS.found, vendor.id],

    /**
     * Reads what the vendor found.
     *
     * @param context - The query's abort signal.
     * @param context.signal - Cancels the request when the tab goes away.
     * @returns What it found.
     */
    queryFn: async ({ signal }) => fetchFound(vendor.id, signal),
  });
  const active = (found.data ?? []).filter((each) => !each.isDismissed);
  const dismissed = (found.data ?? []).filter((each) => each.isDismissed);
  const rows = isDismissedShown ? [...active, ...dismissed] : active;
  const pageCount = Math.max(1, Math.ceil(rows.length / size));
  const shownPage = Math.min(page, pageCount);
  const shown = rows.slice((shownPage - 1) * size, shownPage * size);
  const chosen = active.filter((each) => picked.has(each.id));
  const icons = useCatalogueIcons(
    rows.map(
      (each) => vendor.drivers.find((driver) => driver.id === each.kind)?.defaultIcon ?? null,
    ),
  );

  /** Reads every list a found device moves between. */
  const refresh = (): void => {
    void queryClient.invalidateQueries({ queryKey: LINK_QUERY_KEYS.found });
    void queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEYS.discovered });
    void queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEYS.devices });
    void queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEYS.vendors });
  };

  const adopt = useMutation({
    /**
     * Adopts them in bulk, each under its model's name.
     *
     * @param ids - Which.
     * @returns What became of each.
     */
    mutationFn: async (ids: readonly string[]) => adoptFound(ids),

    /**
     * Says which came in, and reads the lists again.
     *
     * @param items - What became of each.
     */
    onSuccess: (items) => {
      const adopted = items.flatMap((item) =>
        item.deviceId === null ? [] : [item.name ?? item.deviceId],
      );
      const failed = items.filter((item) => item.error !== null);

      if (adopted.length > 0) {
        toast.success({
          title: t('library.vendorFound.adoptedJustNow', {
            count: adopted.length,
            defaultValue_one: '{{count}} adopted just now',
            defaultValue_other: '{{count}} adopted just now',
          }),
          message: t(
            'library.vendorFound.underModelName',
            '{{names}} are in Devices under their model name. Give them a name and a room there.',
            { names: listFormat({ type: 'conjunction' }).format(adopted) },
          ),
          action: {
            label: t('library.vendorFound.openDevices', 'Open Devices'),
            onSelect: onOpenDevices,
          },
        });
      }
      if (failed.length > 0) {
        toast.warning({
          title: t('library.vendorFound.notAdopted', {
            count: failed.length,
            defaultValue_one: '{{count}} not adopted',
            defaultValue_other: '{{count}} not adopted',
          }),
          message: failed.map((item) => `${item.name ?? item.id}: ${item.error ?? ''}`).join(' · '),
        });
      }
      setPicked(new Set());
      refresh();
    },

    /**
     * Says why none came in.
     *
     * @param error - What failed.
     */
    onError: (error) => {
      toast.error({
        title: t('library.vendorFound.adoptFailed', 'Couldn’t adopt them'),
        message: toMessage(error),
      });
    },
  });

  const dismiss = useMutation({
    /**
     * Sets them aside.
     *
     * @param ids - Which.
     * @returns How many the hub still had.
     */
    mutationFn: async (ids: readonly string[]) => dismissFound(ids, true),

    /** Forgets the ticks and reads the lists again. */
    onSuccess: () => {
      setPicked(new Set());
      refresh();
    },

    /**
     * Says why they are still there.
     *
     * @param error - What failed.
     */
    onError: (error) => {
      toast.error({
        title: t('library.vendorFound.dismissFailed', 'Couldn’t dismiss them'),
        message: toMessage(error),
      });
    },
  });

  const restore = useMutation({
    /**
     * Offers a dismissed one again.
     *
     * @param id - Which.
     * @returns How many the hub still had.
     */
    mutationFn: async (id: string) => dismissFound([id], false),
    onSuccess: refresh,

    /**
     * Says why it is still set aside.
     *
     * @param error - What failed.
     */
    onError: (error) => {
      toast.error({
        title: t('library.vendorFound.restoreFailed', 'Couldn’t restore it'),
        message: toMessage(error),
      });
    },
  });

  /**
   * Ticks or unticks rows.
   *
   * @param ids - Which.
   * @param isPicked - Which way.
   */
  const pick = (ids: readonly string[], isPicked: boolean): void => {
    setPicked((before) => {
      const after = new Set(before);

      for (const id of ids) {
        if (isPicked) {
          after.add(id);
        } else {
          after.delete(id);
        }
      }

      return after;
    });
  };

  /**
   * Whether a row can be ticked: not one dismissed, nor one to move, nor one that needs the dialog.
   *
   * @param row - The row.
   * @returns True when it can be adopted in bulk.
   */
  const isPickable = (row: DiscoveredDevice): boolean =>
    !row.isDismissed && row.movedFrom === null && !needsFields(row, vendor);
  const pageIds = shown.filter(isPickable).map((each) => each.id);
  const onItsOwn = t(
    'library.vendorFound.adoptOnItsOwn',
    'Needs its settings: adopt it on its own',
  );
  const pickedOnPage = pageIds.filter((id) => picked.has(id)).length;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-ui text-foreground-muted">
          {found.data === undefined ? null : (
            <>
              <span className="font-medium text-foreground tabular">{active.length}</span>{' '}
              {t('library.vendorFound.foundOnNetwork', 'found on your network')}
            </>
          )}
          {isDismissedShown && dismissed.length > 0 ? (
            <>
              {' · '}
              <span className="font-medium text-foreground tabular">{dismissed.length}</span>{' '}
              {t('library.vendorFound.dismissed', 'dismissed')}
            </>
          ) : null}
          {chosen.length === 0 ? null : (
            <>
              {' · '}
              <span className="font-medium text-foreground tabular">{chosen.length}</span>{' '}
              {t('library.vendorFound.selected', 'selected')}
            </>
          )}
        </p>
        <span className="flex items-center gap-2">
          {dismissed.length === 0 ? null : (
            <Button
              variant="bare"
              size="compact"
              aria-pressed={isDismissedShown}
              onClick={() => {
                setDismissedShown(!isDismissedShown);
              }}
            >
              <AppIcon id={isDismissedShown ? 'eye-off' : 'eye'} size={15} />
              {isDismissedShown
                ? t('library.vendorFound.hideDismissed', 'Hide dismissed')
                : t('library.vendorFound.showDismissed', 'Show dismissed ({{count}})', {
                    count: dismissed.length,
                  })}
            </Button>
          )}
          {canAdopt && chosen.length > 0 ? (
            <>
              <Button
                variant="ghost"
                isBusy={dismiss.isPending}
                onClick={() => {
                  dismiss.mutate(chosen.map((each) => each.id));
                }}
              >
                <AppIcon id="x" size={15} />
                {t('library.vendorFound.dismissCount', 'Dismiss {{count}}', {
                  count: chosen.length,
                })}
              </Button>
              <Button
                isBusy={adopt.isPending}
                onClick={() => {
                  adopt.mutate(chosen.map((each) => each.id));
                }}
              >
                <AppIcon id="plus" size={15} />
                {t('library.vendorFound.adoptCount', 'Adopt {{count}}', { count: chosen.length })}
              </Button>
            </>
          ) : null}
        </span>
      </div>

      <Loaded query={found}>
        {() =>
          rows.length === 0 ? (
            <EmptyNote>
              {t(
                'library.vendorFound.nothingFound',
                'Nothing of {{name}} found that the house does not have.',
                { name: vendor.name },
              )}
            </EmptyNote>
          ) : (
            <Card className="overflow-x-auto">
              <table className="w-full min-w-200 border-collapse text-left">
                <thead>
                  <tr className="border-b border-border">
                    <th scope="col" className="w-12 py-3.5 pl-5">
                      {canAdopt ? (
                        <Checkbox
                          label={
                            <span className="sr-only">
                              {t('library.vendorFound.pickPage', 'Pick every row of the page')}
                            </span>
                          }
                          isChecked={pickedOnPage > 0 && pickedOnPage === pageIds.length}
                          isMixed={pickedOnPage > 0 && pickedOnPage < pageIds.length}
                          onChange={(isPicked) => {
                            pick(pageIds, isPicked);
                          }}
                        />
                      ) : null}
                    </th>
                    {[
                      t('library.vendorFound.model', 'Model'),
                      t('library.vendorFound.address', 'Address'),
                      t('library.vendorFound.mac', 'MAC'),
                      t('library.vendorFound.seen', 'Seen'),
                      '',
                    ].map((heading, index) => (
                      <th
                        // The headings are fixed, in order.
                        // eslint-disable-next-line react/no-array-index-key -- see above
                        key={index}
                        scope="col"
                        className="py-3.5 pr-4 font-mono text-label font-normal text-foreground-subtle uppercase"
                      >
                        {heading}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {shown.map((row) => {
                    const icon = vendor.drivers.find(
                      (driver) => driver.id === row.kind,
                    )?.defaultIcon;
                    const note = NOTES.find((each) => row.notes.includes(each.note));
                    const model = row.model ?? row.name ?? row.modelChoices[0] ?? row.kind;

                    return (
                      <tr key={row.id} className="border-t border-border first:border-t-0">
                        <td className="py-3 pl-5">
                          {canAdopt && row.movedFrom === null && !row.isDismissed ? (
                            <span title={isPickable(row) ? undefined : onItsOwn}>
                              <Checkbox
                                label={
                                  <span className="sr-only">
                                    {isPickable(row) ? model : `${model}: ${onItsOwn}`}
                                  </span>
                                }
                                disabled={!isPickable(row)}
                                isChecked={picked.has(row.id)}
                                onChange={(isPicked) => {
                                  pick([row.id], isPicked);
                                }}
                              />
                            </span>
                          ) : null}
                        </td>
                        <td className="py-3 pr-4">
                          <span className="flex items-center gap-3">
                            <span
                              className={cn(
                                'flex size-7.5 shrink-0 items-center justify-center rounded-field bg-surface-raised text-foreground-muted',
                                row.isDismissed && 'opacity-50',
                              )}
                            >
                              <DeviceIcon
                                icon={icon === undefined ? undefined : icons.get(icon)}
                                fallback={icon === undefined ? DEVICE_GLYPH : undefined}
                                size={15}
                              />
                            </span>
                            <span
                              className={cn(
                                'text-ui font-medium',
                                row.isDismissed ? 'text-foreground-muted' : 'text-foreground',
                              )}
                            >
                              {model}
                            </span>
                            {row.isDismissed ? (
                              <span className="inline-flex items-center gap-1.5 text-caption whitespace-nowrap text-foreground-subtle">
                                <AppIcon id="eye-off" size={13} />
                                {row.dismissedAt === null
                                  ? t('library.vendorFound.dismissedTag', 'Dismissed')
                                  : t('library.vendorFound.dismissedOn', 'Dismissed {{date}}', {
                                      date: dateTimeFormat({
                                        day: 'numeric',
                                        month: 'short',
                                      }).format(row.dismissedAt),
                                    })}
                              </span>
                            ) : row.movedFrom === null ? (
                              note === undefined ? null : (
                                <span
                                  className={cn(
                                    'inline-flex items-center gap-1.5 text-caption whitespace-nowrap',
                                    note.tone,
                                    note.icon === null &&
                                      'h-6 rounded-pill border border-border-strong px-2.5',
                                  )}
                                >
                                  {note.icon === null ? (
                                    <span
                                      aria-hidden="true"
                                      className="size-1.5 rounded-full bg-primary"
                                    />
                                  ) : (
                                    <AppIcon id={note.icon} size={13} />
                                  )}
                                  {note.note === 'new'
                                    ? t('library.vendorFound.new', 'New')
                                    : note.note === 'also-on-matter'
                                      ? t('library.vendorFound.alsoOnMatter', 'Also on Matter')
                                      : note.note === 'wakes'
                                        ? t('library.vendorFound.wakes', 'Wakes to answer')
                                        : t('library.vendorFound.password', 'Password')}
                                </span>
                              )
                            ) : (
                              <span className="text-caption text-warning">
                                {t('library.vendorFound.wasAt', 'Was at {{address}}', {
                                  address: row.movedFrom.address,
                                })}
                              </span>
                            )}
                          </span>
                        </td>
                        <td
                          className={cn(
                            'py-3 pr-4 font-mono text-mono-ui',
                            row.isDismissed ? 'text-foreground-muted' : 'text-foreground',
                          )}
                        >
                          {row.address}
                        </td>
                        <td
                          className={cn(
                            'py-3 pr-4 font-mono text-mono-caption',
                            row.isDismissed ? 'text-foreground-subtle' : 'text-foreground-muted',
                          )}
                        >
                          {row.mac?.toUpperCase() ?? '—'}
                        </td>
                        <td className="py-3 pr-4 text-ui-sm whitespace-nowrap text-foreground-muted">
                          {relativeTime(row.lastSeenAt)}
                        </td>
                        <td className="py-3 pr-5 text-right">
                          {!canAdopt ? null : row.isDismissed ? (
                            <Button
                              variant="bare"
                              size="compact"
                              isBusy={restore.isPending && restore.variables === row.id}
                              onClick={() => {
                                restore.mutate(row.id);
                              }}
                            >
                              <AppIcon id="rotate-ccw" size={14} />
                              {t('library.vendorFound.restore', 'Restore')}
                            </Button>
                          ) : row.movedFrom === null ? (
                            <Button
                              variant="ghost"
                              size="compact"
                              onClick={() => {
                                onAdopt(row);
                              }}
                            >
                              {t('library.vendorFound.adopt', 'Adopt')}
                            </Button>
                          ) : (
                            <Button
                              variant="ghost"
                              size="compact"
                              isBusy={mover.movingId === row.id}
                              onClick={() => {
                                mover.move(row);
                              }}
                            >
                              {t('library.vendorFound.moveHere', 'Move here')}
                            </Button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <TableFooter
                page={shownPage}
                size={size}
                total={rows.length}
                sizes={SIZES}
                onPage={setPage}
                onSize={(next) => {
                  setSize(next);
                  setPage(1);
                }}
              />
            </Card>
          )
        }
      </Loaded>

      <EditConnectionDialog
        key={goingOn === null ? 'move-shut' : goingOn.found.id}
        device={goingOn?.device ?? null}
        vendor={vendor}
        connection={connectionOf(vendor, goingOn?.device.connectionId ?? null)}
        {...(goingOn === null ? {} : { values: goingOn.found.transportConfig, step: goingOn.step })}
        onClose={() => {
          setGoingOn(null);
        }}
      />
    </div>
  );
}
