/**
 * Dedicated Approvals Queue (`Settings > People > Users > Approvals`).
 *
 * Uses server-side cursor pagination with search, status (`All` / `Ready` / `Conflicts`), and
 * group filters. Implements the approved v6.1 fixed-rail row layout (`24px | minmax(0,1fr) |
 * 156px | 96px` on desktop) with a single aligned `Resolve...` / `Review...` action button per
 * row, bulk approval/decline strictly excluding conflicts, and the `ApprovalReviewModal` with
 * `1 / N` cycling.
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import type { SsoApprovalStatusFilter, SsoIdentityView } from '@nebulahome/contracts';
import {
  AppIcon,
  Badge,
  Button,
  buttonFace,
  Card,
  CheckMark,
  Chip,
  cn,
  FormMessage,
  IconWell,
  Loading,
  Note,
  Pill,
  SearchField,
  SelectField,
  ToggleChip,
  toast,
} from '@nebulahome/ui';

import { Avatar } from '@/components/avatar';
import { toMessage } from '@/lib/error-message';
import { relativeTime } from '@/lib/format-time';
import { roleName } from '@/lib/role-names';
import { signalled } from '@/lib/signalled';
import { useDebounced } from '@/lib/use-debounced';
import { ApprovalReviewModal } from '@/routes/settings/people/approval-review-modal';
import { invalidatePeopleQueries, providerLabelOf } from '@/routes/settings/people/people-helpers';
import { SettingsPage } from '@/routes/settings/settings-ui';
import {
  PasswordConfirmModal,
  usePasswordConfirm,
} from '@/routes/settings/sso/password-confirm-modal';
import {
  bulkSsoApprovals,
  fetchSsoApprovals,
  fetchSsoOverview,
  SETTINGS_QUERY_KEYS,
} from '@/settings/api';

/** Page size requested per cursor slice. */
const QUEUE_PAGE_SIZE = 8;

/**
 * Formats the amber conflict reason pill shown beside a colliding request's display name.
 *
 * @param item - Conflicting identity record.
 * @param usernameText - Localized label for a username collision.
 * @param emailText - Localized label for an email collision.
 * @returns Short status label.
 */
function conflictReasonText(
  item: SsoIdentityView,
  usernameText: string,
  emailText: string,
): string {
  return item.conflictUser?.matchedBy === 'username' ? usernameText : emailText;
}

/**
 * Renders the Approvals Queue page.
 *
 * @returns The approvals screen.
 */
export function ApprovalsQueuePage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const confirm = usePasswordConfirm();

  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounced(search.trim(), 200);
  const [status, setStatus] = useState<SsoApprovalStatusFilter>('all');
  const [group, setGroup] = useState('');
  const [cursorStack, setCursorStack] = useState<readonly (string | undefined)[]>([undefined]);
  const [pageIndex, setPageIndex] = useState(0);
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [reviewId, setReviewId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const currentCursor = cursorStack[pageIndex];

  const overviewQuery = useQuery({
    queryKey: SETTINGS_QUERY_KEYS.sso,
    queryFn: signalled(fetchSsoOverview),
  });

  const approvalsQuery = useQuery({
    queryKey: [
      ...SETTINGS_QUERY_KEYS.ssoApprovals,
      { q: debouncedSearch, status, group, cursor: currentCursor ?? null, limit: QUEUE_PAGE_SIZE },
    ],
    queryFn: signalled(async (signal) =>
      fetchSsoApprovals(
        {
          status,
          limit: QUEUE_PAGE_SIZE,
          ...(debouncedSearch === '' ? {} : { q: debouncedSearch }),
          ...(group === '' ? {} : { group }),
          ...(currentCursor === undefined ? {} : { cursor: currentCursor }),
        },
        signal,
      ),
    ),
    // The search field is under what was read: it stays while the next answer is on its way.
    placeholderData: keepPreviousData,
  });

  const providerLabel = providerLabelOf(
    overviewQuery.data,
    t('settings.sso.defaultProvider', 'Identity provider'),
  );
  const counts = approvalsQuery.data?.counts ?? { total: 0, ready: 0, conflicts: 0 };
  const items = approvalsQuery.data?.items ?? [];
  const availableGroups = approvalsQuery.data?.groups ?? [];
  const nextCursor = approvalsQuery.data?.nextCursor;

  // Keep conflicts above ready items when viewing the combined page so collisions stay visible.
  const ordered = [...items].sort(
    (left, right) => (right.conflictUser !== null ? 1 : 0) - (left.conflictUser !== null ? 1 : 0),
  );
  const selectableReady = ordered.filter((item) => item.conflictUser === null);
  const validSelected = selectableReady
    .filter((item) => selectedIds.has(item.id))
    .map((item) => item.id);
  const allReadySelected =
    selectableReady.length > 0 && validSelected.length === selectableReady.length;

  /** Resets pagination and selection whenever a filter changes. */
  const resetPaging = (): void => {
    setCursorStack([undefined]);
    setPageIndex(0);
    setSelectedIds(new Set());
    setActionError(null);
  };

  const bulkMutation = useMutation({
    /**
     * Bulk approves (ready items only) or declines selected requests.
     *
     * @param action - `'approve'` or `'decline'`.
     * @returns Bulk result summary.
     */
    mutationFn: async (action: 'approve' | 'decline') =>
      bulkSsoApprovals({
        action,
        identityIds: validSelected,
      }),
    /**
     * Refreshes counts, clears selection, and shows feedback.
     *
     * @param result - Bulk operation summary from the API.
     */
    onSuccess: async (result) => {
      await invalidatePeopleQueries(queryClient);
      setSelectedIds(new Set());
      setActionError(null);
      const count = result.processedIds.length;

      toast.success({
        title:
          result.action === 'approve'
            ? t('people.approvals.bulkApprovedTitle', 'Requests approved')
            : t('people.approvals.bulkDeclinedTitle', 'Requests declined'),
        message:
          result.action === 'approve'
            ? t('people.approvals.bulkApprovedDetail', {
                count,
                defaultValue_one: '{{count}} account created.',
                defaultValue_other: '{{count}} accounts created.',
              })
            : t('people.approvals.bulkDeclinedDetail', {
                count,
                defaultValue_one: '{{count}} request moved to Declined.',
                defaultValue_other: '{{count}} requests moved to Declined.',
              }),
      });
    },
    /**
     * Displays bulk failure inline above the queue.
     *
     * @param failure - Error thrown by the API client.
     */
    onError: (failure: unknown) => {
      setActionError(toMessage(failure));
    },
  });

  /**
   * Toggles selection for a single ready row.
   *
   * @param id - Identity id to toggle.
   */
  const toggleRow = (id: string): void => {
    setSelectedIds((previous) => {
      const next = new Set(previous);

      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }

      return next;
    });
  };

  /** Selects or clears every ready item on the current page (never conflicts). */
  const toggleAllReady = (): void => {
    if (allReadySelected) {
      setSelectedIds(new Set());

      return;
    }

    setSelectedIds(new Set(selectableReady.map((item) => item.id)));
  };

  const hasFilters = debouncedSearch !== '' || status !== 'all' || group !== '';
  const fromRow = ordered.length === 0 ? 0 : pageIndex * QUEUE_PAGE_SIZE + 1;
  const toRow = pageIndex * QUEUE_PAGE_SIZE + ordered.length;
  const totalForFilter =
    status === 'ready' ? counts.ready : status === 'conflicts' ? counts.conflicts : counts.total;
  const showPager = pageIndex > 0 || nextCursor !== undefined;

  return (
    <SettingsPage
      path="/settings/people/users"
      sub={{
        icon: 'user-round-check',
        title: t('people.approvals.title', 'Approvals'),
        description: t(
          'people.approvals.subtitle',
          'Sign-in requests from {{provider}} waiting for your review.',
          { provider: providerLabel },
        ),
      }}
      badge={
        approvalsQuery.data === undefined ? undefined : counts.total > 0 ? (
          <Badge tone={counts.conflicts > 0 ? 'warning' : 'accent'}>
            {t('people.approvals.waitingBadge', '{{count}} waiting', { count: counts.total })}
          </Badge>
        ) : (
          <Badge tone="success">{t('people.approvals.allClear', 'All clear')}</Badge>
        )
      }
    >
      {approvalsQuery.isPending ? (
        <Loading size="page" />
      ) : approvalsQuery.isError ? (
        <Note tone="danger">{toMessage(approvalsQuery.error)}</Note>
      ) : counts.total === 0 && !hasFilters ? (
        <Card className="flex flex-col items-center gap-3 px-6 py-10 text-center">
          <IconWell size={44} tone="success">
            <AppIcon id="circle-check" size={22} />
          </IconWell>
          <div className="flex flex-col gap-1">
            <h3 className="text-title font-medium text-foreground">
              {t('people.approvals.emptyTitle', 'No sign-in requests waiting')}
            </h3>
            <p className="text-ui-sm text-foreground-subtle">
              {t('people.approvals.emptyDetail', 'Everyone from {{provider}} has been reviewed.', {
                provider: providerLabel,
              })}
            </p>
          </div>
          <Link to="/settings/people/users" className={buttonFace({ variant: 'ghost' })}>
            {t('people.approvals.backToUsers', 'Back to Users')}
          </Link>
        </Card>
      ) : (
        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <SearchField
              look="pill"
              label={t('people.approvals.searchLabel', 'Search requests')}
              placeholder={t(
                'people.approvals.searchPlaceholder',
                'Search requests by name, email or group…',
              )}
              value={search}
              onChange={(nextValue) => {
                setSearch(nextValue);
                resetPaging();
              }}
              className="min-w-52 flex-1"
            />

            <div className="flex flex-wrap items-center gap-1">
              <ToggleChip
                isOn={status === 'all'}
                label={t('people.approvals.filterAll', 'All')}
                count={counts.total}
                onToggle={() => {
                  setStatus('all');
                  resetPaging();
                }}
              />
              <ToggleChip
                isOn={status === 'ready'}
                label={t('people.approvals.filterReady', 'Ready')}
                count={counts.ready}
                onToggle={() => {
                  setStatus('ready');
                  resetPaging();
                }}
              />
              <ToggleChip
                isOn={status === 'conflicts'}
                label={t('people.approvals.filterConflicts', 'Conflicts')}
                count={counts.conflicts}
                onToggle={() => {
                  setStatus('conflicts');
                  resetPaging();
                }}
              />
            </div>

            <SelectField
              label={t('people.approvals.groupFilter', 'Group')}
              isLabelHidden
              size="compact"
              className="w-40"
              value={group}
              options={[
                { value: '', label: t('people.approvals.allGroups', 'All groups') },
                ...availableGroups.map((name) => ({ value: name, label: name })),
              ]}
              onChange={(nextGroup) => {
                setGroup(nextGroup);
                resetPaging();
              }}
            />
          </div>

          {actionError === null ? null : <FormMessage>{actionError}</FormMessage>}

          <Card edge="lit" className="overflow-hidden">
            <div
              className={cn(
                'flex flex-wrap items-center justify-between gap-3 border-b border-border px-4.5 py-3',
                validSelected.length > 0 && 'bg-primary/10',
              )}
            >
              <button
                type="button"
                disabled={selectableReady.length === 0}
                onClick={toggleAllReady}
                className="flex items-center gap-2.5 text-ui-sm font-medium text-foreground disabled:cursor-not-allowed disabled:opacity-50"
              >
                <CheckMark
                  state={allReadySelected ? true : validSelected.length > 0 ? 'mixed' : false}
                />
                <span>
                  {validSelected.length > 0
                    ? t('people.approvals.selectedCount', '{{count}} selected', {
                        count: validSelected.length,
                      })
                    : t('people.approvals.selectAllReady', 'Select all ready ({{count}})', {
                        count: selectableReady.length,
                      })}
                </span>
              </button>

              {validSelected.length > 0 ? (
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="compact"
                    isBusy={bulkMutation.isPending}
                    onClick={() => {
                      bulkMutation.mutate('approve');
                    }}
                  >
                    <AppIcon id="check" size={14} />
                    {t('people.approvals.approveSelected', 'Approve {{count}}', {
                      count: validSelected.length,
                    })}
                  </Button>
                  <Button
                    variant="danger"
                    size="compact"
                    disabled={bulkMutation.isPending}
                    onClick={() => {
                      bulkMutation.mutate('decline');
                    }}
                  >
                    {t('people.approvals.declineSelected', 'Decline {{count}}', {
                      count: validSelected.length,
                    })}
                  </Button>
                  <Button
                    variant="bare"
                    size="compact"
                    onClick={() => {
                      setSelectedIds(new Set());
                    }}
                  >
                    {t('people.approvals.clearSelection', 'Clear')}
                  </Button>
                </div>
              ) : (
                <span className="text-caption text-foreground-subtle">
                  {counts.conflicts > 0
                    ? t(
                        'people.approvals.conflictsExcludedHint',
                        'Conflicts are excluded from bulk approve and resolved individually.',
                      )
                    : t(
                        'people.approvals.readyHint',
                        'Approve in bulk or review a request to customize its username.',
                      )}
                </span>
              )}
            </div>

            {ordered.length === 0 ? (
              <p className="px-4.5 py-8 text-center text-ui-sm text-foreground-subtle">
                {t('people.approvals.noMatches', 'No requests match this filter.')}
              </p>
            ) : (
              <div className="divide-y divide-border">
                {ordered.map((item) => {
                  const conflictUser = item.conflictUser;
                  const isConflict = conflictUser !== null;
                  const isSelected = !isConflict && selectedIds.has(item.id);
                  const displayName =
                    item.displayName ?? item.externalUsername ?? item.email ?? item.externalId;
                  const usernameHint = item.suggestedUsername ?? item.externalUsername;
                  const firstGroup = item.groups[0];
                  const extraGroupCount = Math.max(0, item.groups.length - 1);
                  const assignedRoleLabel =
                    item.assignedRole === null
                      ? t('people.approvals.defaultRole', 'Default role')
                      : roleName(item.assignedRole.key, item.assignedRole.name);
                  const conflictLabel =
                    conflictUser === null
                      ? ''
                      : conflictReasonText(
                          item,
                          t('people.approvals.sameUsernameAs', 'Same username as @{{username}}', {
                            username: conflictUser.username,
                          }),
                          t('people.approvals.sameEmailAs', 'Same email as @{{username}}', {
                            username: conflictUser.username,
                          }),
                        );

                  return (
                    <div
                      key={item.id}
                      className={cn(
                        'flex flex-col gap-2.5 px-4.5 py-3 transition-colors sm:grid sm:grid-cols-[24px_minmax(0,1fr)_156px_96px] sm:items-center sm:gap-3.5',
                        isConflict && 'bg-warning-soft/35',
                        isSelected && 'bg-primary/5',
                      )}
                    >
                      <div className="flex items-center justify-center sm:justify-start">
                        {isConflict ? (
                          <span
                            title={t(
                              'people.approvals.resolveIndividually',
                              'Resolve conflict individually',
                            )}
                            className="inline-flex text-warning"
                          >
                            <AppIcon id="triangle-alert" size={16} />
                          </span>
                        ) : (
                          <button
                            type="button"
                            role="checkbox"
                            aria-checked={isSelected}
                            aria-label={t('people.approvals.selectItem', 'Select {{name}}', {
                              name: displayName,
                            })}
                            onClick={() => {
                              toggleRow(item.id);
                            }}
                            className="inline-flex items-center justify-center rounded-check focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                          >
                            <CheckMark state={isSelected} />
                          </button>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setReviewId(item.id);
                        }}
                        className="flex min-w-0 items-center gap-3 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                      >
                        <Avatar
                          displayName={displayName}
                          tone="auto"
                          toneSeed={item.id}
                          isDecorative
                        />
                        <span className="flex min-w-0 flex-col gap-0.5">
                          <span className="flex flex-wrap items-center gap-2 text-ui font-medium text-foreground">
                            <span className="truncate">{displayName}</span>
                            {isConflict ? (
                              <Pill size="small" tone="warning">
                                {conflictLabel}
                              </Pill>
                            ) : usernameHint === null ? null : (
                              <span className="font-mono text-caption font-normal text-foreground-subtle">
                                @{usernameHint}
                              </span>
                            )}
                          </span>
                          <span className="truncate text-caption text-foreground-subtle">
                            {item.email ?? item.externalUsername ?? item.externalId}
                            {' · '}
                            {relativeTime(item.createdAt)}
                          </span>
                        </span>
                      </button>

                      <div className="flex flex-wrap items-center gap-1.5 sm:justify-end">
                        {firstGroup === undefined ? null : (
                          <Chip size="medium" tone="quiet">
                            <span className="max-w-24 truncate font-mono text-foreground">
                              {firstGroup}
                            </span>
                            {extraGroupCount > 0 ? (
                              <span className="font-mono text-foreground-subtle">
                                +{String(extraGroupCount)}
                              </span>
                            ) : null}
                          </Chip>
                        )}
                        <Badge size="small" tone="neutral">
                          {assignedRoleLabel}
                        </Badge>
                      </div>

                      <div className="flex items-center sm:justify-end">
                        <Button
                          variant="soft"
                          tone={isConflict ? 'warning' : 'primary'}
                          size="compact"
                          className="min-w-[92px]"
                          onClick={() => {
                            setReviewId(item.id);
                          }}
                        >
                          {isConflict
                            ? t('people.approvals.resolve', 'Resolve…')
                            : t('people.approvals.review', 'Review…')}
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {showPager ? (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4.5 py-3 text-ui-sm text-foreground-subtle">
                <span>
                  {t(
                    'people.approvals.showingRange',
                    'Showing {{from}}–{{to}} of {{total}} requests',
                    {
                      from: fromRow,
                      to: toRow,
                      total: Math.max(toRow, totalForFilter),
                    },
                  )}
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    variant="ghost"
                    size="compact"
                    disabled={pageIndex === 0}
                    onClick={() => {
                      setPageIndex((current) => Math.max(0, current - 1));
                      setSelectedIds(new Set());
                    }}
                  >
                    <AppIcon id="chevron-left" size={14} />
                    {t('people.approvals.prevPage', 'Prev')}
                  </Button>
                  <span className="px-1 font-mono text-caption tabular">
                    {t('people.approvals.pageNumber', 'Page {{page}}', { page: pageIndex + 1 })}
                  </span>
                  <Button
                    variant="ghost"
                    size="compact"
                    disabled={nextCursor === undefined || approvalsQuery.isPlaceholderData}
                    onClick={() => {
                      if (nextCursor === undefined) {
                        return;
                      }

                      const nextIndex = pageIndex + 1;

                      setCursorStack((previous) => {
                        const copy = previous.slice(0, nextIndex);

                        copy.push(nextCursor);

                        return copy;
                      });
                      setPageIndex(nextIndex);
                      setSelectedIds(new Set());
                    }}
                  >
                    {t('people.approvals.nextPage', 'Next')}
                    <AppIcon id="chevron-right" size={14} />
                  </Button>
                </div>
              </div>
            ) : null}
          </Card>
        </section>
      )}

      <ApprovalReviewModal
        items={ordered}
        activeId={reviewId}
        providerLabel={providerLabel}
        confirm={confirm}
        onSelectId={setReviewId}
        onClose={() => {
          setReviewId(null);
        }}
      />

      <PasswordConfirmModal {...confirm.modalProps} />
    </SettingsPage>
  );
}
