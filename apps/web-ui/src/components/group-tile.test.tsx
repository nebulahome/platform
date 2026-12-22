/**
 * The group tile: how its strip folds, where its pencil sits, what its buttons hand back.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { GROUP_TILE_COVER, GroupTile, TileAction, type GroupTileMember } from '@nebulahome/ui';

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

describe('GroupTile with a page of its own', () => {
  /** An integration's tile: a logo, its colour, a link over the whole of it. */
  const TILE = {
    mark: <i data-testid="logo" />,
    tint: '#ff4b00',
    title: 'Shelly',
    subtitle: 'Running',
    cover: (
      <a href="/integrations/shelly" className={GROUP_TILE_COVER}>
        Shelly
      </a>
    ),
  };

  it('is opened by the page’s link, and has no button of its own', () => {
    const { container } = render(<GroupTile {...TILE} />);

    expect(screen.getByRole('link', { name: 'Shelly' })).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByTestId('logo')).toBeTruthy();
    // The brand's colour is what the wash is mixed from.
    expect((container.firstElementChild as HTMLElement).style.getPropertyValue('--brand')).toBe(
      '#ff4b00',
    );
  });

  it('counts up to how many there are when it shows one of each kind', () => {
    const { rerender } = render(<GroupTile {...TILE} members={members(4)} membersTotal={38} />);

    expect(screen.getAllByTestId('member')).toHaveLength(4);
    expect(screen.getByText('+34')).toBeTruthy();

    rerender(<GroupTile {...TILE} members={members(7)} membersTotal={9} />);

    expect(screen.getAllByTestId('member')).toHaveLength(5);
    expect(screen.getByText('+4')).toBeTruthy();
  });

  it('shows a strip in the members’ place, whose button does not open the tile', () => {
    const onPress = vi.fn();

    render(
      <GroupTile
        {...TILE}
        members={members(3)}
        strip={<TileAction label="Sign in" isLabelShown onPress={onPress} />}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(onPress).toHaveBeenCalledOnce();
    expect(screen.queryByTestId('member')).toBeNull();
  });
});

describe('TileAction', () => {
  it('keeps its whole name where a phone writes a shorter one, and waits while it is done', () => {
    render(
      <TileAction label="Add a device" shortLabel="Add" isLabelShown isBusy onPress={vi.fn()} />,
    );

    expect(screen.getByRole('button', { name: 'Add a device' }).hasAttribute('disabled')).toBe(
      true,
    );
  });
});
