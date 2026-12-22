/**
 * What an install dialog says of the place it searches: which case it is, what still works, and
 * the one thing to do.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { HubNotice } from '@nebulahome/contracts';

import { SourceNotice, type SourceNoticeProps } from './source-notice';

const UNREACHABLE: HubNotice = {
  state: 'unreachable',
  reason: 'The Community Hub could not be reached at https://hub.example: fetch failed',
};

/**
 * Renders a notice.
 *
 * @param own - What the test says of it.
 * @returns What Testing Library returns.
 */
const show = (own: Partial<SourceNoticeProps> = {}) =>
  render(
    <SourceNotice
      source="community-hub"
      notice={UNREACHABLE}
      isOverList={false}
      isAsking={false}
      onRetry={vi.fn()}
      {...own}
    />,
  );

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 22, 16, 0) });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('SourceNotice', () => {
  it('says what happens in words, and keeps the technical reason folded', () => {
    show();

    expect(
      screen.getByRole('heading', { name: 'The Community Hub is not answering' }),
    ).toBeTruthy();
    expect(screen.queryByText(/fetch failed/u)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Details' }));

    expect(screen.getByText(/fetch failed/u)).toBeTruthy();
  });

  it('asks again, and says when that changed nothing', () => {
    const onRetry = vi.fn();
    const { rerender } = show({ onRetry });

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(onRetry).toHaveBeenCalledOnce();

    const same = {
      source: 'community-hub',
      notice: UNREACHABLE,
      isOverList: false,
      onRetry,
    } as const;

    rerender(<SourceNotice {...same} isAsking />);
    expect(screen.queryByText(/Tried just now/u)).toBeNull();
    expect(screen.getByRole('button', { name: 'Try again' })).toHaveProperty('disabled', true);

    rerender(<SourceNotice {...same} isAsking={false} />);
    expect(screen.getByText(/Tried just now/u)).toBeTruthy();
  });

  it('does not blame the house’s connection for a server that answers with an error', () => {
    show({ notice: { state: 'failing', reason: 'The Community Hub answered HTTP 502' } });

    expect(screen.getByRole('heading', { name: 'The Community Hub has a problem' })).toBeTruthy();
    expect(screen.queryByText(/connected to the internet/u)).toBeNull();
  });

  it('is a strip over what is listed all the same', () => {
    show({ isOverList: true });

    expect(screen.queryByRole('heading')).toBeNull();
    expect(screen.getByText('Meanwhile you can install the files of this machine.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it.each([
    {
      ends: 'today',
      plannedEndAt: new Date(2026, 11, 22, 16, 45),
      words: /arrives around 0?4:45/u,
    },
    {
      ends: 'on another day',
      plannedEndAt: new Date(2026, 11, 23, 9, 0),
      words: /arrives around Dec 23/u,
    },
    { ends: 'at no time said', plannedEndAt: null, words: /arrives when it is over/u },
    {
      ends: 'at a time already past',
      plannedEndAt: new Date(2026, 11, 22, 15, 0),
      words: /arrives when it is over/u,
    },
  ])('under maintenance nothing is to be done: it ends $ends', ({ plannedEndAt, words }) => {
    show({ notice: { state: 'maintenance', message: 'Upgrading the catalogue', plannedEndAt } });

    expect(screen.queryByRole('heading')).toBeNull();
    expect(screen.getByText(words)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Details' }));

    expect(screen.getByText('Upgrading the catalogue')).toBeTruthy();
  });

  it('has no details when the staff wrote nothing', () => {
    show({ notice: { state: 'maintenance', message: null, plannedEndAt: null } });

    expect(screen.queryByRole('button')).toBeNull();
  });

  it('says of Docker Hub what can be installed without it', () => {
    show({
      source: 'docker-hub',
      notice: { state: 'unreachable', reason: 'Docker Hub cannot be reached' },
    });

    expect(screen.getByRole('heading', { name: 'Docker Hub is not answering' })).toBeTruthy();
    expect(screen.getByText(/ghcr\.io\/name\/app:1\.2/u)).toBeTruthy();
  });
});
