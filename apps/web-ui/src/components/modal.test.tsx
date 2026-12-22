/**
 * The dialog.
 *
 * The Escape cases are here because that key was broken twice, in two different ways, and
 * neither showed up as anything. First the component listened for the `close` event and trusted
 * the browser to fire it: in the one this was checked in, the keydown reached the dialog and
 * neither `cancel` nor `close` followed, so the dialog stayed open - and because the component
 * believed it had closed, it could not be reopened either. Then it listened on the dialog
 * element, which works right up until focus is not inside it, and focus leaves the moment the
 * button somebody had focused is the one that just disappeared.
 *
 * So the last case fires the key at the body. That is the state a person is actually in after
 * removing a picture, and it is the one both earlier versions got wrong.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Button, Modal, ModalActions } from '@nebulahome/ui';

/**
 * An edit dialog with a picker dialog inside it, the way a device's icon is chosen.
 *
 * @param props - What closing the outer dialog calls.
 * @param props.onOuterClose - Called when the outer dialog asks to be closed.
 * @returns The two dialogs.
 */
function Nested(props: { readonly onOuterClose: () => void }) {
  const [isPicking, setPicking] = useState(true);

  return (
    <Modal isOpen onClose={props.onOuterClose} title="Edit a device">
      <Modal
        isOpen={isPicking}
        onClose={() => {
          setPicking(false);
        }}
        title="Pick an icon"
      >
        <button
          type="button"
          onClick={() => {
            setPicking(false);
          }}
        >
          Pick
        </button>
      </Modal>
    </Modal>
  );
}

describe('Modal', () => {
  it('shows its title and body when open', () => {
    render(
      <Modal isOpen onClose={vi.fn()} title="Create a token">
        <p>the form</p>
      </Modal>,
    );

    expect(screen.getByText('Create a token')).toBeTruthy();
    expect(screen.getByText('the form')).toBeTruthy();
  });

  it('asks to be closed when Escape is pressed', () => {
    const onClose = vi.fn();

    render(
      <Modal isOpen onClose={onClose} title="Create a token">
        <p>the form</p>
      </Modal>,
    );

    fireEvent.keyDown(screen.getByRole('dialog', { hidden: true }), { key: 'Escape' });

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes even when focus has fallen back to the body', () => {
    const onClose = vi.fn();

    render(
      <Modal isOpen onClose={onClose} title="Create a token">
        <p>the form</p>
      </Modal>,
    );

    fireEvent.keyDown(document.body, { key: 'Escape' });

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('stops listening once it is closed', () => {
    const onClose = vi.fn();

    render(
      <Modal isOpen={false} onClose={onClose} title="Create a token">
        <p>the form</p>
      </Modal>,
    );

    fireEvent.keyDown(document.body, { key: 'Escape' });

    expect(onClose).not.toHaveBeenCalled();
  });

  it('ignores every other key', () => {
    const onClose = vi.fn();

    render(
      <Modal isOpen onClose={onClose} title="Create a token">
        <p>the form</p>
      </Modal>,
    );

    // Typing into a form inside the dialog must not dismiss it.
    fireEvent.keyDown(screen.getByRole('dialog', { hidden: true }), { key: 'a' });
    fireEvent.keyDown(screen.getByRole('dialog', { hidden: true }), { key: 'Enter' });

    expect(onClose).not.toHaveBeenCalled();
  });

  it('names itself by its own heading', () => {
    render(
      <Modal isOpen onClose={vi.fn()} title="Create a token">
        <p>the form</p>
      </Modal>,
    );

    const dialog = screen.getByRole('dialog', { hidden: true });

    // The relationship rather than the string. The id used to be the literal `modal-title`, which
    // is a duplicate id the moment two dialogs are mounted at once - and mounting two is normal,
    // because a closed one stays in the tree. What has to hold is that the dialog is named by its
    // own heading, whatever that heading's id turns out to be.
    expect(screen.getByText('Create a token').id).toBe(dialog.getAttribute('aria-labelledby'));
  });

  it('gives two dialogs different heading ids', () => {
    render(
      <>
        <Modal isOpen onClose={vi.fn()} title="First">
          <p>one</p>
        </Modal>
        <Modal isOpen onClose={vi.fn()} title="Second">
          <p>two</p>
        </Modal>
      </>,
    );

    expect(screen.getByText('First').id).not.toBe(screen.getByText('Second').id);
  });

  it('closes when a click starts and ends on the backdrop', () => {
    const onClose = vi.fn();

    render(
      <Modal isOpen onClose={onClose} title="Invite somebody">
        <p>the form</p>
      </Modal>,
    );

    const dialog = screen.getByRole('dialog', { hidden: true });

    fireEvent.mouseDown(dialog);
    fireEvent.click(dialog);

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('does not close when a drag starts inside and ends on the backdrop', () => {
    const onClose = vi.fn();

    render(
      <Modal isOpen onClose={onClose} title="Show the token">
        <p>a secret worth selecting</p>
      </Modal>,
    );

    const dialog = screen.getByRole('dialog', { hidden: true });

    // Selecting text and releasing past the edge of the card is how somebody would otherwise lose
    // the secret they were in the middle of copying.
    fireEvent.mouseDown(screen.getByText('a secret worth selecting'));
    fireEvent.click(dialog);

    expect(onClose).not.toHaveBeenCalled();
  });

  it('asks to be closed when the browser closes it', () => {
    const onClose = vi.fn();

    render(
      <Modal isOpen onClose={onClose} title="Create a token">
        <p>the form</p>
      </Modal>,
    );

    fireEvent(screen.getByRole('dialog', { hidden: true }), new Event('close'));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('does not ask to be closed when its owner closed it', () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <Modal isOpen onClose={onClose} title="Device settings">
        <p>the form</p>
      </Modal>,
    );

    // A device's settings close to make way for the removal confirmation. Passing that `close` on
    // shut the settings' owner, and the confirmation with it, a moment after it appeared.
    rerender(
      <Modal isOpen={false} onClose={onClose} title="Device settings">
        <p>the form</p>
      </Modal>,
    );

    expect(onClose).not.toHaveBeenCalled();
  });

  it('keeps an outer dialog open when a dialog inside it closes', () => {
    const onOuterClose = vi.fn();

    render(<Nested onOuterClose={onOuterClose} />);

    // The picker's `close` event does not bubble in the DOM, but React delivers it to every
    // `onClose` above the target all the same - which used to shut the edit dialog under it.
    fireEvent.click(screen.getByRole('button', { name: 'Pick' }));

    expect(onOuterClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Edit a device', hidden: true })).toBeTruthy();
  });

  it('ignores the backdrop when the dialog opts out', () => {
    const onClose = vi.fn();

    render(
      <Modal isOpen onClose={onClose} title="Recovery codes" closesOnBackdrop={false}>
        <p>shown once</p>
      </Modal>,
    );

    const dialog = screen.getByRole('dialog', { hidden: true });

    fireEvent.mouseDown(dialog);
    fireEvent.click(dialog);

    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('Modal motion', () => {
  let animate: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    animate = vi.fn();
    // jsdom does not animate: a stand-in records what would play.
    Object.defineProperty(HTMLElement.prototype, 'animate', {
      configurable: true,
      writable: true,
      value: animate,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    Reflect.deleteProperty(HTMLElement.prototype, 'animate');
    delete document.documentElement.dataset['motion'];
  });

  it('grows out of the element it was opened from', () => {
    const tile = document.createElement('button');

    document.body.append(tile);
    render(
      <Modal isOpen onClose={vi.fn()} title="Kitchen" origin={tile}>
        <p>the room</p>
      </Modal>,
    );

    expect(animate).toHaveBeenCalledOnce();

    const [keyframes] = animate.mock.calls[0] as [Keyframe[]];

    expect(String(keyframes[0]?.['transform'])).toMatch(/^translate\(.*\) scale\(.*\)$/u);
    expect(screen.getByRole('dialog', { hidden: true }).hasAttribute('data-grows')).toBe(true);
    tile.remove();
  });

  it('plays nothing when motion is reduced', () => {
    const tile = document.createElement('button');

    document.body.append(tile);
    document.documentElement.dataset['motion'] = 'reduced';
    render(
      <Modal isOpen onClose={vi.fn()} title="Kitchen" origin={tile}>
        <p>the room</p>
      </Modal>,
    );

    expect(animate).not.toHaveBeenCalled();
    tile.remove();
  });

  it('moves between views at their own pace, and marks a phone sheet', () => {
    const phone = globalThis.matchMedia;

    // A phone's width, and no wish for less motion.
    vi.spyOn(globalThis, 'matchMedia').mockImplementation((query: string) =>
      Object.assign(phone(query), { matches: query.includes('max-width') }),
    );

    render(
      <Modal isOpen onClose={vi.fn()} title="Kitchen" layout="card" view="room" isSheetOnPhone>
        <p>the room</p>
      </Modal>,
    );

    const dialog = screen.getByRole('dialog', { hidden: true });

    expect(dialog.className).toContain('duration-280');
    expect(dialog.hasAttribute('data-sheet')).toBe(true);
    expect(animate.mock.calls[0]?.[0]).toEqual([
      { transform: 'translateY(100%)' },
      { transform: 'none' },
    ]);
  });

  it('fades the new content in when the view changes', () => {
    const { rerender } = render(
      <Modal isOpen onClose={vi.fn()} title="Kitchen" layout="card" view="room">
        <p>the room</p>
      </Modal>,
    );

    expect(animate).not.toHaveBeenCalled();

    rerender(
      <Modal isOpen onClose={vi.fn()} title="Edit room" layout="card" view="form">
        <p>the form</p>
      </Modal>,
    );

    expect(animate).toHaveBeenCalled();
    expect(animate.mock.calls[0]?.[0]).toEqual([{ opacity: 0 }, { opacity: 1 }]);
  });

  it('is shown again when the browser shuts it and its owner keeps it', () => {
    const onClose = vi.fn();

    render(
      <Modal isOpen onClose={onClose} title="Installing">
        <p>Body</p>
      </Modal>,
    );

    const dialog = screen.getByRole<HTMLDialogElement>('dialog', { hidden: true });

    dialog.close();
    fireEvent(dialog, new Event('close'));

    expect(onClose).toHaveBeenCalled();
    expect(dialog.open).toBe(true);
  });

  it('finds a view gone back to where it was scrolled to, and starts another at its top', () => {
    const { container, rerender } = render(
      <Modal isOpen onClose={vi.fn()} title="Install" layout="card" view="list">
        <p>Results</p>
      </Modal>,
    );
    const body = container.querySelector<HTMLElement>('.overflow-y-auto')!;

    body.scrollTop = 420;
    fireEvent.scroll(body);
    rerender(
      <Modal isOpen onClose={vi.fn()} title="Install" layout="card" view="item">
        <p>Page</p>
      </Modal>,
    );

    expect(body.scrollTop).toBe(0);

    rerender(
      <Modal isOpen onClose={vi.fn()} title="Install" layout="card" view="list">
        <p>Results</p>
      </Modal>,
    );

    expect(body.scrollTop).toBe(420);
  });

  it('hands Escape to its own handler when given one, and keeps the rest closing', () => {
    const onClose = vi.fn();
    const onEscape = vi.fn();

    render(
      <Modal isOpen onClose={onClose} onEscape={onEscape} title="Edit tag" layout="card">
        <p>the form</p>
      </Modal>,
    );

    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onEscape).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Close', hidden: true }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('keeps one tall height when asked, and follows its content otherwise', () => {
    const { rerender } = render(
      <Modal isOpen onClose={vi.fn()} title="Pick" layout="card" height="tall" isSheetOnPhone>
        <p>the list</p>
      </Modal>,
    );

    const dialog = screen.getByRole('dialog', { hidden: true });

    expect(dialog.className).toContain('h-[min(47.5rem,calc(100dvh-3rem))]');
    expect(dialog.className).toContain('max-sm:h-[90dvh]');
    expect(dialog.className).not.toContain('var(--modal-height)');

    rerender(
      <Modal isOpen onClose={vi.fn()} title="Pick" layout="card">
        <p>the list</p>
      </Modal>,
    );

    expect(dialog.className).toContain('h-[min(var(--modal-height),88vh)]');
    expect(dialog.className).not.toContain('47.5rem');
  });
});

describe('ModalActions', () => {
  it('lays two buttons out evenly', () => {
    render(
      <Modal
        isOpen
        onClose={vi.fn()}
        title="Add room"
        layout="card"
        footer={
          <ModalActions layout="even">
            <Button variant="ghost">Cancel</Button>
            <Button>Add room</Button>
          </ModalActions>
        }
      >
        <p>the form</p>
      </Modal>,
    );

    const row = screen.getByRole('button', { name: 'Cancel', hidden: true }).parentElement;

    expect(row?.className).toContain('grid-cols-2');
    expect(row?.className).toContain('grid');
  });
});
