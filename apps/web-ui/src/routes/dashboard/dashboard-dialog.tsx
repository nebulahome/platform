/**
 * Making a dashboard, or changing one: its name and icon, who it is shown to, its file, and
 * removing it.
 *
 * A new dashboard is either named here or read from a file another dashboard was exported to. A
 * file is read in the browser first, so one that is not a dashboard is refused in words before
 * anything is sent, and one that is shows what it brings - its name, its cards, and how many of
 * them name entities or scenes this house does not have, which will say so on their cards.
 *
 * A dashboard is shown to the people it is assigned to - none, some, everyone, the person making
 * it included - and a new one starts assigned to its maker, since that is who wants to see it
 * first. An existing one can be renamed, given an icon, reassigned, exported, or removed.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  dashboardFileName,
  type DashboardDocument,
  type DashboardView,
} from '@nebulahome/contracts';
import { AppIcon, Button, FormMessage, Modal } from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { PeopleField } from '@/components/people-field';
import {
  createDashboard,
  DASHBOARD_QUERY_KEYS,
  deleteDashboard,
  exportDashboard,
  fetchAssignees,
  importDashboard,
  updateDashboard,
} from '@/dashboard/api';
import {
  readDashboardFile,
  saveDashboardFile,
  summariseDashboardFile,
} from '@/dashboard/dashboard-file';
import { allCards } from '@/dashboard/dashboard-layout';
import { toMessage } from '@/lib/error-message';
import { signalled } from '@/lib/signalled';
import { ConfirmRemoval } from '@/routes/library/confirm-removal';
import { NameIconField } from '@/routes/library/name-icon-field';

/**
 * Whether two assignments name the same people, in whatever order.
 *
 * @param left - One.
 * @param right - The other.
 * @returns True when they are the same set.
 */
function sameAssignment(left: readonly string[], right: readonly string[]): boolean {
  const set = new Set(left);

  return left.length === right.length && right.every((id) => set.has(id));
}

/** What the dialog is for: a new dashboard, or one that exists. */
export type DashboardDialogTarget =
  { readonly mode: 'create' } | { readonly mode: 'edit'; readonly dashboard: DashboardView };

/** What the dialog needs. */
export type DashboardDialogProps = {
  /** What it is for; null while it is shut. */
  readonly target: DashboardDialogTarget | null;
  readonly onClose: () => void;

  /** Whether this house has an entity at an address, for a file's preview. */
  readonly hasEntity: (entityId: string) => boolean;

  /** Whether this house has a scene with an id, for a file's preview. */
  readonly hasScene: (sceneId: string) => boolean;

  /** Whether this house has an area with a key, for a file's preview. */
  readonly hasArea?: (areaKey: string) => boolean;

  /** Whether this house has a tag with a key, for a file's preview. */
  readonly hasTag?: (tagKey: string) => boolean;

  /** Told of a dashboard made or changed, once the list has it. */
  readonly onSaved: (dashboard: DashboardView) => void;

  /** Told of a dashboard removed, once the list has let go of it. */
  readonly onDeleted: (dashboardId: string) => void;
};

/**
 * Renders the dialog.
 *
 * Mounted afresh for every opening - the page keys it - so it starts from the dashboard as it is.
 *
 * @param props - See {@link DashboardDialogProps}.
 * @returns The dialog.
 */
export function DashboardDialog(props: DashboardDialogProps) {
  const { t } = useTranslation();

  const { target, onClose, hasEntity, hasScene, hasArea, hasTag, onSaved, onDeleted } = props;
  const queryClient = useQueryClient();
  const selfId = useSession((state) => state.user?.id);
  const existing = target?.mode === 'edit' ? target.dashboard : undefined;
  const [name, setName] = useState(existing?.name ?? '');
  const [icon, setIcon] = useState<string | null>(existing?.icon ?? null);
  const [userIds, setUserIds] = useState<readonly string[]>(
    () => existing?.userIds ?? (selfId === undefined ? [] : [selfId]),
  );
  const [file, setFile] = useState<DashboardDocument | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [isConfirming, setConfirming] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const people = useQuery({
    queryKey: DASHBOARD_QUERY_KEYS.assignees,
    queryFn: signalled(fetchAssignees),
    enabled: target !== null,
  });

  /** Reads the lists again: every dashboard, and the ones shown to this person. */
  const refresh = async (): Promise<void> => {
    await queryClient.invalidateQueries({ queryKey: DASHBOARD_QUERY_KEYS.dashboards });
  };

  const save = useMutation({
    /**
     * Makes the dashboard, imports the file, or sends what changed.
     *
     * @returns The dashboard as it now stands.
     */
    mutationFn: async (): Promise<DashboardView> => {
      if (file !== null) {
        const imported = await importDashboard({
          ...file,
          name: name.trim() === '' ? file.name : name.trim(),
          icon,
        });

        // A file carries no people; who it is shown to is set on the dashboard it made.
        return userIds.length === 0
          ? imported
          : updateDashboard(imported.id, { userIds: [...userIds] });
      }

      if (existing === undefined) {
        return createDashboard({ name: name.trim(), icon, userIds: [...userIds] });
      }

      return updateDashboard(existing.id, {
        name: name.trim(),
        icon,
        ...(sameAssignment(userIds, existing.userIds) ? {} : { userIds: [...userIds] }),
      });
    },

    /**
     * Hands the dashboard back once the list has it.
     *
     * @param saved - The dashboard.
     */
    onSuccess: async (saved) => {
      await refresh();
      onSaved(saved);
    },

    /**
     * Says why it could not be saved.
     *
     * @param error - What went wrong.
     */
    onError: (error: unknown) => {
      setProblem(toMessage(error));
    },
  });

  const removing = useMutation({
    /** Removes the dashboard. */
    mutationFn: async (): Promise<void> => {
      if (existing !== undefined) {
        await deleteDashboard(existing.id);
      }
    },

    /** Tells the page once the list has let go of it. */
    onSuccess: async () => {
      await refresh();

      if (existing !== undefined) {
        onDeleted(existing.id);
      }
    },

    /**
     * Says why it could not be removed.
     *
     * @param error - What went wrong.
     */
    onError: (error: unknown) => {
      setConfirming(false);
      setProblem(toMessage(error));
    },
  });

  const exporting = useMutation({
    /**
     * Reads the dashboard out in the file standard and hands it over to be saved.
     *
     * @returns Nothing; the browser saves the file.
     */
    mutationFn: async (): Promise<void> => {
      if (existing !== undefined) {
        saveDashboardFile(await exportDashboard(existing.id), dashboardFileName(existing.name));
      }
    },

    /**
     * Says why it could not be exported.
     *
     * @param error - What went wrong.
     */
    onError: (error: unknown) => {
      setProblem(toMessage(error));
    },
  });

  /**
   * Reads a chosen file.
   *
   * @param chosen - The file.
   */
  const readFile = async (chosen: File): Promise<void> => {
    const reading = readDashboardFile(await chosen.text());

    if (!reading.ok) {
      setFile(null);
      setProblem(reading.problem);

      return;
    }

    setProblem(null);
    setFile(reading.document);
    setName(reading.document.name);
    setIcon(reading.document.icon);
  };

  /** Saves, unless the name is blank. */
  const submit = (): void => {
    if (name.trim() === '' && file === null) {
      setProblem(t('dashboard.dashboardDialog.nameCannotBeBlank', 'The name cannot be blank.'));

      return;
    }

    setProblem(null);
    save.mutate();
  };

  const isBusy = save.isPending || removing.isPending;
  const summary =
    file === null ? null : summariseDashboardFile(file, hasEntity, hasScene, hasArea, hasTag);
  const missingParts =
    summary === null
      ? []
      : [
          summary.missing.entities > 0
            ? t('dashboard.dashboardDialog.missingEntities', {
                count: summary.missing.entities,
                defaultValue_one: '{{count}} entity',
                defaultValue_other: '{{count}} entities',
              })
            : null,
          summary.missing.areas > 0
            ? t('dashboard.dashboardDialog.missingAreas', {
                count: summary.missing.areas,
                defaultValue_one: '{{count}} area',
                defaultValue_other: '{{count}} areas',
              })
            : null,
          summary.missing.tags > 0
            ? t('dashboard.dashboardDialog.missingTags', {
                count: summary.missing.tags,
                defaultValue_one: '{{count}} tag',
                defaultValue_other: '{{count}} tags',
              })
            : null,
          summary.missingScenes > 0
            ? t('dashboard.dashboardDialog.missingScenes', {
                count: summary.missingScenes,
                defaultValue_one: '{{count}} scene',
                defaultValue_other: '{{count}} scenes',
              })
            : null,
        ].filter((part): part is string => part !== null);
  const missing =
    summary === null
      ? 0
      : summary.missing.entities +
        summary.missing.areas +
        summary.missing.tags +
        summary.missingScenes;

  return (
    <Modal
      isOpen={target !== null}
      onClose={onClose}
      closesOnBackdrop={false}
      title={
        existing === undefined
          ? t('dashboard.dashboardDialog.newDashboard', 'New dashboard')
          : t('dashboard.dashboardDialog.dashboard', 'Dashboard')
      }
      description={
        existing === undefined
          ? t(
              'dashboard.dashboardDialog.pageOfCardsShown',
              'A page of cards, shown on the Dashboards page of everyone it is assigned to.',
            )
          : t(
              'dashboard.dashboardDialog.itsNameAndIcon',
              'Its name and icon, who it is shown to, its file, and removing it.',
            )
      }
      footer={
        isConfirming && existing !== undefined ? (
          <ConfirmRemoval
            question={t('dashboard.dashboardDialog.removeQuestion', {
              name: existing.name,
              count: allCards(existing.layout).length,
              defaultValue_one:
                'Remove {{name}} and its {{count}} card, for everyone it is shown to?',
              defaultValue_other:
                'Remove {{name}} and its {{count}} cards, for everyone it is shown to?',
            })}
            isBusy={removing.isPending}
            onCancel={() => {
              setConfirming(false);
            }}
            onConfirm={() => {
              removing.mutate();
            }}
          />
        ) : (
          <>
            {existing === undefined ? null : (
              <Button
                variant="danger"
                disabled={isBusy}
                className="mr-auto"
                onClick={() => {
                  setProblem(null);
                  setConfirming(true);
                }}
              >
                {t('common.remove', 'Remove')}
              </Button>
            )}
            <Button variant="ghost" disabled={isBusy} onClick={onClose}>
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button isBusy={save.isPending} disabled={removing.isPending} onClick={submit}>
              {existing !== undefined
                ? t('common.save', 'Save')
                : file === null
                  ? t('common.create', 'Create')
                  : t('dashboard.dashboardDialog.import', 'Import')}
            </Button>
          </>
        )
      }
    >
      <div className="flex flex-col gap-4">
        <NameIconField
          value={name}
          required
          onChange={setName}
          icon={icon}
          onIconChange={(view) => {
            setIcon(view.id);
          }}
        />

        <PeopleField
          legend={t('dashboard.assigneeField.shownTo', 'Shown to')}
          people={people.data ?? []}
          value={userIds}
          onChange={setUserIds}
          selfId={selfId}
          isPending={people.isPending}
          summary={(ids) =>
            ids.length === 0
              ? t('dashboard.assigneeField.nobodySeesItYet', 'Nobody sees it yet.')
              : t('dashboard.assigneeField.peopleSeeIt', {
                  count: ids.length,
                  defaultValue_one: '{{count}} person sees it on their Dashboards page.',
                  defaultValue_other: '{{count}} people see it on their Dashboards page.',
                })
          }
        />

        {existing === undefined ? (
          <div className="flex flex-col gap-2.5 rounded-panel border border-dashed border-border-strong p-3.5">
            <div className="flex items-center justify-between gap-3">
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="text-ui font-medium">
                  {t('dashboard.dashboardDialog.startFromAFile', 'Start from a file')}
                </span>
                <span className="text-caption text-foreground-subtle">
                  {t(
                    'dashboard.dashboardDialog.dashboardExportedFromHere',
                    'A dashboard exported from here or from another house.',
                  )}
                </span>
              </span>
              <Button
                variant="ghost"
                size="compact"
                className="shrink-0 whitespace-nowrap"
                disabled={isBusy}
                onClick={() => fileInput.current?.click()}
              >
                <AppIcon id="upload" size={14} />
                {t('dashboard.dashboardDialog.chooseAFile', 'Choose a file')}
              </Button>
              <input
                ref={fileInput}
                type="file"
                accept=".json,application/json"
                className="sr-only"
                tabIndex={-1}
                aria-hidden="true"
                onChange={(event) => {
                  const chosen = event.target.files?.[0];

                  event.target.value = '';

                  if (chosen !== undefined) {
                    void readFile(chosen);
                  }
                }}
              />
            </div>
            {summary === null ? null : (
              <p role="status" className="text-caption text-foreground-muted">
                {missing === 0
                  ? t('dashboard.dashboardDialog.allFound', {
                      count: summary.cards,
                      defaultValue_one: '{{count}} card, for something this house has.',
                      defaultValue_other: '{{count}} cards, all of them for things this house has.',
                    })
                  : t('dashboard.dashboardDialog.someMissingBreakdown', {
                      count: summary.cards,
                      items: missingParts.join(', '),
                      defaultValue_one: '{{count}} card; missing from this house: {{items}}.',
                      defaultValue_other: '{{count}} cards; missing from this house: {{items}}.',
                    })}
              </p>
            )}
          </div>
        ) : (
          <div className="flex items-center justify-between gap-3 rounded-panel border border-border p-3.5">
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="text-ui font-medium">
                {t('dashboard.dashboardDialog.exportAsAFile', 'Export as a file')}
              </span>
              <span className="truncate text-caption text-foreground-subtle">
                {t(
                  'dashboard.dashboardDialog.nameToKeepOr',
                  '{{name}}, to keep or to import elsewhere.',
                  { name: dashboardFileName(existing.name) },
                )}
              </span>
            </span>
            <Button
              variant="ghost"
              size="compact"
              isBusy={exporting.isPending}
              disabled={isBusy}
              onClick={() => {
                setProblem(null);
                exporting.mutate();
              }}
            >
              <AppIcon id="download" size={14} />
              {t('dashboard.dashboardDialog.export', 'Export')}
            </Button>
          </div>
        )}

        {problem === null ? null : <FormMessage>{problem}</FormMessage>}
      </div>
    </Modal>
  );
}
