/**
 * The picker's panel: the arrow keys' order and where they start, Enter, Tab, the group tick, the
 * form that takes the list's place, and a press that leaves the focus in the search.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { PickerPanel, type PickerPanelProps, type PickerSection } from './picker-panel.js';

/** Two floors of rooms. */
const SECTIONS: readonly PickerSection[] = [
  {
    id: 'ground',
    heading: 'Ground floor',
    options: [
      { value: 'hall', label: 'Hall', lead: null },
      { value: 'kitchen', label: 'Kitchen', lead: null },
    ],
  },
  {
    id: 'first',
    heading: 'First floor',
    options: [{ value: 'bedroom', label: 'Bedroom', lead: null }],
  },
];

/** What a test may change of the panel. */
type HarnessProps = Partial<Omit<PickerPanelProps & { readonly hasSearch?: true }, 'anchor'>>;

/**
 * The panel under a button, open.
 *
 * @param props - What the test changes.
 * @returns The button and the panel.
 */
function Harness(props: HarnessProps) {
  const anchor = useRef<HTMLButtonElement>(null);

  return (
    <>
      <button ref={anchor} type="button">
        Room
      </button>
      <PickerPanel
        anchor={anchor}
        isOpen
        onClose={vi.fn()}
        listId="rooms"
        label="Rooms"
        query=""
        onQueryChange={vi.fn()}
        searchLabel="Search rooms"
        searchPlaceholder="Search rooms or floors"
        sections={SECTIONS}
        selection={{ mode: 'single', value: null }}
        onActivate={vi.fn()}
        {...props}
      />
    </>
  );
}

/**
 * The label of the lit row.
 *
 * @returns Its text, or null when none is lit.
 */
function lit(): string | null {
  const id = screen.getByRole('searchbox').getAttribute('aria-activedescendant');

  return id === null ? null : (document.getElementById(id)?.textContent ?? null);
}

describe('PickerPanel', () => {
  it('moves through the rows only, past the headings, and wraps', () => {
    render(<Harness />);

    const search = screen.getByRole('searchbox');

    expect(lit()).toBeNull();

    fireEvent.keyDown(search, { key: 'ArrowDown' });
    expect(lit()).toBe('Hall');

    fireEvent.keyDown(search, { key: 'ArrowDown' });
    fireEvent.keyDown(search, { key: 'ArrowDown' });
    expect(lit()).toBe('Bedroom');

    fireEvent.keyDown(search, { key: 'ArrowDown' });
    expect(lit()).toBe('Hall');

    fireEvent.keyDown(search, { key: 'ArrowUp' });
    expect(lit()).toBe('Bedroom');
  });

  it('activates the lit row on Enter', () => {
    const onActivate = vi.fn();

    render(<Harness onActivate={onActivate} />);

    const search = screen.getByRole('searchbox');

    fireEvent.keyDown(search, { key: 'ArrowDown' });
    fireEvent.keyDown(search, { key: 'Enter' });

    expect(onActivate).toHaveBeenCalledWith(expect.objectContaining({ value: 'hall' }));
  });

  it('opens on the chosen row when picking one', () => {
    render(<Harness selection={{ mode: 'single', value: 'kitchen' }} />);

    expect(lit()).toBe('Kitchen');
    expect(screen.getByRole('option', { name: 'Kitchen' }).getAttribute('aria-selected')).toBe(
      'true',
    );
  });

  it('starts with nothing lit when ticking several, and goes to the last on ArrowUp', () => {
    render(<Harness selection={{ mode: 'multiple', values: new Set(['hall']) }} />);

    expect(lit()).toBeNull();

    fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'ArrowUp' });

    expect(lit()).toBe('Bedroom');
  });

  it('reports a floor whose rooms are partly ticked as mixed, and toggles it', () => {
    const onGroupToggle = vi.fn();

    render(
      <Harness
        selection={{ mode: 'multiple', values: new Set(['hall']) }}
        groupState={(section) => (section.id === 'ground' ? 'mixed' : false)}
        onGroupToggle={onGroupToggle}
      />,
    );

    const tick = screen.getByRole('checkbox', { name: 'Ground floor' });

    expect(tick.getAttribute('aria-checked')).toBe('mixed');

    fireEvent.click(tick);

    expect(onGroupToggle).toHaveBeenCalledWith(SECTIONS[0]);
  });

  it('shows the form in place of the search and the list', () => {
    render(<Harness form={<p>Add room</p>} />);

    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(screen.getByText('Add room')).toBeTruthy();
  });

  it('closes on Tab and gives the focus back to its control', () => {
    const onClose = vi.fn();

    render(<Harness onClose={onClose} />);

    fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Tab' });

    expect(onClose).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Room' }));
  });

  it('keeps the focus in the search when a row is pressed', () => {
    render(<Harness />);

    expect(document.activeElement).toBe(screen.getByRole('searchbox'));

    const isAllowed = fireEvent.mouseDown(screen.getByRole('option', { name: 'Hall' }));

    expect(isAllowed).toBe(false);
  });

  it('lights the row it is told to start on', () => {
    render(<Harness selection={{ mode: 'multiple', values: new Set() }} startValue="kitchen" />);

    expect(lit()).toBe('Kitchen');
  });

  it('hands search keys to the caller first, and skips its own for one it prevented', () => {
    const onActivate = vi.fn();
    const onSearchKeyDown = vi.fn((event: { key: string; preventDefault: () => void }) => {
      if (event.key === 'Enter') {
        event.preventDefault();
      }
    });

    render(<Harness startValue="hall" onActivate={onActivate} onSearchKeyDown={onSearchKeyDown} />);
    fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Enter' });

    expect(onSearchKeyDown).toHaveBeenCalledOnce();
    expect(onActivate).not.toHaveBeenCalled();
  });

  it('takes the keys on the list itself when it has no search', () => {
    const onActivate = vi.fn();
    const onClose = vi.fn();

    /**
     * The panel with no search row.
     *
     * @returns It, under its button.
     */
    function NoSearch() {
      const anchor = useRef<HTMLButtonElement>(null);

      return (
        <>
          <button ref={anchor} type="button">
            Months
          </button>
          <PickerPanel
            anchor={anchor}
            isOpen
            onClose={onClose}
            listId="months"
            label="Months"
            hasSearch={false}
            sections={SECTIONS}
            selection={{ mode: 'multiple', values: new Set() }}
            onActivate={onActivate}
          />
        </>
      );
    }

    render(<NoSearch />);

    const list = screen.getByRole('listbox', { name: 'Months' });

    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(document.activeElement).toBe(list);

    fireEvent.keyDown(list, { key: 'End' });
    fireEvent.keyDown(list, { key: ' ' });

    expect(onActivate).toHaveBeenLastCalledWith(expect.objectContaining({ value: 'bedroom' }));
    expect(list.getAttribute('aria-activedescendant')).toBe('months-2');

    fireEvent.keyDown(list, { key: 'Escape' });

    expect(onClose).toHaveBeenCalled();
  });

  it('renders option notes inline by default and under the label when noteLayout is subline', () => {
    const notedSections: readonly PickerSection[] = [
      {
        id: 'lights',
        options: [{ value: 'lamp', label: 'Desk lamp', lead: null, note: 'Office', meta: 'On' }],
      },
    ];

    const { rerender } = render(<Harness sections={notedSections} />);
    const inlineNote = screen.getByText('Office');

    expect(inlineNote.className).toContain('shrink-0');
    expect(inlineNote.parentElement?.getAttribute('role')).toBe('option');

    rerender(<Harness sections={notedSections} noteLayout="subline" />);
    const sublineNote = screen.getByText('Office');

    expect(sublineNote.parentElement?.className).toContain('flex-col');
    expect(sublineNote.parentElement?.firstElementChild?.textContent).toBe('Desk lamp');
    expect(screen.getByText('On').parentElement?.getAttribute('role')).toBe('option');
  });
});
