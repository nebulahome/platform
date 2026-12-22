/**
 * Every rule the house follows, as the editor's mockup draws them: a table sorted by any of its
 * headings, a page at a time, the page and its size in the address beside the search and the
 * filter.
 *
 * A row opens the editor, growing out of the row; its last run opens the editor on that run, its
 * strip of last runs on the History. Turning one on or off acts at once and can be undone; its
 * menu runs it now, copies it (the copy starts off), exports it or deletes it after asking. The
 * page's own menu imports a file or exports every automation in one. Coming back from the editor,
 * the list shows the automation's row, which flashes once.
 *
 * A house with no automations yet is shown what one is for, where to start, and three to start
 * from.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Outlet, useLocation, useNavigate, useOutlet } from 'react-router';

import type { AutomationView } from '@nebulahome/contracts';
import {
  AppIcon,
  BrowseTile,
  Button,
  cn,
  ConfirmDialog,
  EmptyState,
  GroupLabel,
  NoMatches,
  OverflowMenu,
  playMotion,
  SearchField,
  SortHeader,
  TableFooter,
  TILE_GRID,
  ToggleChip,
  toast,
  type MenuItem,
} from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { text } from '@/i18n/messages';
import { DOCS_LINKS } from '@/lib/docs-links';
import { toMessage, whyFailed } from '@/lib/error-message';
import { signalled } from '@/lib/signalled';
import { useListState } from '@/lib/use-list-state';
import { usePaging } from '@/lib/use-paging';
import {
  deleteAutomation,
  fetchAutomations,
  LIBRARY_QUERY_KEYS,
  updateAutomation,
} from '@/library/api';
import { draftFrom, toCreate } from '@/library/automation-draft';
import {
  AUTOMATION_FILTER_CODEC,
  AUTOMATION_SORTS,
  automationChoices,
  countAutomationStandings,
  isAutomationNarrowing,
  matchesAutomationFilter,
  OPEN_AUTOMATION_FILTER,
  sortAutomations,
  type AutomationSort,
} from '@/library/automation-filters';
import { createWithFreeKey } from '@/library/create-automation';
import { duplicateAutomation } from '@/library/duplicate-automation';
import { automationsFile, saveJsonFile } from '@/library/library-file';
import { runNow } from '@/library/run-now';
import { useRunningAutomations } from '@/live/use-running-automations';
import { AutomationFilterButton } from '@/routes/library/automation-filter';
import {
  AUTOMATION_COLUMNS,
  AutomationRow,
  rectOf,
  type EditorEntry,
  type MorphRect,
} from '@/routes/library/automation-row';
import { STARTERS, type StarterKey } from '@/routes/library/automation-tree/starters';
import { useCatalogueIcons } from '@/routes/library/device-icon';
import { isMorphBox, useMorphHost } from '@/routes/library/editor/stage-morph';
import { LibraryImportFlow, type ImportResult } from '@/routes/library/library-import-flow';
import { LibraryPage } from '@/routes/library/library-page';
import { TablePanel } from '@/routes/library/table-panel';

/** What the editor hands back when it returns to the list. */
type ReturnState = { readonly returnedFrom?: string };

/** The curve the list's rows move along. */
const EASE = 'cubic-bezier(0.16, 1, 0.3, 1)';

/**
 * Moves the rows of a list from where they were to where they are, and fades in the new ones:
 * a filter, a search, a sort or a page that changes the list shows where each row went.
 *
 * @param ids - The rows shown, in order.
 * @returns A ref setter per row.
 */
function useRowMotion(ids: readonly string[]): {
  readonly refOf: (id: string) => (element: HTMLLIElement | null) => void;
  readonly elementOf: (id: string) => HTMLLIElement | undefined;
} {
  const elements = useRef(new Map<string, HTMLLIElement>());
  const boxes = useRef(new Map<string, DOMRect>());
  const key = ids.join(' ');
  const isFirst = useRef(true);

  useLayoutEffect(() => {
    const before = boxes.current;
    const after = new Map<string, DOMRect>();

    for (const [id, element] of elements.current) {
      const box = element.getBoundingClientRect();
      const was = before.get(id);

      after.set(id, box);

      if (isFirst.current) {
        continue;
      }

      if (was === undefined) {
        playMotion(
          element,
          [
            { opacity: 0, scale: '0.97' },
            { opacity: 1, scale: '1' },
          ],
          { duration: 260, easing: EASE },
        );
      } else if (was.top !== box.top || was.left !== box.left) {
        playMotion(
          element,
          [
            { translate: `${String(was.left - box.left)}px ${String(was.top - box.top)}px` },
            { translate: '0 0' },
          ],
          { duration: 380, easing: EASE },
        );
      }
    }

    boxes.current = after;
    isFirst.current = false;
  }, [key]);

  return {
    /**
     * Keeps a row's element.
     *
     * @param id - The row's automation.
     * @returns The ref setter.
     */
    refOf: (id) => (element) => {
      if (element === null) {
        elements.current.delete(id);
      } else {
        elements.current.set(id, element);
      }
    },
    /**
     * A row's element.
     *
     * @param id - The row's automation.
     * @returns The element, while it is shown.
     */
    elementOf: (id) => elements.current.get(id),
  };
}

/**
 * Renders the automations page.
 *
 * @returns The page.
 */
export function AutomationsPage() {
  const { t } = useTranslation();

  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const isEditing = useOutlet() !== null;
  const can = useSession((state) => state.can);
  const canWrite = can('automation:write');
  const [filter, setFilter] = useListState(AUTOMATION_FILTER_CODEC);
  const [deleting, setDeleting] = useState<AutomationView | null>(null);
  const [flashId, setFlashId] = useState<string | null>(null);
  const running = useRunningAutomations((state) => state.running);

  // Which row is writing, rather than a single flag: two rows toggled quickly must each show
  // their own progress, and a shared boolean would put the spinner on both.
  const [busyId, setBusyId] = useState<string | null>(null);

  const automations = useQuery({
    queryKey: LIBRARY_QUERY_KEYS.automations,
    queryFn: signalled(fetchAutomations),
  });

  const items = useMemo(() => automations.data ?? [], [automations.data]);
  const icons = useCatalogueIcons(items.map((automation) => automation.icon));
  const shown = items.filter((automation) => matchesAutomationFilter(automation, filter));
  const paging = usePaging('automations', AUTOMATION_SORTS, shown.length);
  const sorted = sortAutomations(shown, paging.sort, paging.direction);
  const rows = paging.rows(sorted);
  const motion = useRowMotion(rows.map((automation) => automation.id));

  // The editor grows out of a row of the list and closes back onto it: the list owns that, and
  // hands it to the editor through its outlet.
  const [listElement, setListElement] = useState<HTMLDivElement | null>(null);
  const morph = useMorphHost(listElement);

  /** Reads the list again. */
  const reread = async (): Promise<void> => {
    await queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEYS.automations });
  };

  // Back from the editor: the page that holds its row, the row in view, and a flash.
  const returnedFrom = (location.state as ReturnState | null)?.returnedFrom;
  const [handledReturn, setHandledReturn] = useState<string | undefined>(undefined);

  // Adjusted while rendering, so the row flashes from its first frame on the list.
  if (
    returnedFrom !== undefined &&
    automations.data !== undefined &&
    handledReturn !== returnedFrom
  ) {
    setHandledReturn(returnedFrom);
    setFlashId(returnedFrom);
  }

  useEffect(() => {
    if (handledReturn === undefined) {
      return;
    }

    const at = sorted.findIndex((automation) => automation.id === handledReturn);

    const page = at < 0 ? paging.page : Math.floor(at / paging.size) + 1;

    // Once per return: the state is cleared, so a reload does not flash it again. Going to another
    // page clears it as well, and a second move would put the first page back.
    if (page === paging.page) {
      void navigate(location.pathname + location.search, { replace: true, state: null });
    } else {
      paging.setPage(page);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per return
  }, [handledReturn]);

  useEffect(() => {
    if (flashId === null) {
      return undefined;
    }

    motion.elementOf(flashId)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });

    const timer = setTimeout(() => {
      setFlashId(null);
    }, 1100);

    return () => {
      clearTimeout(timer);
    };
  }, [flashId, motion]);

  const toggle = useMutation({
    /**
     * Turns one on or off.
     *
     * @param change - Which, and which way.
     * @param change.automation - The automation.
     * @param change.isEnabled - On or off.
     * @returns It as it now stands.
     */
    mutationFn: async (change: { automation: AutomationView; isEnabled: boolean }) =>
      updateAutomation(change.automation.id, { isEnabled: change.isEnabled }),

    /**
     * Keeps the editor's copy current.
     *
     * @param saved - The automation as it now stands.
     */
    onSuccess: (saved) => {
      // The editor reads the automation under its own key, and opens on whatever that holds.
      queryClient.setQueryData([...LIBRARY_QUERY_KEYS.automations, saved.id], saved);
    },

    /**
     * Says why it did not change.
     *
     * @param error - What went wrong.
     */
    onError: (error) => {
      toast.error({
        title: t('library.automations.notChanged', 'The automation was not changed'),
        ...whyFailed(error),
      });
    },

    /** Clears the row's spinner and reads the list again. */
    onSettled: async () => {
      setBusyId(null);
      await reread();
    },
  });

  const remove = useMutation({
    /**
     * Deletes one, after its row has gone.
     *
     * @param automation - Which.
     */
    mutationFn: async (automation: AutomationView): Promise<void> => {
      const element = motion.elementOf(automation.id);
      const animation =
        element === undefined
          ? null
          : playMotion(
              element,
              [
                { opacity: 1, scale: '1' },
                { opacity: 0, scale: '0.94' },
              ],
              { duration: 200, easing: 'ease-in', fill: 'forwards' },
            );

      await deleteAutomation(automation.id);
      // A hidden tab never finishes an animation: the row goes when it is gone, or soon after.
      await Promise.race([
        animation?.finished.catch(() => undefined),
        new Promise((resolve) => setTimeout(resolve, 260)),
      ]);
      queryClient.removeQueries({
        queryKey: [...LIBRARY_QUERY_KEYS.automations, automation.id],
        exact: true,
      });
    },

    /**
     * Says it is gone.
     *
     * @param result - Nothing.
     * @param automation - Which.
     */
    onSuccess: (result, automation) => {
      toast.success({
        title: t('automationList.deleted', '{{name}} deleted', { name: automation.name }),
        message: t(
          'library.automations.itStopsRunningAtHistory',
          'Past runs remain in history until they expire.',
        ),
      });
    },

    /**
     * Says why it is still there.
     *
     * @param error - What went wrong.
     */
    onError: (error) => {
      toast.error({
        title: t('library.automations.notRemoved', 'The automation was not removed'),
        ...whyFailed(error),
      });
    },

    /** Closes the question and reads the list again. */
    onSettled: async () => {
      setDeleting(null);
      await reread();
    },
  });

  /**
   * Opens the editor on an automation.
   *
   * @param automation - Which.
   * @param entry - Where it grows from, and what it opens with.
   */
  const openEditor = (automation: AutomationView, entry: EditorEntry): void => {
    // Opening before the editor is there, so the list stays in sight until it is.
    if (isMorphBox(entry.morphFrom)) {
      morph.setPhase('opening');
    }

    void navigate(`/automations/${automation.id}`, { state: entry });
  };

  /**
   * Opens the editor on a new automation, from a starter or from nothing.
   *
   * @param morphFrom - Where it grows from.
   * @param starter - The starter it begins as, if any.
   */
  const openNew = (morphFrom: MorphRect, starter?: StarterKey): void => {
    if (isMorphBox(morphFrom)) {
      morph.setPhase('opening');
    }

    void navigate('/automations/new', {
      state: { morphFrom, ...(starter === undefined ? {} : { starter }) },
    });
  };

  /**
   * Copies one, the copy off, under a name and a key nobody has.
   *
   * @param automation - Which.
   */
  const duplicate = async (automation: AutomationView): Promise<void> => {
    try {
      const { copy, name } = await duplicateAutomation(
        automation,
        new Set(items.map((item) => item.name)),
      );

      await reread();
      setFlashId(copy.id);
      toast.success({
        title: t('automationList.duplicated', 'Duplicated'),
        message: t(
          'automationList.duplicatedNote',
          '“{{name}}” starts disabled so the two do not run twice.',
          { name },
        ),
        action: {
          label: t('common.open', 'Open'),
          /** Opens the copy. */
          onSelect: () => {
            const element = motion.elementOf(copy.id);

            openEditor(copy, {
              morphFrom:
                element === undefined ? { left: 0, top: 0, width: 0, height: 0 } : rectOf(element),
            });
          },
        },
      });
    } catch (error: unknown) {
      toast.error({
        title: t('automationList.notDuplicated', 'Could not duplicate automation'),
        ...whyFailed(error),
      });
    }
  };

  /**
   * Saves one as a file.
   *
   * @param automation - Which.
   */
  const exportOne = (automation: AutomationView): void => {
    saveJsonFile(automationsFile([automation]), `${automation.key}.json`);
    toast.success({
      title: t('automationList.exported', 'Exported'),
      message: `${automation.key}.json`,
    });
  };

  /**
   * What a row's menu holds.
   *
   * @param automation - Its automation.
   * @returns The choices.
   */
  const menuOf = (automation: AutomationView): readonly MenuItem[] => [
    {
      label: t('common.open', 'Open'),
      icon: 'arrow-up-right',
      /** Opens it. */
      onSelect: () => {
        const element = motion.elementOf(automation.id);

        openEditor(automation, {
          morphFrom:
            element === undefined ? { left: 0, top: 0, width: 0, height: 0 } : rectOf(element),
        });
      },
    },
    ...(canWrite
      ? [
          {
            label: t('automationList.runNow', 'Run now'),
            icon: 'play' as const,
            /** Runs it now. */
            onSelect: () => {
              void runNow(automation.id);
            },
          },
          {
            label: t('automationList.duplicate', 'Duplicate'),
            icon: 'copy-plus' as const,
            /** Copies it. */
            onSelect: () => {
              void duplicate(automation);
            },
          },
        ]
      : []),
    {
      label: t('automationList.export', 'Export'),
      icon: 'download',
      /** Saves it as a file. */
      onSelect: () => {
        exportOne(automation);
      },
    },
    ...(canWrite
      ? [
          {
            label: t('common.delete', 'Delete'),
            icon: 'trash-2' as const,
            tone: 'danger' as const,
            /** Asks first. */
            onSelect: () => {
              setDeleting(automation);
            },
          },
        ]
      : []),
  ];

  /**
   * A heading that sorts the table, in its heading cell.
   *
   * @param column - The column it sorts by.
   * @param label - The heading.
   * @param className - The cell's classes: when it shows.
   * @returns The cell.
   */
  const sortCell = (column: AutomationSort, label: string, className?: string): ReactNode => {
    return <SortHeader paging={paging} column={column} label={label} className={className} />;
  };

  /**
   * Creates every automation a file brought in, one after another, and says how it went.
   *
   * @param result - What the import produced.
   */
  const importAll = async (result: ImportResult): Promise<void> => {
    if (result.kind !== 'automations') {
      return;
    }

    const failed: string[] = [];

    for (const item of result.items) {
      const body = toCreate(draftFrom(item));

      try {
        if (!body.ok) {
          throw new Error(body.problems.join(' '));
        }

        // eslint-disable-next-line no-await-in-loop -- one at a time, so a big file does not flood the API and the order holds
        await createWithFreeKey(body.body);
      } catch (error: unknown) {
        failed.push(`${item.name}: ${toMessage(error)}`);
      }
    }

    setFilter(OPEN_AUTOMATION_FILTER);
    await reread();

    const imported = result.items.length - failed.length;

    if (failed.length === 0) {
      toast.success({
        title: t('library.automations.imported', {
          count: imported,
          defaultValue_one: '1 automation imported',
          defaultValue_other: '{{count}} automations imported',
        }),
        message: t(
          'automationList.importedNote',
          'Imported automations keep their saved state: disable any you want to review first.',
        ),
      });
    } else {
      toast.warning({
        title: t('library.automations.importedSome', '{{imported}} of {{total}} imported', {
          imported: String(imported),
          total: String(result.items.length),
        }),
        message: failed.slice(0, 3).join(' · '),
      });
    }
  };

  const onCount = items.filter((automation) => automation.isEnabled).length;
  const standingCounts = countAutomationStandings(items);
  const pausedCount = standingCounts.paused;
  const isOnlyPaused = filter.statuses.length === 1 && filter.statuses[0] === 'paused';

  return (
    <>
      {/* Hidden, so out of the focus order, while the editor is open over it and still. */}
      <div
        ref={setListElement}
        data-automation-list
        className={cn(
          'flex min-w-0 grow',
          isEditing && morph.phase === 'idle' ? 'invisible' : undefined,
        )}
      >
        <LibraryImportFlow
          kind="automations"
          takenKeys={items.map((automation) => automation.key)}
          onImport={importAll}
        >
          {(chooseFile) => (
            <LibraryPage
              title={t('library.automations.automations', 'Automations')}
              counted={(count) =>
                t('library.automations.count', {
                  count,
                  defaultValue_one: '{{count}} automation',
                  defaultValue_other: '{{count}} automations',
                })
              }
              count={automations.isPending ? undefined : items.length}
              shownCount={shown.length}
              summary={[
                t('automationList.onCount', {
                  count: onCount,
                  defaultValue_one: '{{count}} enabled',
                  defaultValue_other: '{{count}} enabled',
                }),
              ]}
              tools={
                <>
                  {pausedCount > 0 ? (
                    <ToggleChip
                      isOn={isOnlyPaused}
                      label={t('library.automations.pausedFilter', 'Paused')}
                      count={pausedCount}
                      dot="tag-orange"
                      onToggle={() => {
                        setFilter({
                          ...filter,
                          statuses: isOnlyPaused ? [] : ['paused'],
                        });
                      }}
                    />
                  ) : null}
                  <AutomationFilterButton
                    filter={filter}
                    choices={automationChoices(items)}
                    counts={standingCounts}
                    onChange={setFilter}
                  />
                  <SearchField
                    placeholder={t('library.automations.search', 'Search')}
                    value={filter.search}
                    // On a phone the pill takes what the page's margins, the Filter and the menu leave.
                    className={canWrite ? 'w-[min(27rem,calc(100vw-12rem))]' : ''}
                    action={
                      canWrite ? (
                        <Button
                          size="compact"
                          className="shrink-0"
                          data-opens="/automations/new"
                          onClick={(event) => {
                            openNew(rectOf(event.currentTarget));
                          }}
                        >
                          <AppIcon id="plus" size={14} />
                          {/* A phone keeps the room for the search it sits in: the plus alone, named to a reader. */}
                          <span className="max-sm:sr-only">
                            {t('library.automations.newAutomation', 'New automation')}
                          </span>
                        </Button>
                      ) : undefined
                    }
                    onChange={(search) => {
                      setFilter({ ...filter, search });
                    }}
                  />
                  <OverflowMenu
                    items={[
                      ...(canWrite
                        ? [
                            {
                              label: t('automationList.importFile', 'Import…'),
                              description: t(
                                'automationList.importFileNote',
                                'Automations from a .json file',
                              ),
                              icon: 'upload' as const,
                              onSelect: chooseFile,
                            },
                          ]
                        : []),
                      {
                        label: t('automationList.exportAll', 'Export all'),
                        description: t(
                          'automationList.exportAllNote',
                          'Every automation in one file',
                        ),
                        icon: 'download',
                        /** Saves every automation in one file. */
                        onSelect: () => {
                          saveJsonFile(automationsFile(items), 'automations.json');
                          toast.success({
                            title: t('automationList.exported', 'Exported'),
                            message: 'automations.json',
                          });
                        },
                      },
                    ]}
                  />
                </>
              }
              isPending={automations.isPending}
              error={automations.error}
              isEmpty={items.length === 0}
              empty={
                <div className="mx-auto flex w-full max-w-230 flex-col">
                  <EmptyState
                    icon={<AppIcon id="zap" size={28} />}
                    title={t(
                      'library.automations.createYourFirstAutomation',
                      'Create your first automation',
                    )}
                    description={t(
                      'library.automations.automationLetsTheHouse',
                      'Automate your home by choosing what triggers an action, which conditions must match, and what happens next - for example, turning on lights at sunset or turning off heating when a window opens.',
                    )}
                    action={
                      canWrite ? (
                        <>
                          <Button
                            data-opens="/automations/new"
                            onClick={(event) => {
                              openNew(rectOf(event.currentTarget));
                            }}
                          >
                            <AppIcon id="plus" size={15} />
                            {t('library.automations.newAutomation', 'New automation')}
                          </Button>
                          <Button variant="ghost" onClick={chooseFile}>
                            <AppIcon id="upload" size={15} />
                            {t('automationList.importAFile', 'Import a file')}
                          </Button>
                        </>
                      ) : undefined
                    }
                    learnMoreHref={DOCS_LINKS.automations}
                  />
                  {canWrite ? (
                    <section className="mt-11 flex flex-col gap-3">
                      <GroupLabel as="h3" tone="muted">
                        {t('automationList.startFrom', 'Or start from one of these')}
                      </GroupLabel>
                      <div className={TILE_GRID}>
                        {STARTERS.map((starter) => (
                          <div
                            key={starter.key}
                            data-starter={starter.key}
                            data-opens="/automations/new"
                            className="flex"
                          >
                            <BrowseTile
                              title={text(starter.name)}
                              note={text(starter.description)}
                              icon={starter.icon}
                              onClick={() => {
                                const element = document.querySelector(
                                  `[data-starter="${starter.key}"]`,
                                );

                                openNew(
                                  element === null
                                    ? { left: 0, top: 0, width: 0, height: 0 }
                                    : rectOf(element),
                                  starter.key,
                                );
                              }}
                            />
                          </div>
                        ))}
                      </div>
                    </section>
                  ) : null}
                </div>
              }
            >
              <TablePanel
                columns={AUTOMATION_COLUMNS}
                head={
                  <>
                    {sortCell('name', t('library.automations.name', 'Name'))}
                    {sortCell(
                      'run',
                      t('library.automations.lastRun', 'Last run'),
                      'hidden md:flex',
                    )}
                    <span className="hidden md:block">
                      {t('automationList.lastRuns', 'Last runs')}
                    </span>
                    {sortCell('mode', t('library.automations.mode', 'Mode'), 'hidden md:flex')}
                    {sortCell('enabled', t('automationList.on', 'Enabled'))}
                    <span />
                  </>
                }
                noMatches={
                  shown.length === 0 ? (
                    <NoMatches
                      query={filter.search}
                      onClear={
                        isAutomationNarrowing(filter)
                          ? () => {
                              setFilter(OPEN_AUTOMATION_FILTER);
                            }
                          : undefined
                      }
                    />
                  ) : undefined
                }
                footer={
                  <TableFooter
                    page={paging.page}
                    size={paging.size}
                    total={shown.length}
                    onPage={paging.setPage}
                    onSize={paging.setSize}
                  />
                }
              >
                <ul>
                  {rows.map((automation) => (
                    <AutomationRow
                      key={automation.id}
                      rowRef={motion.refOf(automation.id)}
                      automation={automation}
                      running={running.get(automation.id)}
                      icon={automation.icon === null ? undefined : icons.get(automation.icon)}
                      canWrite={canWrite}
                      isBusy={busyId === automation.id}
                      isFlashing={flashId === automation.id}
                      menu={menuOf(automation)}
                      onOpen={(entry) => {
                        openEditor(automation, entry);
                      }}
                      onToggle={(isEnabled) => {
                        setBusyId(automation.id);
                        toggle.mutate({ automation, isEnabled });
                      }}
                    />
                  ))}
                </ul>
              </TablePanel>

              <ConfirmDialog
                isOpen={deleting !== null}
                onClose={() => {
                  setDeleting(null);
                }}
                title={
                  deleting === null
                    ? t('library.automations.deleteThisAutomation', 'Delete this automation?')
                    : t('library.automations.deleteName', 'Delete {{name}}?', {
                        name: deleting.name,
                      })
                }
                description={t(
                  'library.automations.itStopsRunningAt',
                  'Stops running immediately. Past runs remain in history until they expire.',
                )}
                confirmLabel={t('common.delete', 'Delete')}
                onConfirm={() => {
                  if (deleting !== null) {
                    remove.mutate(deleting);
                  }
                }}
                isBusy={remove.isPending}
              />
            </LibraryPage>
          )}
        </LibraryImportFlow>
      </div>
      <Outlet context={morph} />
    </>
  );
}
