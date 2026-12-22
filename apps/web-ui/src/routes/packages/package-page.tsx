/**
 * One package: who it is, how it stands, what it needs and what needs it, and its own page.
 *
 * As the board draws a detail page: the way back, the package's logo, name and line, its state as a
 * Pill with its version and whether it is part of the platform, its actions on the right - then the
 * tabs. Overview opens with the health strip (Runtime, Needs, Used by, Updates), then what it
 * provides and About; Configuration is the settings its `setup.json` asks for; Log is its process's
 * output, for a package that runs one.
 *
 * A package with a page of its own is opened from here - Open, while it runs - and from the sidebar
 * when it asks for an entry there; the page is its own address, `/packages/<id>/app`. Start, Stop
 * and Restart are for whoever may configure packages; Update and Remove for whoever may install
 * them. A package that is part of the platform is never removed, only restarted, and the page says
 * so rather than offering a button that would be refused. Stopping a package others need asks
 * first, naming them: they stop with it.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router';

import type { ApiPackageDetail } from '@nebulahome/contracts';
import {
  AppIcon,
  Button,
  DetailHero,
  FormMessage,
  HeroFact,
  Modal,
  OverflowMenu,
  Pill,
  Switch,
  TabPanel,
  Tabs,
  toast,
  type MenuItem,
} from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { LogViewer } from '@/components/log-viewer';
import {
  controlPackage,
  fetchAvailablePackages,
  fetchPackage,
  fetchPackageLogs,
  PACKAGE_QUERY_KEYS,
  removePackage,
} from '@/extensions/api';
import { listed } from '@/extensions/package-health';
import { packageAppPath } from '@/extensions/package-paths';
import { usePackageUpdate } from '@/extensions/use-package-update';
import { useInstalledPackages } from '@/extensions/use-packages';
import { text } from '@/i18n/messages';
import { toMessage, whyFailed } from '@/lib/error-message';
import { isWaiting } from '@/lib/is-waiting';
import { signalled } from '@/lib/signalled';
import { useTab } from '@/lib/use-tab';
import { fetchDevices, LIBRARY_QUERY_KEYS } from '@/library/api';
import { BackLink, DetailFrame } from '@/routes/library/detail-page';
import { RemovalBody, useRemovalPreview } from '@/routes/library/device-removal';
import { useTrustPrompt } from '@/routes/library/trust-prompt';
import { PackageConfiguration } from '@/routes/packages/package-configuration';
import { PackageOverview } from '@/routes/packages/package-overview';
import { PACKAGE_STATE_OF, PackageLogo } from '@/routes/packages/package-tile';

/** The tabs of the page; the first is the page itself. */
const TABS = ['overview', 'configuration', 'log'] as const;

/** One tab. */
type PackageTab = (typeof TABS)[number];

/** What the removal dialog needs. */
type RemoveDialogProps = {
  readonly found: ApiPackageDetail | null;
  readonly onClose: () => void;
  readonly onRemoved: () => void;
};

/**
 * Asks before a package goes, and whether what it kept goes with it. An alias reading one of its
 * entities holds it back, as it does for an integration's devices.
 *
 * @param props - See {@link RemoveDialogProps}.
 * @returns The dialog.
 */
function RemoveDialog(props: RemoveDialogProps) {
  const { t } = useTranslation();

  const { found, onClose, onRemoved } = props;
  const [isDataRemoved, setDataRemoved] = useState(false);
  const devices = useQuery({
    queryKey: LIBRARY_QUERY_KEYS.devices,
    queryFn: signalled(fetchDevices),
    enabled: found !== null,
  });
  const deviceIds = (devices.data ?? []).flatMap((device) =>
    device.vendorId === found?.id ? [device.id] : [],
  );
  const preview = useRemovalPreview(found === null ? null : deviceIds);
  const removal = preview.data;
  const isBlocked = (removal?.blockedBy.aliases.length ?? 0) > 0;
  const remove = useMutation({
    /**
     * Removes it.
     *
     * @returns Nothing.
     */
    mutationFn: async () => removePackage(found?.id ?? '', isDataRemoved),
    onSuccess: onRemoved,
  });

  return (
    <Modal
      isOpen={found !== null}
      onClose={onClose}
      size="small"
      title={t('packages.package.removeName', 'Remove {{name}}?', { name: found?.name ?? '' })}
      description={
        found === null
          ? undefined
          : t('packages.package.removeTakes', {
              devices: t('packages.package.devices', {
                count: found.deviceCount,
                defaultValue_one: '{{count}} device',
                defaultValue_other: '{{count}} devices',
              }),
              entities: t('packages.package.entities', {
                count: found.entityCount,
                defaultValue_one: '{{count}} entity',
                defaultValue_other: '{{count}} entities',
              }),
              defaultValue:
                'Its {{devices}} and {{entities}} go with it; its cards stay on the dashboards and say it is not installed.',
            })
      }
      footer={
        <>
          <Button variant="ghost" disabled={remove.isPending} onClick={onClose}>
            {t('common.cancel', 'Cancel')}
          </Button>
          <Button
            variant="danger"
            isBusy={remove.isPending}
            disabled={isBlocked || isWaiting(devices, preview)}
            onClick={() => {
              remove.mutate();
            }}
          >
            {t('common.remove', 'Remove')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3 text-ui">
          <span aria-hidden="true">
            {t('packages.package.deleteWhatItKept', 'Delete what it kept, too')}
          </span>
          <Switch
            label={t('packages.package.deleteWhatItKept', 'Delete what it kept, too')}
            isOn={isDataRemoved}
            onChange={setDataRemoved}
          />
        </div>
        <p className="text-caption text-foreground-subtle">
          {isDataRemoved
            ? t(
                'packages.package.itsDataFolderIs',
                'Its data and its containers’ data are deleted: installing it again starts from nothing.',
              )
            : t(
                'packages.package.itsDataFolderIs2',
                'Its data and its containers’ data are kept: installing it again picks up where it left off.',
              )}
        </p>
        <RemovalBody
          removal={removal}
          // Which devices are its own is read first: without them nothing is asked.
          preview={devices.data === undefined ? devices : preview}
          asked={deviceIds}
        />
        {remove.error === null ? null : <FormMessage>{toMessage(remove.error)}</FormMessage>}
      </div>
    </Modal>
  );
}

/**
 * Renders one package's page.
 *
 * @returns The page.
 */
export function PackagePage() {
  const { t } = useTranslation();

  const { packageId = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const can = useSession((state) => state.can);
  const canConfigure = can('package:configure');
  const canInstall = can('package:install');
  const [isRemoving, setRemoving] = useState(false);
  const [isStopAsked, setStopAsked] = useState(false);
  const [tab, setTab] = useTab<PackageTab>(TABS);

  const detail = useQuery({
    queryKey: PACKAGE_QUERY_KEYS.one(packageId),

    /**
     * Reads the package.
     *
     * @param context - The query's abort signal.
     * @param context.signal - Cancels the request.
     * @returns The package.
     */
    queryFn: async ({ signal }) => fetchPackage(packageId, signal),
  });
  const { packages } = useInstalledPackages();
  const available = useQuery({
    queryKey: PACKAGE_QUERY_KEYS.available,
    staleTime: 5 * 60_000,
    queryFn: signalled(fetchAvailablePackages),
  });

  /** Reads everything about packages again, after something was done to this one. */
  const settle = (): void => {
    void queryClient.invalidateQueries({ queryKey: PACKAGE_QUERY_KEYS.all });
  };

  /** What the package is called in a toast. */
  const shownName = detail.data?.name ?? packageId;

  const control = useMutation({
    /**
     * Starts, stops or restarts it.
     *
     * @param action - Which.
     * @returns It, as it now is.
     */
    mutationFn: async (action: 'start' | 'stop' | 'restart') => controlPackage(packageId, action),
    onSettled: settle,

    /**
     * Says what it did.
     *
     * @param unused - The package as it now is.
     * @param action - What was done.
     */
    onSuccess: (unused, action) => {
      toast.success({
        title:
          action === 'start'
            ? t('packages.packagePage.started', '{{name}} started', { name: shownName })
            : action === 'stop'
              ? t('packages.packagePage.stopped', '{{name}} stopped', { name: shownName })
              : t('packages.packagePage.restarted', '{{name}} restarted', { name: shownName }),
      });
    },

    /**
     * Says why it did not work.
     *
     * @param error - What the server answered.
     */
    onError: (error) => {
      toast.error({
        title: t('packages.packagePage.controlFailed', 'Couldn’t control {{name}}', {
          name: shownName,
        }),
        ...whyFailed(error),
      });
    },
  });
  const trust = useTrustPrompt();
  const update = usePackageUpdate(packageId, (done) => {
    toast.success({
      title: t('packages.packagePage.updated', '{{name}} updated', { name: shownName }),
      message: t('packages.packagePage.updatedTo', 'It runs {{version}} now.', {
        version: done.version,
      }),
    });
  });

  /**
   * Says why an update did not work.
   *
   * @param error - What the server answered.
   */
  const updateFailed = (error: unknown): void => {
    toast.error({
      title: t('packages.packagePage.updateFailed', 'Couldn’t update {{name}}', {
        name: shownName,
      }),
      ...whyFailed(error),
    });
  };

  /** Updates or reinstalls it, asking first when the API holds the release back. */
  const startUpdate = (): void => {
    update.mutate(false, {
      /**
       * Asks the owner when the API asks for them, else says what failed.
       *
       * @param error - What failed.
       */
      onError: (error) => {
        const subject = {
          kind: 'package',
          id: packageId,
          name: shownName,
          publisher: detail.data?.repository?.split('/')[0] ?? null,
          isUpdate: true,
        } as const;
        const isAsked = trust.ask(error, subject, () => {
          update.mutate(true, { onError: updateFailed });
        });

        if (!isAsked) {
          updateFailed(error);
        }
      },
    });
  };

  const found = detail.data;
  // What it is, from the list the rail has read, while the rest of it is.
  const known = found ?? packages.find((each) => each.id === packageId);
  const offered = available.data?.items.find((each) => each.id === packageId);
  const newer = offered?.hasUpdate === true ? offered.latest?.version : undefined;
  // Another build of the version installed, in the platform's local folder.
  const hasNewBuild = newer === undefined && offered?.hasNewBuild === true;
  const isUp = found?.state === 'running' || found?.state === 'starting';
  const hasSetup = found?.setup !== null && found?.setup !== undefined;
  const hasLog = found?.runtime === 'node';
  const dependents = found?.usedBy ?? [];
  const hasPage = found?.ui?.page === true;
  const shownTab: PackageTab =
    (tab === 'configuration' && !hasSetup) || (tab === 'log' && !hasLog) ? 'overview' : tab;

  /** Stops it, asking first when something needs it. */
  const stop = (): void => {
    if (dependents.length > 0) {
      setStopAsked(true);
    } else {
      control.mutate('stop');
    }
  };

  const menu: MenuItem[] =
    found === undefined
      ? []
      : [
          ...(canInstall && newer !== undefined
            ? [
                {
                  label: t('packages.package.updateToVnewer', 'Update to v{{newer}}', { newer }),
                  icon: 'circle-arrow-up' as const,
                  disabled: update.isPending,
                  /** Installs the newer release. */
                  onSelect: () => {
                    startUpdate();
                  },
                },
              ]
            : []),
          ...(canInstall && hasNewBuild
            ? [
                {
                  label: t('packages.package.reinstall', 'Reinstall'),
                  description: t(
                    'packages.package.buildInTheLocal',
                    'The build in the local folder',
                  ),
                  icon: 'rotate-ccw' as const,
                  disabled: update.isPending,
                  /** Installs the rebuild of the same version. */
                  onSelect: () => {
                    startUpdate();
                  },
                },
              ]
            : []),
          ...(canConfigure && isUp
            ? [
                {
                  label: t('packages.package.restart', 'Restart'),
                  icon: 'rotate-ccw' as const,
                  /** Restarts it. */
                  onSelect: () => {
                    control.mutate('restart');
                  },
                },
              ]
            : []),
          ...(canConfigure && isUp
            ? [
                {
                  label: t('packages.package.stop', 'Stop'),
                  icon: 'square' as const,
                  onSelect: stop,
                },
              ]
            : []),
          ...(canInstall
            ? [
                {
                  label: t('common.remove', 'Remove'),
                  icon: 'trash-2' as const,
                  tone: 'danger' as const,
                  disabled: dependents.length > 0,
                  disabledReason: t('packages.package.needIt', {
                    count: dependents.length,
                    names: listed(dependents.map((each) => each.name)),
                    defaultValue_one: '{{names}} needs it',
                    defaultValue_other: '{{names}} need it',
                  }),
                  /** Asks first, and whether what it kept goes with it. */
                  onSelect: () => {
                    setRemoving(true);
                  },
                },
              ]
            : []),
        ];

  const state = found === undefined ? null : PACKAGE_STATE_OF[found.state];

  return (
    <>
      <DetailFrame
        isPending={detail.isPending}
        error={detail.error}
        isFilled={shownTab === 'log'}
        hero={
          <DetailHero
            back={<BackLink to="/packages">{t('packages.package.packages', 'Packages')}</BackLink>}
            mark={known === undefined ? undefined : <PackageLogo found={known} size={56} />}
            title={known?.name ?? packageId}
            description={found?.description}
            facts={
              found === undefined || state === null ? undefined : (
                <>
                  <Pill tone={state.tone}>{text(state.label)}</Pill>
                  <HeroFact>
                    {t('packages.package.vversion', 'v{{version}}', { version: found.version })}
                  </HeroFact>
                  {found.source === 'local' ? (
                    <HeroFact icon="hard-drive">
                      {t('packages.package.localFile', 'Local file')}
                    </HeroFact>
                  ) : null}
                </>
              )
            }
            actions={
              found === undefined ? undefined : (
                <>
                  {canConfigure && !isUp ? (
                    <Button
                      isBusy={control.isPending && control.variables === 'start'}
                      onClick={() => {
                        control.mutate('start');
                      }}
                    >
                      <AppIcon id="play" size={15} />
                      {t('packages.package.start', 'Start')}
                    </Button>
                  ) : null}
                  {hasPage ? (
                    <Button
                      variant={isUp ? 'primary' : 'ghost'}
                      disabled={found.state !== 'running'}
                      title={
                        found.state === 'running'
                          ? undefined
                          : t('packages.package.itsPageOpensWhile', 'Its page opens while it runs')
                      }
                      onClick={() => {
                        void navigate(packageAppPath(found.id));
                      }}
                    >
                      {t('packages.package.open', 'Open')}
                    </Button>
                  ) : null}
                  <OverflowMenu items={menu} />
                </>
              )
            }
            tabs={
              found === undefined ? undefined : (
                <Tabs
                  label={found.name}
                  idPrefix="package"
                  value={shownTab}
                  onChange={setTab}
                  items={[
                    { id: 'overview', label: t('packages.package.overview', 'Overview') },
                    ...(hasSetup
                      ? [
                          {
                            id: 'configuration' as const,
                            label: t('packages.package.configuration', 'Configuration'),
                          },
                        ]
                      : []),
                    ...(hasLog
                      ? [{ id: 'log' as const, label: t('packages.package.log', 'Log') }]
                      : []),
                  ]}
                />
              )
            }
          />
        }
      >
        {found === undefined ? null : (
          <>
            {shownTab === 'overview' ? (
              <TabPanel idPrefix="package" id="overview">
                <PackageOverview
                  found={found}
                  newer={newer}
                  hasNewBuild={hasNewBuild}
                  isOffered={available.data === undefined ? null : offered !== undefined}
                  isUpdating={update.isPending}
                  {...(canInstall
                    ? {
                        /** Updates it, or reinstalls the rebuild. */
                        onUpdate: () => {
                          startUpdate();
                        },
                      }
                    : {})}
                  {...(hasLog
                    ? {
                        /** Opens its log. */
                        onOpenLog: () => {
                          setTab('log');
                        },
                      }
                    : {})}
                />
              </TabPanel>
            ) : null}

            {shownTab === 'configuration' ? (
              <TabPanel idPrefix="package" id="configuration">
                <PackageConfiguration
                  key={found.updatedAt.toString()}
                  found={found}
                  canConfigure={canConfigure}
                  onSaved={settle}
                />
              </TabPanel>
            ) : null}

            {shownTab === 'log' ? (
              <TabPanel idPrefix="package" id="log" className="flex min-h-0 grow flex-col">
                <LogViewer
                  title={t('packages.package.log', 'Log')}
                  isFilled
                  queryKey={PACKAGE_QUERY_KEYS.logs(found.id)}
                  fileName={`package-${found.id}`}
                  read={async (tail, since, signal) =>
                    fetchPackageLogs(found.id, tail, since, signal)
                  }
                />
              </TabPanel>
            ) : null}
          </>
        )}
      </DetailFrame>

      {isRemoving && found !== undefined ? (
        <RemoveDialog
          found={found}
          onClose={() => {
            setRemoving(false);
          }}
          onRemoved={() => {
            setRemoving(false);
            settle();
            void navigate('/packages');
          }}
        />
      ) : null}

      <Modal
        isOpen={isStopAsked}
        onClose={() => {
          setStopAsked(false);
        }}
        size="small"
        title={t('packages.package.stopName', 'Stop {{name}}?', { name: found?.name ?? '' })}
        description={t('packages.package.stopsWithIt', {
          count: dependents.length,
          names: listed(dependents.map((each) => each.name)),
          defaultValue_one: '{{names}} needs it, and stops with it until it is started again.',
          defaultValue_other: '{{names}} need it, and stop with it until it is started again.',
        })}
        footer={
          <>
            <Button
              variant="ghost"
              onClick={() => {
                setStopAsked(false);
              }}
            >
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                setStopAsked(false);
                control.mutate('stop');
              }}
            >
              {t('packages.package.stop', 'Stop')}
            </Button>
          </>
        }
      >
        <span className="sr-only">
          {t('packages.package.stoppingItStopsWhat', 'Stopping it stops what needs it.')}
        </span>
      </Modal>
      {trust.prompt}
    </>
  );
}
