/**
 * A block's node on an automation's tree: it selects, opens its menu from the pointer and the
 * keys, wears its test and run states, and says only its big word from far away.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { AppIcon, BlockLaneHead, BlockNode, BlockStatus } from '@nebulahome/ui';

const GLYPH = <AppIcon id="lightbulb" size={15} />;

describe('BlockNode', () => {
  it('selects on a press and says whether it is the one selected', () => {
    const onSelect = vi.fn();

    render(
      <BlockNode
        lane="then"
        glyph={GLYPH}
        kind="Set entity"
        summary="Hall light · turn on"
        label="Set entity: Hall light · turn on"
        isSelected
        statuses={<BlockStatus tone="neutral">Disabled</BlockStatus>}
        onSelect={onSelect}
      />,
    );

    const node = screen.getByRole('button', { name: 'Set entity: Hall light · turn on' });

    expect(node.getAttribute('aria-pressed')).toBe('true');
    expect(node.textContent).toContain('Disabled');

    fireEvent.click(node);

    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('opens its menu at the pointer, and from Shift+F10 or the Menu key', () => {
    const onMenu = vi.fn();

    render(
      <BlockNode
        lane="then"
        glyph={GLYPH}
        kind="Set entity"
        summary="Hall light"
        label="Hall light"
        onSelect={vi.fn()}
        onMenu={onMenu}
      />,
    );

    const node = screen.getByRole('button', { name: 'Hall light' });

    fireEvent.contextMenu(node, { clientX: 40, clientY: 60 });
    fireEvent.keyDown(node, { key: 'F10', shiftKey: true });
    fireEvent.keyDown(node, { key: 'ContextMenu' });

    expect(onMenu).toHaveBeenCalledTimes(3);
    expect(onMenu).toHaveBeenNthCalledWith(1, { x: 40, y: 60 });
  });

  it('wears its test light, its run state and its birth as data the styles read', () => {
    render(
      <BlockNode
        lane="then"
        glyph={GLYPH}
        kind="Wait"
        summary="30 s"
        label="Wait"
        testLight
        trace="dimmed"
        isBorn
        flash={{ tone: 'danger', key: 2 }}
        onSelect={vi.fn()}
      />,
    );

    const node = screen.getByRole('button', { name: 'Wait' });

    expect(node.hasAttribute('data-test-light')).toBe(true);
    expect(node.getAttribute('data-trace')).toBe('dimmed');
    expect(node.hasAttribute('data-born')).toBe(true);
    expect(node.querySelector('.block-node-flash')?.getAttribute('data-tone')).toBe('danger');
  });

  it('says only its big word from far away', () => {
    render(
      <BlockNode
        lane="then"
        glyph={GLYPH}
        kind="Set entity"
        summary="Living room ceiling · brightness 70%"
        farLabel="Living room ceiling"
        label="Living room ceiling"
        isFar
        onSelect={vi.fn()}
      />,
    );

    const node = screen.getByRole('button', { name: 'Living room ceiling' });

    expect(node.textContent).toBe('Living room ceiling');
  });
});

describe('BlockLaneHead', () => {
  it('draws the lane title and its line', () => {
    render(
      <BlockLaneHead
        lane="then"
        glyph={GLYPH}
        title="Then"
        note="What it does, in order. Control blocks branch."
      />,
    );

    expect(screen.getByRole('heading', { name: 'Then' })).toBeTruthy();
    expect(screen.getByText(/What it does, in order/u)).toBeTruthy();
  });
});
