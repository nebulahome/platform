/**
 * A location's room, under its header: one bar - its backups, other files, the next backup, free -
 * a legend on one line with how many more fit, and a warning line with a one-click fix when its
 * retention does not fit. An FTP server cannot say its room: a line says so instead.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import type { BackupFrequency, BackupLocationView } from '@nebulahome/contracts';
import { Button, cn, SegmentBar, toast } from '@nebulahome/ui';

import { BACKUP_QUERY_KEYS, updateBackupLocation } from '@/backup/api';
import { spaceOf } from '@/backup/space';
import { translate } from '@/i18n/messages';
import { toastFailure } from '@/lib/error-message';
import { formatBytes } from '@/lib/format-bytes';
import { useReducedMotion } from '@/lib/use-reduced-motion';
import { SettingsNote } from '@/routes/settings/settings-ui';

/** The fills of the bar's segments, the legend's dots alike. */
const FILLS = {
  backups: 'bg-primary',
  other: 'bg-foreground-disabled',
  next: 'bg-primary/35',
  free: 'bg-surface-high',
} as const;

/** What the room needs. */
export type LocationSpaceProps = {
  readonly location: BackupLocationView;

  /** The size a backup is expected to have; null before anything is known. */
  readonly each: number | null;
  readonly frequency: BackupFrequency;

  /** Whether the person may change the location's retention. */
  readonly canFix: boolean;
};

/**
 * Renders a location's room.
 *
 * @param props - See {@link LocationSpaceProps}.
 * @returns The bar, its legend and its warning; or the line that stands for them.
 */
export function LocationSpace(props: LocationSpaceProps) {
  const { t } = useTranslation();
  const { location, each, frequency, canFix } = props;
  const queryClient = useQueryClient();
  const isReduced = useReducedMotion();
  const space = spaceOf(location, each, frequency);
  const fix = useMutation({
    /**
     * Saves the retention that fits.
     *
     * @returns The location.
     */
    mutationFn: async () =>
      updateBackupLocation(location.id, {
        retention: space?.suggestion ?? location.retention,
      }),
    /**
     * Says what changed, and reads the locations again.
     *
     * @param saved - The location, as saved.
     * @returns Once read again.
     */
    onSuccess: async (saved) => {
      toast.success({
        title:
          saved.retention.mode === 'count'
            ? t('backup.space.fixedCount', '{{name}} keeps the last {{count}}', {
                name: saved.name,
                count: saved.retention.value,
              })
            : t('backup.space.fixedDays', '{{name}} keeps {{count}} days', {
                name: saved.name,
                count: saved.retention.value,
              }),
        message: t(
          'backup.space.fixedLine',
          'The oldest backups there are removed with the next one.',
        ),
      });
      await queryClient.invalidateQueries({ queryKey: BACKUP_QUERY_KEYS.locations });
    },
    onError: toastFailure(t('backup.menu.keepFailed', 'Couldn’t change it')),
  });

  if (space === null) {
    return location.target.kind === 'ftp' ? (
      <SettingsNote>
        {t('backup.space.ftp', {
          count: location.archiveCount,
          size: formatBytes(location.archiveBytes),
          defaultValue_one:
            '{{count}} backup, {{size}} here. FTP servers do not report their free space, so there is no bar.',
          defaultValue_other:
            '{{count}} backups, {{size}} here. FTP servers do not report their free space, so there is no bar.',
        })}
      </SettingsNote>
    ) : (
      <SettingsNote>{t('backup.space.unknown', 'Space not read yet.')}</SettingsNote>
    );
  }

  const next = location.isEnabled && each !== null ? Math.min(each, space.free) : 0;
  const legend: readonly { readonly id: keyof typeof FILLS; readonly text: string }[] = [
    {
      id: 'backups',
      text: t('backup.space.backups', 'Backups {{size}}', { size: formatBytes(space.backups) }),
    },
    {
      id: 'other',
      text: t('backup.space.other', 'Other files {{size}}', { size: formatBytes(space.other) }),
    },
    ...(next > 0
      ? [
          {
            id: 'next' as const,
            text: t('backup.space.next', 'Next ≈ {{size}}', { size: formatBytes(next) }),
          },
        ]
      : []),
    {
      id: 'free',
      text: t('backup.space.free', 'Free {{size}}', { size: formatBytes(space.free) }),
    },
  ];

  return (
    <>
      <div className="flex flex-col gap-2.5 border-t border-border py-3.5">
        <div
          role="img"
          aria-label={t(
            'backup.space.aria',
            '{{backups}} of backups, {{other}} of other files, {{free}} free of {{total}}',
            {
              backups: formatBytes(space.backups),
              other: formatBytes(space.other),
              free: formatBytes(space.free),
              total: formatBytes(space.total),
            },
          )}
          className={cn(!location.isEnabled && 'opacity-55')}
        >
          <SegmentBar
            size="thick"
            isAnimated={!isReduced}
            segments={[
              { id: 'backups', share: space.backups / space.total, fill: FILLS.backups },
              { id: 'other', share: space.other / space.total, fill: FILLS.other },
              ...(next > 0 ? [{ id: 'next', share: next / space.total, fill: FILLS.next }] : []),
            ]}
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
          <ul className="flex flex-wrap gap-x-4.5 gap-y-1.5 text-caption text-foreground-muted">
            {legend.map((entry) => (
              <li key={entry.id} className="flex items-center gap-1.5 tabular">
                <span aria-hidden className={cn('size-2 rounded-full', FILLS[entry.id])} />
                {entry.text}
              </li>
            ))}
          </ul>
          <span className="text-caption text-foreground-subtle tabular">
            {formatBytes(space.total)}
            {space.fits === null ? null : (
              <>
                {' · '}
                {space.isShort ? (
                  <span className="text-warning">
                    {t('backup.space.roomFor', {
                      count: space.fits,
                      defaultValue_one: 'room for {{count}} more',
                      defaultValue_other: 'room for {{count}} more',
                    })}
                  </span>
                ) : (
                  t('backup.space.fit', {
                    count: space.fits,
                    defaultValue_one: '≈ {{count}} more fits',
                    defaultValue_other: '≈ {{count}} more fit',
                  })
                )}
              </>
            )}
          </span>
        </div>
      </div>
      {!space.isShort || space.suggestion === null ? null : (
        <SettingsNote
          tone="warning"
          action={
            canFix ? (
              <Button
                variant="ghost"
                size="compact"
                isBusy={fix.isPending}
                onClick={() => {
                  fix.mutate();
                }}
              >
                {space.suggestion.mode === 'count'
                  ? t('backup.space.fixCount', 'Keep the last {{count}}', {
                      count: space.suggestion.value,
                    })
                  : t('backup.space.fixDays', 'Keep {{count}} days', {
                      count: space.suggestion.value,
                    })}
              </Button>
            ) : undefined
          }
        >
          {shortText(location, space.fits ?? 0)}
        </SettingsNote>
      )}
    </>
  );
}

/**
 * The warning's words: the retention that cannot be kept, and how many more fit.
 *
 * @param location - The location.
 * @param fits - How many more backups fit.
 * @returns The words.
 */
function shortText(location: BackupLocationView, fits: number): string {
  const keep = location.retention.value;
  const isCount = location.retention.mode === 'count';

  if (fits === 0) {
    return isCount
      ? translate(
          'backup.space.nextDoesNotFitCount',
          'Not enough room to keep the last {{keep}}: the next backup does not fit.',
          { keep },
        )
      : translate(
          'backup.space.nextDoesNotFitDays',
          'Not enough room to keep {{keep}} days: the next backup does not fit.',
          { keep },
        );
  }

  return isCount
    ? translate('backup.space.noRoomCount', {
        count: fits,
        keep,
        defaultValue_one:
          'Not enough room to keep the last {{keep}}: only {{count}} more backup fits.',
        defaultValue_other:
          'Not enough room to keep the last {{keep}}: only {{count}} more backups fit.',
      })
    : translate('backup.space.noRoomDays', {
        count: fits,
        keep,
        defaultValue_one: 'Not enough room to keep {{keep}} days: only {{count}} more backup fits.',
        defaultValue_other:
          'Not enough room to keep {{keep}} days: only {{count}} more backups fit.',
      });
}
