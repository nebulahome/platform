import { afterEach, describe, expect, it, vi } from 'vitest';

import { useSession } from '@/auth/session-store';
import { ApiError } from '@/lib/api-error';
import { whyFailed } from '@/lib/error-message';
import { setPathOpener } from '@/lib/open-path';

const REFUSED = new ApiError({
  code: 'DEVICE_UNAVAILABLE',
  status: 503,
  message: 'The lamp did not answer',
  traceId: '01JD8Z4K',
});

afterEach(() => {
  useSession.setState({ can: () => false });
});

describe('whyFailed', () => {
  it('leads to what the platform wrote about the request, for who may read it', () => {
    const open = vi.fn();

    setPathOpener(open);
    useSession.setState({ can: (permission) => permission === 'logs:read' });

    const { message, action } = whyFailed(REFUSED);

    expect(message).toBe('The lamp did not answer');
    expect(action?.label).toBe('See the log');
    action?.onSelect();
    expect(open).toHaveBeenCalledWith('/settings/system/logs?view=lines&trace=01JD8Z4K');
  });

  it('gives the reason alone to who may not, and for a failure with no request behind it', () => {
    useSession.setState({ can: () => false });
    expect(whyFailed(REFUSED)).toEqual({ message: 'The lamp did not answer' });
    useSession.setState({ can: () => true });
    expect(whyFailed(new Error('odd'))).not.toHaveProperty('action');
  });
});
