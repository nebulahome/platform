import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';

import { openPath, setPathOpener } from '@/lib/open-path';
import { useUnsavedGuard } from '@/lib/use-unsaved-guard';

/**
 * A page with a form.
 *
 * @param props - Whether something is not saved.
 * @param props.isDirty - Whether something is not saved.
 * @returns The page.
 */
function Editor(props: { readonly isDirty: boolean }) {
  const { dialog } = useUnsavedGuard({ isDirty: () => props.isDirty, note: 'Lost for good.' });

  return dialog;
}

afterEach(cleanup);

it('asks before a toast takes somebody away from changes not saved', () => {
  const open = vi.fn();

  setPathOpener(open);

  const { rerender, unmount } = render(<Editor isDirty />, { wrapper: MemoryRouter });

  act(() => {
    openPath('/settings/system/logs');
  });
  expect(open).not.toHaveBeenCalled();
  expect(screen.getByText('Lost for good.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));

  rerender(<Editor isDirty={false} />);
  openPath('/settings/system/logs');
  expect(open).toHaveBeenCalledOnce();

  unmount();
  openPath('/devices');
  expect(open).toHaveBeenCalledTimes(2);
});
