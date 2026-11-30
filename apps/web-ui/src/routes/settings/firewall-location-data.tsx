/**
 * Settings › Network › Firewall › Location data (HANDOFF_FIREWALL.md §7, boards FWS-Settings, FWS-Update and
 * FWS-States): where the copy of the countries and networks stands, and when it updates by itself. The same
 * choice of time as the backups: a fixed one, or the quietest the house has.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { BackupSchedule, GeoipStatus, SettingsResponse } from '@nebulahome/contracts';
import { AppIcon, Button, Pill, Segmented, Switch, TextField } from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import {
  FIREWALL_QUERY_KEYS,
  fetchGeoipStatus,
  updateFirewallSettings,
  updateGeoipNow,
} from '@/firewall/api';
import { toMessage } from '@/lib/error-message';
import { formatBytes } from '@/lib/format-bytes';
import { relativeTime, shortTime } from '@/lib/format-time';
import { signalled } from '@/lib/signalled';
import { BROWSER_ZONE } from '@/lib/time-zones';

import { QuietProfile } from './quiet-profile';
import { RowIcon, SettingsNote, SettingsRow, SettingsSection } from './settings-ui';

/**
 * The line under "Countries and networks": when the copy is from, or why there is none.
 *
 * @param status - Where the location data stands.
 * @param t - The translator.
 * @returns The line.
 */
function stateLine(status: GeoipStatus, t: ReturnType<typeof useTranslation>['t']): string {
  const next =
    status.nextAt === null
      ? ''
      : t('settings.firewall.geoip.next', ' · next {{when}}', { when: shortTime(status.nextAt) });
  const size = status.sizeBytes === null ? '' : ` · ${formatBytes(status.sizeBytes)}`;
  if (status.state === 'updating') {
    return t('settings.firewall.geoip.downloading', 'Downloading the newest copy…');
  }
  if (status.state === 'never') {
    return t(
      'settings.firewall.geoip.neverLine',
      'Never downloaded · the country rule is paused until it is here',
    );
  }
  if (status.state === 'failed') {
    const kept =
      status.updatedAt === null
        ? t('settings.firewall.geoip.noCopy', 'no copy yet')
        : t('settings.firewall.geoip.usingCopy', 'using the copy from {{when}}', {
            when: relativeTime(status.updatedAt),
          });
    return `${status.error ?? t('settings.firewall.geoip.failed', 'The download failed')} · ${kept}`;
  }
  return `${t('settings.firewall.geoip.updated', 'Updated {{when}}', {
    when: relativeTime(status.updatedAt ?? new Date()),
  })}${next}${size}`;
}

/**
 * Renders the section.
 *
 * @returns The section.
 */
export function FirewallLocationData() {
  const { t } = useTranslation();
  const can = useSession((state) => state.can);
  const canWrite = can('firewall:write');
  const queryClient = useQueryClient();
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const [isSaving, setSaving] = useState(false);

  const query = useQuery<GeoipStatus>({
    queryKey: FIREWALL_QUERY_KEYS.geoip,
    queryFn: signalled(fetchGeoipStatus),
    /**
     * How soon to ask again: often while downloading, rarely otherwise.
     *
     * @param current - The query, with what it last read.
     * @returns Milliseconds.
     */
    refetchInterval: (current) => (current.state.data?.state === 'updating' ? 2000 : 60_000),
  });

  if (query.data === undefined) {
    return null;
  }

  const status = query.data;
  const { schedule, quietTime: quiet } = status;

  /**
   * Saves settings at once, then reads the status again (the next download moves).
   *
   * @param changes - The new values.
   */
  const save = (changes: Record<string, boolean | BackupSchedule>): void => {
    setProblem(undefined);
    setSaving(true);
    void (async (): Promise<void> => {
      try {
        const answer = await updateFirewallSettings(changes);
        queryClient.setQueryData<SettingsResponse>(FIREWALL_QUERY_KEYS.settings, answer);
        await queryClient.invalidateQueries({ queryKey: FIREWALL_QUERY_KEYS.geoip });
      } catch (error) {
        setProblem(toMessage(error));
      } finally {
        setSaving(false);
      }
    })();
  };

  /**
   * Changes the schedule, meaning its time in this browser's zone.
   *
   * @param change - What changes.
   */
  const editSchedule = (change: Partial<BackupSchedule>): void => {
    save({ 'firewall.geoip.schedule': { ...schedule, ...change, timezone: BROWSER_ZONE } });
  };

  /** Starts a download now. */
  const updateNow = (): void => {
    setProblem(undefined);
    void (async (): Promise<void> => {
      try {
        queryClient.setQueryData(FIREWALL_QUERY_KEYS.geoip, await updateGeoipNow());
      } catch (error) {
        setProblem(toMessage(error));
      }
    })();
  };

  const pill =
    status.state === 'ready' ? (
      <Pill tone="success">{t('settings.firewall.geoip.upToDate', 'Up to date')}</Pill>
    ) : status.state === 'updating' ? (
      <Pill tone="cyan">{t('settings.firewall.geoip.updating', 'Updating')}</Pill>
    ) : status.state === 'failed' ? (
      <Pill tone="danger">{t('settings.firewall.geoip.updateFailed', 'Update failed')}</Pill>
    ) : (
      <Pill tone="warning">{t('settings.firewall.geoip.notYet', 'Not here yet')}</Pill>
    );
  const action =
    status.state === 'never'
      ? t('settings.firewall.geoip.downloadNow', 'Download now')
      : status.state === 'failed'
        ? t('settings.firewall.geoip.tryAgain', 'Try again')
        : t('settings.firewall.geoip.updateNow', 'Update now');

  return (
    <SettingsSection label={t('settings.firewall.geoip.label', 'Location data')}>
      <SettingsRow
        searchId="firewall.geoip"
        leading={
          <RowIcon>
            <AppIcon id="globe" className="size-4.5" />
          </RowIcon>
        }
        title={
          <>
            {t('settings.firewall.geoip.title', 'Countries and networks')}
            {pill}
          </>
        }
        note={stateLine(status, t)}
        control={
          canWrite ? (
            <Button
              variant="ghost"
              isBusy={status.state === 'updating'}
              disabled={status.state === 'updating'}
              onClick={updateNow}
            >
              <AppIcon id="refresh-cw" className="size-4" />
              {action}
            </Button>
          ) : undefined
        }
      />

      <SettingsRow
        searchId="firewall.geoip.auto"
        title={t('settings.firewall.geoip.auto', 'Update automatically')}
        note={t(
          'settings.firewall.geoip.autoNote',
          'Once a day. If a download fails, the last good copy stays.',
        )}
        control={
          <Switch
            label={t('settings.firewall.geoip.auto', 'Update automatically')}
            isOn={status.auto}
            disabled={!canWrite}
            isBusy={isSaving}
            onChange={(isOn) => {
              save({ 'firewall.geoip.auto': isOn });
            }}
          />
        }
      />

      {status.auto ? (
        <SettingsRow
          searchId="firewall.geoip.when"
          title={t('settings.firewall.geoip.when', 'When')}
          note={
            schedule.mode === 'fixed' ? (
              t('backup.whenFixed', 'At {{time}}, {{zone}} time.', {
                time: schedule.time,
                zone: schedule.timezone,
              })
            ) : quiet.state === 'ready' ? (
              <>
                {t('backup.quietest', 'When the house is quietest:')}{' '}
                <strong className="font-medium text-foreground">{quiet.time}</strong>
                {quiet.quietFrom === null || quiet.quietTo === null
                  ? ''
                  : t('backup.quietStretch', ', quiet from {{from}} to {{to}}', {
                      from: quiet.quietFrom,
                      to: quiet.quietTo,
                    })}
                {t('backup.learned', ' - learned from {{days}} days of activity, {{zone}} time.', {
                  days: quiet.daysOfData,
                  zone: quiet.timezone ?? schedule.timezone,
                })}
              </>
            ) : (
              t(
                'settings.firewall.geoip.learning',
                'The quietest time is still being learned: at {{time}}, {{zone}} time, until then.',
                { time: schedule.time, zone: schedule.timezone },
              )
            )
          }
          control={
            <div className="flex items-center gap-2">
              {schedule.mode === 'fixed' ? (
                <TextField
                  label={t('backup.time', 'Time')}
                  isLabelHidden
                  type="time"
                  disabled={!canWrite}
                  defaultValue={schedule.time}
                  className="w-28"
                  onBlur={(event) => {
                    const time = event.target.value;
                    if (/^\d{2}:\d{2}$/u.test(time) && time !== schedule.time) {
                      editSchedule({ time });
                    }
                  }}
                />
              ) : null}
              <Segmented
                label={t('settings.firewall.geoip.when', 'When')}
                disabled={!canWrite}
                value={schedule.mode}
                options={[
                  { value: 'fixed', label: t('backup.modes.fixed', 'At a time') },
                  { value: 'quietest', label: t('backup.modes.quietest', 'Quietest') },
                ]}
                onChange={(mode) => {
                  editSchedule({ mode });
                }}
              />
            </div>
          }
        >
          {schedule.mode === 'quietest' && quiet.profile.length > 0 ? (
            <QuietProfile
              profile={quiet.profile}
              time={quiet.time}
              label={t(
                'settings.firewall.geoip.profile',
                "The house's activity over a typical day; the location data updates at {{time}}",
                { time: quiet.time },
              )}
            />
          ) : undefined}
        </SettingsRow>
      ) : null}

      {problem === undefined ? null : <SettingsNote tone="danger">{problem}</SettingsNote>}
      <SettingsNote>
        {t(
          'settings.firewall.geoip.source',
          'From ip-location-db, public domain (PDDL). It is looked up on this server: no address is sent anywhere.',
        )}
      </SettingsNote>
    </SettingsSection>
  );
}
