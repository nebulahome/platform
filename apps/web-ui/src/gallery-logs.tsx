/**
 * The gallery's logs: the audit trail over samples, as the boards draw it.
 */
import { QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';

import { AuditPage } from '@/routes/settings/audit/audit-page';
import { auditSampleCache } from '@/testing/audit-samples';

/** The cache the sample page reads. */
const AUDIT_CACHE = auditSampleCache();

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
