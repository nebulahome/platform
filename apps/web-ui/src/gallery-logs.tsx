/**
 * The gallery's logs: the Logs page, its settings and the audit trail over samples, as the boards
 * draw them.
 */
import { IsRestoringProvider, QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';

import { AuditPage } from '@/routes/settings/audit/audit-page';
import { LogSettingsPage } from '@/routes/settings/logs/log-settings-page';
import { LogsPage } from '@/routes/settings/logs/logs-page';
import { auditSampleCache } from '@/testing/audit-samples';
import { logSampleCache, PROBLEMS, SUMMARY } from '@/testing/log-samples';

/** The caches the sample pages read. */
const AUDIT_CACHE = auditSampleCache();
const LOG_CACHE = logSampleCache();
const QUIET_CACHE = logSampleCache({
  problems: [],
  bars: SUMMARY.bars.map((bar) => ({ ...bar, errors: 0, warnings: 0 })),
  counts: { error: 0, warning: 0, info: 1045, debug: 0 },
  recording: { kind: 'integration', id: 'shelly', until: new Date(Date.now() + 20 * 60_000) },
});

/**
 * Renders a page over a cache, at an address. It asks for nothing: there is nobody to ask.
 *
 * @param props - The cache, the address and the page.
 * @param props.cache - The cache.
 * @param props.at - The address.
 * @param props.children - The page.
 * @returns The page.
 */
function Sample(props: {
  readonly cache: QueryClient;
  readonly at: string;
  readonly children: ReactNode;
}) {
  return (
    <QueryClientProvider client={props.cache}>
      <IsRestoringProvider value>
        <MemoryRouter initialEntries={[props.at]}>
          <div className="w-full max-w-215">{props.children}</div>
        </MemoryRouter>
      </IsRestoringProvider>
    </QueryClientProvider>
  );
}

/**
 * Renders the audit trail over its samples.
 *
 * @returns The page.
 */
export function AuditGallery() {
  return (
    <QueryClientProvider client={AUDIT_CACHE}>
      <MemoryRouter initialEntries={['/settings/people/audit']}>
        <div className="w-full max-w-215">
          <AuditPage />
        </div>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

/**
 * Renders the Logs page over its samples: a problem open, every line, and a quiet house where a
 * source is being recorded.
 *
 * @returns The pages.
 */
export function LogsGallery() {
  return (
    <div className="flex w-full min-w-0 flex-col gap-14">
      <Sample cache={LOG_CACHE} at={`/settings/system/logs?open=${PROBLEMS[1].fingerprint}`}>
        <LogsPage />
      </Sample>
      <Sample cache={LOG_CACHE} at="/settings/system/logs?view=lines">
        <LogsPage />
      </Sample>
      <Sample cache={QUIET_CACHE} at="/settings/system/logs">
        <LogsPage />
      </Sample>
    </div>
  );
}

/**
 * Renders the log's settings.
 *
 * @returns The page.
 */
export function LogSettingsGallery() {
  return (
    <Sample cache={LOG_CACHE} at="/settings/system/logs/settings">
      <LogSettingsPage />
    </Sample>
  );
}
