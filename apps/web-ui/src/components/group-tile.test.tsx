/**
 * The group tile: how its strip folds, where its pencil sits, what its buttons hand back.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { GroupTile, type GroupTileMember } from '@nebulahome/ui';

/**
 * Members with letters for glyphs.
 *
 * @param count - How many.
 * @returns The members.
 */
function members(count: number): GroupTileMember[] {
  return Array.from({ length: count }, (unused, index) => ({
    key: String(index),
    icon: <i data-testid="member">{index}</i>,
  }));
}

describe('GroupTile', () => {
  it('folds more members than fit into a count', () => {
    render(
      <GroupTile
        icon="K"
        color="teal"
        title="Kitchen"
        subtitle="8 devices"
        members={members(8)}
        openLabel="Open Kitchen"
        onOpen={vi.fn()}
      />,
    );

    expect(screen.getAllByTestId('member')).toHaveLength(5);
    expect(screen.getByText('+3')).toBeTruthy();
  });

  it('shows every member when they fit', () => {
    render(
      <GroupTile
        icon="K"
        color={null}
        title="Kitchen"
        subtitle="6 devices"
        members={members(6)}
        openLabel="Open Kitchen"
        onOpen={vi.fn()}
      />,
    );

    expect(screen.getAllByTestId('member')).toHaveLength(6);
    expect(screen.queryByText(/^\+/u)).toBeNull();
  });

  it('puts the pencil at the top without a reading, at the bottom with one', () => {
    const { rerender } = render(
      <GroupTile
        icon="T"
        color="teal"
        title="Night"
        subtitle="3 devices"
        openLabel="Open Night"
        onOpen={vi.fn()}
        editLabel="Edit tag"
        onEdit={vi.fn()}
      />,
    );

    expect(screen.getByRole('button', { name: 'Edit tag' }).className).toContain('top-2.5');

    rerender(
      <GroupTile
        icon="T"
        color="teal"
        title="Night"
        subtitle="3 devices"
        aside="21°"
        openLabel="Open Night"
        onOpen={vi.fn()}
        editLabel="Edit tag"
        onEdit={vi.fn()}
      />,
    );

    expect(screen.getByRole('button', { name: 'Edit tag' }).className).toContain('bottom-2.5');
  });

  it('opens with the tile itself, to grow the dialog out of', () => {
    const onOpen = vi.fn();
    const { container } = render(
      <GroupTile
        icon="K"
        color="teal"
        title="Kitchen"
        subtitle="No devices"
        openLabel="Open Kitchen"
        onOpen={onOpen}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Open Kitchen' }));

    expect(onOpen).toHaveBeenCalledWith(container.firstElementChild);
  });

  it('offers the empty action only while the group holds nothing', () => {
    const emptyAction = { label: 'Add to Night', onPress: vi.fn() };
    const { rerender } = render(
      <GroupTile
        icon="T"
        color="teal"
        title="Night"
        subtitle="Nothing yet"
        emptyAction={emptyAction}
        openLabel="Open Night"
        onOpen={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Add to Night' }));

    expect(emptyAction.onPress).toHaveBeenCalledOnce();

    rerender(
      <GroupTile
        icon="T"
        color="teal"
        title="Night"
        subtitle="1 device"
        members={members(1)}
        emptyAction={emptyAction}
        openLabel="Open Night"
        onOpen={vi.fn()}
      />,
    );

    expect(screen.queryByRole('button', { name: 'Add to Night' })).toBeNull();
  });
});
