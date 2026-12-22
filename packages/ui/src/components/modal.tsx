/**
 * A dialog.
 *
 * Built on the browser's own `<dialog>` rather than on a div with a high `z-index`, because
 * everything that makes a dialog a dialog is already in there: focus moves into it and cannot
 * leave, Escape closes it, the rest of the page becomes inert, and a screen reader announces it
 * as a dialog. A hand-rolled overlay has to reimplement all of that, and the reimplementation is
 * where the keyboard trap goes missing.
 *
 * `showModal()` is imperative, so opening it is an effect - one of the few places an effect is
 * the right tool rather than a smell. It synchronises a React prop with a DOM method; it does
 * not derive state.
 *
 * Clicking the backdrop closes it, and `closesOnBackdrop` turns that off for the dialogs where it
 * would cost something. Losing a half-typed form or a secret shown once to a misplaced click is a
 * worse failure than the press it costs to reach Cancel, so a dialog holding either of those
 * should opt out; for the rest, dismissing by clicking away is what people expect and not doing
 * it reads as the dialog being stuck.
 *
 * A drag that starts inside and ends on the backdrop is not a click on the backdrop. Selecting
 * the text of a token and releasing past the edge of the card is exactly how somebody would lose
 * the token they were copying, so the press and the release both have to land outside.
 *
 * Escape is handled here rather than left to the element, and on the document rather than on the
 * dialog. A modal dialog is meant to dismiss itself on what the specification calls a close
 * request, but what counts as one is the browser's business - and in the browser this was checked
 * in, the keydown reached the dialog while neither `cancel` nor `close` ever followed. Listening
 * on the dialog fixed that until focus was not inside it, which happens the moment the button
 * somebody had focused is the one that just disappeared: focus falls back to the body and the
 * key never bubbles through the dialog at all. The document hears it wherever it lands.
 *
 * Anything dismissible *inside* a dialog therefore has to stop Escape propagating once it has
 * handled it, or one press closes both. The dropdown does.
 *
 * A dialog can carry a second card beside its own - `aside` - for what the form is filled in
 * from: the models a device can be added as, which is a list of its own to scroll and search and
 * not a field of the form. The two are separate cards on the one backdrop, the side one as tall as
 * the dialog's own and scrolling inside itself however long its list is; on a narrow window it
 * stands above the dialog instead. They are one dialog to the browser: one focus trap, one
 * Escape, one title.
 */
import { cva, type VariantProps } from 'class-variance-authority';
import {
  Component,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
  type RefObject,
  type SyntheticEvent,
} from 'react';
import { useTranslation } from 'react-i18next';

import { brandOf } from '../lib/brand.js';
import { cn } from '../lib/cn.js';
import { isMotionReduced, playMotion } from '../lib/motion.js';
import { PHONE_QUERY } from '../lib/phone-query.js';

import { AppIcon } from './app-icon.js';
import { IconButton } from './icon-button.js';

/*
 * The dialog arrives and leaves; it does not stay moved.
 *
 * Opening, the backdrop darkens and the card fades in from a shade smaller (`animate-dialog-in`).
 * The scale is an animation with no fill, so it is gone once played: a `transform` left on the
 * dialog makes it the containing block of every `position: fixed` descendant, and the dropdown
 * inside is fixed exactly to escape the dialog's scrolling box - a dialog that kept rising four
 * pixels put the role list back inside it, with a scrollbar, ten pixels too wide.
 *
 * Closing, the dialog is gone at once - closed, or unmounted with whatever held it - so what fades
 * out with its backdrop is a copy of it as it last looked (`fadeOut`), taken before the render that
 * closes it has emptied it (`Closing`).
 *
 * One dialog opening as another closes - a wizard going on to a dialog of its own - takes over its
 * backdrop: two that faded past each other let the page show through for a moment (`handOver`).
 *
 * While it is open the card follows the height of what it holds (`useFollowedHeight`), so a step that
 * takes the place of another slides it to its new height instead of snapping it there.
 *
 * A dialog given an `origin` grows out of it instead (the tile or the button it was opened from),
 * and one shown as a sheet on a phone slides up from the bottom: both played from script, and the
 * opening's own `dialog-in` is skipped for them (`data-grows`). Neither leaves a transform behind.
 */
/** The curve the dialog's own motion follows: quick out of the start, settling softly. */
const EASE = 'cubic-bezier(0.16, 1, 0.3, 1)';

/** What a dialog shown as a sheet on a phone adds below 640 px. */
const SHEET_ON_PHONE =
  'max-sm:mx-0 max-sm:mt-auto max-sm:mb-0 max-sm:w-full max-sm:max-w-none max-sm:max-h-[90dvh] max-sm:rounded-b-none max-sm:rounded-t-[1.5rem]';

/** What a card of a dialog is drawn as: the dialog's own, and the one beside it. */
const CARD =
  'reveal rounded-dialog border border-border-strong bg-surface text-foreground shadow-dialog';

/** What every dialog is: centred over a backdrop, both arriving. */
const DIALOG = 'm-auto p-0 backdrop:bg-scrim backdrop:animate-backdrop-in';

/**
 * The frame of a dialog that draws no card of its own - a pair, or a bare dialog: the whole
 * window, see-through, what it holds centred and scrolling when taller than the window. A frame
 * the size of its cards clipped them - their shadows reach well past their edges and were cut off
 * square under the card - and gave itself a scrollbar while a card arrived from a little lower.
 */
const FRAME =
  'size-full max-h-none max-w-none overflow-y-auto border-0 bg-transparent p-4 text-foreground shadow-none open:flex';

/** How wide a pair is, by the size of the dialog's own card. */
const PAIR_WIDTH = {
  small: 'w-[min(94vw,45rem)]',
  medium: 'w-[min(94vw,48rem)]',
  brief: 'w-[min(94vw,59rem)]',
  form: 'w-[min(94vw,59rem)]',
  large: 'w-[min(94vw,59rem)]',
  wide: 'w-[min(94vw,59rem)]',
  picker: 'w-[min(94vw,59rem)]',
  xlarge: 'w-[min(94vw,59rem)]',
} as const;

/** The last dialog opened, and when: how one that closes after it knows it was replaced. */
let lastOpened: { readonly element: HTMLDialogElement; readonly at: number } | null = null;

/** How close to each other one dialog closes and another opens to be a replacement: one press. */
const SAME_PRESS_MS = 100;

/**
 * Keeps the backdrop as it is when one dialog takes the place of another: the one that comes has it
 * whole from the start, and the copy that fades out leaves without one.
 *
 * @param next - The dialog that comes.
 * @param ghost - The copy of the one that goes.
 */
function handOver(next: HTMLDialogElement, ghost: Element): void {
  next.toggleAttribute('data-replaces', true);
  ghost.toggleAttribute('data-replaced', true);
}

/**
 * Opens a dialog, taking over the backdrop of one fading out.
 *
 * @param element - The dialog.
 */
function openModal(element: HTMLDialogElement): void {
  const ghost = globalThis.document.querySelector('.modal-ghost');

  element.toggleAttribute('data-replaces', false);

  if (ghost !== null) {
    handOver(element, ghost);
  }

  element.showModal();
  lastOpened = { element, at: performance.now() };
}

/**
 * Follows the height of what a dialog holds. The height is set as `--modal-height`, which the
 * dialog's class reads and slides to; until it is first measured, and in a layout that does not
 * follow, the dialog is as tall as the browser makes it.
 *
 * Each part is measured, not the card: the card is as tall as the dialog, which is what is moving.
 * While a part of it slides open by itself (`Collapse`) the dialog goes along at once, since sliding
 * after something that slides is always late and cuts off the foot.
 *
 * @param dialog - The dialog.
 * @param parts - What its card is made of, top to bottom; those not drawn are null.
 * @param isFollowing - Whether this layout follows.
 * @param hasFooter - Whether the foot is drawn, which changes what there is to measure.
 */
function useFollowedHeight(
  dialog: RefObject<HTMLDialogElement | null>,
  parts: readonly RefObject<HTMLElement | null>[],
  isFollowing: boolean,
  hasFooter: boolean,
): void {
  useLayoutEffect(() => {
    const element = dialog.current;

    if (!isFollowing || element === null || typeof ResizeObserver === 'undefined') {
      return undefined;
    }

    const heights = new Map<Element, number>();
    let moves = 0;

    /** Moves the dialog to the height of its parts; shut, it has none. */
    const follow = (): void => {
      const content = [...heights.values()].reduce((sum, height) => sum + height, 0);

      if (content === 0) {
        element.style.removeProperty('--modal-height');

        return;
      }

      const style = globalThis.getComputedStyle(element);
      const edges =
        Number.parseFloat(style.borderTopWidth) + Number.parseFloat(style.borderBottomWidth);
      const isSliding = element
        .getAnimations({ subtree: true })
        .some(
          (each) =>
            each instanceof CSSTransition && each.transitionProperty === 'grid-template-rows',
        );
      const move = (moves += 1);

      element.toggleAttribute('data-still', isSliding);
      // Not scrolled while it moves: it is shorter than what it holds for a moment.
      element.toggleAttribute('data-moving', true);
      element.style.setProperty('--modal-height', `${String(Math.ceil(content + edges))}px`);

      void Promise.allSettled(
        element.getAnimations().map(async (animation) => animation.finished),
      ).then(() => {
        if (move === moves) {
          element.toggleAttribute('data-moving', false);
        }
      });
    };

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        heights.set(entry.target, entry.borderBoxSize[0]?.blockSize ?? 0);
      }

      follow();
    });

    for (const part of parts) {
      if (part.current !== null) {
        observer.observe(part.current);
      }
    }

    return () => {
      observer.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the parts are the same refs every time.
  }, [dialog, isFollowing, hasFooter]);
}

/** A copy of a dialog as it last looked, and how far its scrolled boxes were scrolled. */
type Snapshot = {
  readonly ghost: HTMLDialogElement;

  /** Each scrolled box, by its place among the dialog's elements, and how far down it was. */
  readonly scrolls: readonly (readonly [number, number])[];
};

/**
 * Copies a dialog while it is still in the page, to fade out once it is gone.
 *
 * @param dialog - The dialog.
 * @returns The copy, or null where nothing animates - a test's DOM.
 */
function snapshotOf(dialog: HTMLDialogElement): Snapshot | null {
  if (typeof dialog.getAnimations !== 'function') {
    return null;
  }

  const ghost = dialog.cloneNode(true) as HTMLDialogElement;
  const scrolls = [dialog, ...dialog.querySelectorAll('*')].flatMap((element, index) =>
    element.scrollTop > 0 ? [[index, element.scrollTop] as const] : [],
  );

  return { ghost, scrolls };
}

/**
 * Fades a dialog's copy out over the page, backdrop and all.
 *
 * Shown as a popover rather than as a modal: in the top layer with a backdrop of its own, but
 * nothing behind it turns inert and focus stays where it is - so a dialog opened as this one
 * closes, a wizard's next step, has the keyboard at once. Removed once its animation ends, or at
 * once where there is none: for somebody who asked for less motion.
 *
 * @param snapshot - See {@link Snapshot}.
 */
function fadeOut(snapshot: Snapshot): void {
  const { ghost, scrolls } = snapshot;

  ghost.popover = 'manual';
  ghost.inert = true;
  ghost.setAttribute('aria-hidden', 'true');
  ghost.classList.add('modal-ghost');
  globalThis.document.body.append(ghost);

  try {
    ghost.showPopover();
  } catch {
    ghost.remove();

    return;
  }

  if (lastOpened?.element.open === true && performance.now() - lastOpened.at < SAME_PRESS_MS) {
    handOver(lastOpened.element, ghost);
  }

  const boxes = [ghost, ...ghost.querySelectorAll('*')];

  for (const [index, top] of scrolls) {
    const box = boxes[index];

    if (box !== undefined) {
      box.scrollTop = top;
    }
  }

  const animations = ghost.getAnimations();

  if (animations.length === 0) {
    ghost.remove();

    return;
  }

  void Promise.allSettled(animations.map(async (animation) => animation.finished)).then(() => {
    ghost.remove();
  });
}

/** What closing a dialog needs: whether it is to be open, and the dialog. */
type ClosingProps = {
  readonly isOpen: boolean;
  readonly dialog: RefObject<HTMLDialogElement | null>;
};

/**
 * Closes a dialog when it stops being open, and fades a copy of it out.
 *
 * The copy has to be taken before React changes the dialog. A dialog's content is usually drawn
 * from what opened it - the line, the device, the step - and the render that closes it is the one
 * that takes that away, so a copy taken after it is an empty card: the words went first and the card
 * after them. `getSnapshotBeforeUpdate` is React's one moment between the render and the change to
 * the page, and only a class has it.
 */
class Closing extends Component<ClosingProps> {
  /**
   * Copies the dialog as it still looks, when this render closes it.
   *
   * @param previous - The props before this render.
   * @returns The copy, or null when nothing closes.
   */
  override getSnapshotBeforeUpdate(previous: ClosingProps): Snapshot | null {
    const element = this.props.dialog.current;

    return previous.isOpen && !this.props.isOpen && element?.open === true
      ? snapshotOf(element)
      : null;
  }

  /**
   * Closes the dialog, and fades the copy out.
   *
   * @param previous - Unused.
   * @param state - Unused.
   * @param snapshot - The copy, from {@link Closing.getSnapshotBeforeUpdate}.
   */
  override componentDidUpdate(
    previous: ClosingProps,
    state: unknown,
    snapshot: Snapshot | null,
  ): void {
    const element = this.props.dialog.current;

    if (this.props.isOpen || element?.open !== true) {
      return;
    }

    element.close();

    if (snapshot !== null) {
      fadeOut(snapshot);
    }
  }

  /**
   * Draws nothing: it only times the close.
   *
   * @returns Nothing.
   */
  override render(): null {
    return null;
  }
}

// Its width slides too, when a caller changes `size` for another view; no dialog that keeps its
// size moves.
const dialogBox = cva(
  cn(
    DIALOG,
    CARD,
    'open:not-data-grows:animate-dialog-in',
    'transition-[width] duration-280 ease-[cubic-bezier(0.16,1,0.3,1)]',
  ),
  {
    variants: {
      size: {
        /** A confirmation, or one field. */
        small: 'w-[min(92vw,26rem)]',

        /** The default: a short form. */
        medium: 'w-[min(92vw,29rem)]',

        /** A few fields and a choice: an entity's settings. */
        brief: 'w-[min(92vw,35rem)]',

        /** A form of a few sections: a device's settings, the code a Matter device is added by. */
        form: 'w-[min(92vw,37.5rem)]',

        /** A form with several fields, or something with a list in it. */
        large: 'w-[min(92vw,40rem)]',

        /** Two things side by side, and what joins them: a twin found, offered to link. */
        wide: 'w-[min(92vw,42.5rem)]',

        /** A picker of choices laid out two to a row: the automation editor's Add a block. */
        picker: 'w-[min(92vw,45rem)]',

        /** A dialog with pages of its own: the install dialogs' search and an item's page. */
        xlarge: 'w-[min(94vw,58rem)]',
      },
    },
    defaultVariants: { size: 'medium' },
  },
);

/** What a dialog's actions need. */
export type ModalActionsProps =
  | {
      /** The buttons at the end, in order: a quiet one, then the one that acts. */
      readonly children: ReactNode;

      /** What sits at the start, apart from them: a secondary action, a short note. */
      readonly start?: ReactNode;

      /** `ends`, the default: the start at one end, the buttons at the other. */
      readonly layout?: 'ends';
    }
  | {
      /** Two buttons, side by side, each half the footer's width. */
      readonly children: ReactNode;

      /** `even`: the buttons share the footer equally; nothing stands at the start. */
      readonly layout: 'even';

      readonly start?: never;
    };

/**
 * The footer of a `card` or `sections` dialog: something at the start, the buttons at the end.
 * Those layouts spread the footer to its two ends, so the start is kept, empty if need be. Laid
 * out `even`, two buttons take half of it each instead.
 *
 * @param props - See {@link ModalActionsProps}.
 * @returns The footer's content.
 */
export function ModalActions(props: ModalActionsProps) {
  if (props.layout === 'even') {
    return <span className="grid w-full grid-cols-2 gap-2">{props.children}</span>;
  }

  return (
    <>
      {props.start ?? <span />}
      <span className="flex items-center gap-2">{props.children}</span>
    </>
  );
}

/** What a dialog needs. */
export type ModalProps = Pick<VariantProps<typeof dialogBox>, 'size'> & {
  /** Whether it is open. */
  readonly isOpen: boolean;

  /** Called when the person dismisses it, by Escape, by the backdrop or by a control. */
  readonly onClose: () => void;

  /**
   * Called on Escape instead of `onClose`: a dialog with views steps back one (a question, a view
   * opened from another) where the backdrop and the close button shut it all.
   */
  readonly onEscape?: () => void;

  /** The heading. */
  readonly title: string;

  /** A line under it saying what this is for. */
  readonly description?: ReactNode;

  /**
   * Whether clicking away dismisses it.
   *
   * Turn it off for a dialog holding something typed or something shown once - a password, a
   * token's secret, a set of recovery codes.
   */
  readonly closesOnBackdrop?: boolean;

  /** The body. */
  readonly children: ReactNode;

  /** The controls at the foot. */
  readonly footer?: ReactNode;

  /** A second card, beside the dialog's own on a wide window and above it on a narrow one. */
  readonly aside?: ReactNode;

  /** What the second card is called, to a screen reader. */
  readonly asideLabel?: string;

  /**
   * How the card is laid out. `plain`: the title over the body, the controls at its foot.
   * `sections`: a header bar - whatever leads it, the title, a close button - a body that scrolls
   * on its own, and a foot bar; the card keeps one height, so a dialog with pages does not jump
   * as they change. `card`: the same bars round a padded body, the card as tall as what it holds
   * - a confirmation with its consequences, a short form, a job's steps. `bare`: no card at all,
   * the children are the card - a dialog that draws its own, as an entity's does; the title is
   * then only what a screen reader calls it.
   */
  readonly layout?: 'plain' | 'sections' | 'card' | 'bare';

  /** What stands before the title - a way back, an icon. */
  readonly lead?: ReactNode;

  /** In the `sections` layout: what the close button is called. */
  readonly closeLabel?: string;

  /** In the sectioned header, before the close button: a wizard's steps. */
  readonly trail?: ReactNode;

  /**
   * In the `plain` layout: a close button beside the title, for a dialog with no foot to close
   * it from - a picker, where choosing is the only other way out.
   */
  readonly hasCloseButton?: boolean;

  /** Extra classes for the dialog: a tone for its card, such as `warning-glow`, or its backdrop. */
  readonly className?: string;

  /**
   * In the `bare` layout: where the card stands. `centre`, the default; `top`, a little below the
   * window's top edge - for a card whose height changes as it is used (the command palette, as it
   * is typed in), which would otherwise jump up and down around the window's middle.
   */
  readonly placement?: 'centre' | 'top';

  /**
   * The element the dialog opens out of (a tile, a button): it grows from that element's centre and
   * size to its own. Left out, it opens as today.
   */
  readonly origin?: HTMLElement | null;

  /** On a phone (< 640 px) the dialog is a sheet at the bottom of the window that slides up. */
  readonly isSheetOnPhone?: boolean;

  /**
   * Which of several contents the dialog shows (a room, then its form): when it changes while open, the
   * card keeps its place, its width and height move to the new content's, and the content fades in.
   * A view starts at its top, and one gone back to is found where it was scrolled to.
   */
  readonly view?: string;

  /**
   * In the `card` layout: `content`, the default, follows what the card holds; `tall` keeps one
   * tall height (760 px, or the window less a margin; on a phone sheet, 90% of it), so a list that is
   * searched does not make the card jump.
   */
  readonly height?: 'content' | 'tall';

  /**
   * In the `card` layout: `bare` leaves the title to a screen reader and draws no line under the
   * bar, for a view whose content opens with its own name.
   */
  readonly head?: 'title' | 'bare';

  /**
   * Washes the card from its top left in a colour - a brand's own, calmed as a tile's is; null for
   * the accent. Left out, no wash.
   */
  readonly tint?: string | null | undefined;
};

/**
 * Renders a dialog.
 *
 * @param props - See {@link ModalProps}.
 * @returns The dialog.
 */
export function Modal(props: ModalProps) {
  const { t } = useTranslation();
  const {
    isOpen,
    onClose,
    onEscape: onEscapeGiven,
    title,
    description,
    size,
    closesOnBackdrop = true,
    children,
    footer,
    aside,
    asideLabel,
    layout = 'plain',
    lead,
    closeLabel: givenCloseLabel,
    trail,
    hasCloseButton = false,
    className,
    placement = 'centre',
    origin,
    isSheetOnPhone = false,
    view,
    height = 'content',
    head: headLook = 'title',
    tint,
  } = props;
  const isTall = height === 'tall';
  const closeLabel = givenCloseLabel ?? t('ui.modal.close', 'Close');

  const dialog = useRef<HTMLDialogElement>(null);

  // The frame two cards sit in: a press on it, between or around them, is a press on the backdrop.
  const pair = useRef<HTMLDivElement>(null);
  const isPaired = aside !== undefined && aside !== null;
  const isBare = layout === 'bare';

  // What the card is made of, measured for its height: the plain layout is one part.
  const head = useRef<HTMLElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const foot = useRef<HTMLElement>(null);
  const isFollowing = !isPaired && (layout === 'plain' || layout === 'card');

  useFollowedHeight(dialog, [head, content, foot], isFollowing, footer !== undefined);

  // Whether the press that is about to become a click started on the backdrop. A release outside
  // the card only counts when the press was outside it too.
  const pressedBackdrop = useRef(false);

  const id = useId();
  const titleId = `${id}-title`;
  const descriptionId = `${id}-description`;

  /**
   * Opens the dialog: out of its origin, up from the foot of a phone, or as every dialog does.
   *
   * @param element - The dialog.
   */
  const open = useEffectEvent((element: HTMLDialogElement): void => {
    const isSheet =
      isSheetOnPhone &&
      typeof globalThis.matchMedia === 'function' &&
      globalThis.matchMedia(PHONE_QUERY).matches;
    const from =
      !isSheet && origin?.isConnected === true && !isMotionReduced() ? origin : undefined;

    element.toggleAttribute('data-grows', isSheet || from !== undefined);
    // Its copy closes as a sheet too: down and out (`sheet-out`).
    element.toggleAttribute('data-sheet', isSheet);
    openModal(element);

    if (isSheet) {
      playMotion(element, [{ transform: 'translateY(100%)' }, { transform: 'none' }], {
        duration: 380,
        easing: EASE,
      });
    } else if (from !== undefined) {
      const start = from.getBoundingClientRect();
      const end = element.getBoundingClientRect();
      const dx = start.left + start.width / 2 - (end.left + end.width / 2);
      const dy = start.top + start.height / 2 - (end.top + end.height / 2);
      const sx = Math.max(0.3, end.width === 0 ? 1 : start.width / end.width);
      const sy = Math.max(0.2, end.height === 0 ? 1 : start.height / end.height);

      // No fill: a transform left on the dialog would hold its fixed descendants inside it.
      playMotion(
        element,
        [
          {
            opacity: 0,
            transform: `translate(${String(dx)}px, ${String(dy)}px) scale(${String(sx)}, ${String(sy)})`,
          },
          { opacity: 1, transform: 'none' },
        ],
        { duration: 380, easing: EASE },
      );
    }
  });

  // The body that scrolls, and how far down each view of it was left.
  const scroller = useRef<HTMLDivElement>(null);
  const scrolled = useRef(new Map<string | undefined, number>());

  // How often the browser has shut it by itself: a dialog its owner keeps is then shown again.
  const [shutTimes, setShutTimes] = useState(0);

  // Closing is `Closing`'s, which has to copy the dialog before this render reaches the page.
  useEffect(() => {
    const element = dialog.current;

    if (isOpen && element !== null && !element.open) {
      scrolled.current.clear();
      open(element);
    }
  }, [isOpen, shutTimes]);

  // Another view while open: what the card holds now fades in as the card moves to its size.
  const shownView = useRef(view);

  useLayoutEffect(() => {
    if (shownView.current === view) {
      return;
    }

    shownView.current = view;

    if (!isOpen) {
      return;
    }

    if (scroller.current !== null) {
      scroller.current.scrollTop = scrolled.current.get(view) ?? 0;
    }

    for (const part of [head, content, foot]) {
      if (part.current !== null) {
        playMotion(part.current, [{ opacity: 0 }, { opacity: 1 }], {
          duration: 220,
          delay: 60,
          easing: EASE,
          fill: 'backwards',
        });
      }
    }
  }, [view, isOpen]);

  // Unmounted while open - the way most dialogs close, with whatever held them - it fades out too.
  // Copied while it is still in the page, faded once React has taken it out: strict mode runs this
  // cleanup once on a dialog it keeps, which then is still there.
  useLayoutEffect(() => {
    const element = dialog.current;

    return () => {
      if (element?.open !== true) {
        return;
      }

      const snapshot = snapshotOf(element);

      queueMicrotask(() => {
        if (snapshot !== null && !element.isConnected) {
          fadeOut(snapshot);
        }
      });
    };
  }, []);

  useEffect(() => {
    if (!isOpen) {
      return undefined;
    }

    /**
     * Closes on Escape.
     *
     * @param event - The key press.
     */
    const onEscape = (event: globalThis.KeyboardEvent): void => {
      if (event.key === 'Escape') {
        (onEscapeGiven ?? onClose)();
      }
    };

    globalThis.document.addEventListener('keydown', onEscape);

    return () => {
      globalThis.document.removeEventListener('keydown', onEscape);
    };
  }, [isOpen, onClose, onEscapeGiven]);

  /**
   * Whether a press landed outside every card: on the dialog element, or on the frame of a pair.
   *
   * @param target - Where it landed.
   * @returns True for the backdrop.
   */
  const isBackdrop = (target: EventTarget): boolean =>
    target === dialog.current || (pair.current !== null && target === pair.current);

  /**
   * Records whether a press landed on the backdrop rather than on the card.
   *
   * The backdrop is part of the dialog element, so a press on it has the dialog itself as its
   * target - everything inside the card hits the padded div or one of its descendants.
   *
   * @param event - The press.
   */
  const onMouseDown = (event: MouseEvent<HTMLDialogElement>): void => {
    pressedBackdrop.current = isBackdrop(event.target);
  };

  /**
   * Closes when both halves of a click landed on the backdrop.
   *
   * @param event - The click.
   */
  const onClick = (event: MouseEvent<HTMLDialogElement>): void => {
    if (!closesOnBackdrop) {
      return;
    }

    if (pressedBackdrop.current && isBackdrop(event.target)) {
      onClose();
    }

    pressedBackdrop.current = false;
  };

  /**
   * Closes when the browser has closed this dialog - and only this one.
   *
   * A dialog opened from inside another dialog is a descendant of it, and although the native
   * `close` event does not bubble, React still hands it to every `onClose` above the target. Left
   * unchecked, picking an icon inside an edit dialog shut the edit dialog as well.
   *
   * A close that {@link Closing} made because `isOpen` turned false is not passed on either: the
   * owner already closed it, and the event arrives a task later, when the owner may have moved on.
   * Passed on, a device's settings shut the removal confirmation that had just replaced them.
   *
   * Nor does the owner have to agree: a dialog that stays while something is being done was gone
   * from the page, and could not be opened again, after a second Escape - which the browser does not
   * let a page refuse.
   *
   * @param event - The close.
   */
  const onNativeClose = (event: SyntheticEvent<HTMLDialogElement>): void => {
    if (isOpen && event.target === event.currentTarget) {
      onClose();
      setShutTimes((times) => times + 1);
    }
  };

  /**
   * Keeps the browser from closing the dialog on Escape by itself: the document's Escape handler
   * above closes it, through `onClose`, so that it fades out like every other way of closing.
   *
   * @param event - The browser's request to close.
   */
  const onCancel = (event: SyntheticEvent<HTMLDialogElement>): void => {
    if (event.target === event.currentTarget) {
      event.preventDefault();
    }
  };

  const sections = (
    <div className="flex h-[min(88vh,49rem)] flex-col">
      <header className="flex shrink-0 items-center gap-3.5 border-b border-border px-6 py-4.5">
        {lead}
        <div className="flex min-w-0 grow flex-col gap-0.5">
          <h2 id={titleId} className="truncate text-headline-sm font-medium">
            {title}
          </h2>
          {description === undefined ? null : (
            <p id={descriptionId} className="truncate text-ui-sm text-foreground-subtle">
              {description}
            </p>
          )}
        </div>
        {trail}
        <IconButton variant="raised" label={closeLabel} onClick={onClose}>
          <AppIcon id="x" size={15} />
        </IconButton>
      </header>

      {/* Positioned, so what is placed absolutely inside - the `sr-only` words of a list's rows -
       scrolls and is clipped with it, instead of stretching the dialog into a second scrollbar. */}
      <div className="relative flex min-h-0 grow flex-col overflow-y-auto">{children}</div>

      {footer === undefined ? null : (
        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 border-t border-border px-6 py-4">
          {footer}
        </footer>
      )}
    </div>
  );

  const card = (
    <div className={cn('flex h-full flex-col', isTall ? 'max-h-none' : 'max-h-[88vh]')}>
      <header
        ref={head}
        className={cn(
          'flex shrink-0 items-center gap-3.5 px-6',
          headLook === 'bare' ? 'pt-5 pb-1' : 'border-b border-border py-5',
        )}
      >
        {lead}
        <div className={cn('flex min-w-0 grow flex-col gap-0.5', headLook === 'bare' && 'sr-only')}>
          <h2 id={titleId} className="truncate text-headline-sm font-medium">
            {title}
          </h2>
          {description === undefined ? null : (
            <p id={descriptionId} className="truncate text-ui-sm text-foreground-subtle">
              {description}
            </p>
          )}
        </div>
        {trail}
        <IconButton
          label={closeLabel}
          onClick={onClose}
          className={headLook === 'bare' ? 'ml-auto' : ''}
        >
          <AppIcon id="x" size={16} />
        </IconButton>
      </header>

      {/* Positioned for the same reason as the sectioned body. The scrollbar's room is kept, inside
       the right padding, whether or not one is drawn: what it holds does not slide when one is. */}
      <div
        ref={scroller}
        className="relative min-h-0 grow scrollbar-stable overflow-y-auto in-data-moving:overflow-hidden"
        onScroll={(event) => {
          if (event.target === event.currentTarget) {
            scrolled.current.set(shownView.current, event.currentTarget.scrollTop);
          }
        }}
      >
        <div
          ref={content}
          className="flex flex-col gap-5 py-5.5 pr-[calc(1.5rem-var(--scrollbar-size))] pl-6"
        >
          {children}
        </div>
      </div>

      {footer === undefined ? null : (
        <footer
          ref={foot}
          className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border px-6 py-3.5"
        >
          {footer}
        </footer>
      )}
    </div>
  );

  const body = isBare ? (
    children
  ) : layout === 'sections' ? (
    sections
  ) : layout === 'card' ? (
    card
  ) : (
    <div ref={content} className="flex flex-col gap-5 p-6">
      <div className="flex items-start gap-3.5">
        {lead}
        <div className="flex min-w-0 grow flex-col gap-1.5">
          <h2 id={titleId} className="text-headline-sm font-medium">
            {title}
          </h2>
          {description === undefined ? null : (
            <p id={descriptionId} className="text-ui text-foreground-subtle">
              {description}
            </p>
          )}
        </div>
        {hasCloseButton ? (
          <IconButton variant="bare" label={closeLabel} onClick={onClose}>
            <AppIcon id="x" size={15} />
          </IconButton>
        ) : null}
      </div>

      {children}

      {footer === undefined ? null : <div className="flex justify-end gap-2.5">{footer}</div>}
    </div>
  );

  return (
    <>
      <Closing isOpen={isOpen} dialog={dialog} />
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions,
       jsx-a11y/click-events-have-key-events -- the handlers are here to dismiss the dialog by
       clicking its backdrop, which is a pointer affordance on top of a keyboard one that already
       exists: Escape closes it from anywhere, including when focus has fallen back to the body.
       The rule's concern is a click-only path to an action, and there is not one. Nothing inside
       the card is reached through these; they fire only when the target is the dialog element,
       which is the backdrop. */}
      <dialog
        ref={dialog}
        aria-labelledby={isBare ? undefined : titleId}
        aria-label={isBare ? title : undefined}
        aria-describedby={description === undefined || isBare ? undefined : descriptionId}
        onClose={onNativeClose}
        onCancel={onCancel}
        onMouseDown={onMouseDown}
        onClick={onClick}
        className={cn(
          isPaired || isBare
            ? cn(DIALOG, FRAME, !isBare && 'open:animate-dialog-in')
            : dialogBox({ size }),
          isFollowing &&
            cn(
              'transition-[height,width] data-moving:overflow-hidden data-still:transition-none',
              // Moving from one view to another, the card goes at the views' own pace.
              view === undefined
                ? 'duration-250 ease-out'
                : 'duration-280 ease-[cubic-bezier(0.16,1,0.3,1)]',
              layout === 'card'
                ? isTall
                  ? cn('h-[min(47.5rem,calc(100dvh-3rem))]', isSheetOnPhone && 'max-sm:h-[90dvh]')
                  : 'h-[min(var(--modal-height),88vh)]'
                : 'h-(--modal-height)',
            ),
          isSheetOnPhone && SHEET_ON_PHONE,
          tint !== undefined && 'brand-hue brand-wash',
          className,
        )}
        {...(tint == null ? {} : { style: brandOf(tint) })}
      >
        {isPaired ? (
          <div
            ref={pair}
            className={cn(
              'm-auto grid max-w-full gap-3 md:grid-cols-[17.5rem_minmax(0,1fr)] md:items-stretch',
              PAIR_WIDTH[size ?? 'medium'],
            )}
          >
            <section
              aria-label={asideLabel}
              // Sized by the grid, not by its list: a list longer than the dialog scrolls inside the
              // card instead of stretching the pair. Clipped to its corners, or the scrollbar of that
              // list runs past the rounded one at the bottom.
              className={cn(
                CARD,
                'flex max-h-80 min-h-0 flex-col overflow-hidden md:max-h-none md:[contain:size]',
              )}
            >
              {aside}
            </section>
            <div className={cn(CARD, 'min-w-0')}>{body}</div>
          </div>
        ) : isBare ? (
          // The card arrives by itself, so the frame only places it.
          <div
            className={cn(
              'max-w-full',
              placement === 'top' ? 'mx-auto mt-[calc(12vh-1rem)] mb-auto' : 'm-auto',
            )}
          >
            {body}
          </div>
        ) : (
          body
        )}
      </dialog>
    </>
  );
}
