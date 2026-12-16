/**
 * Every dialog of the Tags page, as one: a tag's form, and the views it moves between. One `Modal`,
 * so going from one view to another keeps the card where it is and only moves its width and height
 * while the new content fades in; it opens out of the tile or the button that asked for it, and on
 * a phone it is a sheet.
 *
 * Each view keeps what it holds - a draft, a search, the ticks - in the view itself, so Cancel goes
 * back to the one it came from as it was left. Escape steps back one (the delete question, then the
 * view before); the close button and the backdrop shut them all, dropping anything unsaved.
 */
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import type { RoleView, TagCreate, TagView } from '@nebulahome/contracts';
import { Modal } from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import type { DeviceIcons } from '@/routes/library/device-icon';
import { tagContentsFrame, type TagContentsView } from '@/routes/library/tags/tag-contents-view';
import { tagFormFrame, type TagFormView } from '@/routes/library/tags/tag-form-view';
import { tagPickFrame, type TagPickView } from '@/routes/library/tags/tag-pick-view';
import type { TagHouse } from '@/routes/library/tags/use-tag-carriers';
import { useTags } from '@/routes/library/use-tags';

/** What opens the dialog: the view it starts in, and the element it grows out of. */
export type TagsOpening = { readonly view: TagsView; readonly origin: HTMLElement | null };

/** A view of the dialog, with what it holds. */
export type TagsView = TagFormView | TagContentsView | TagPickView;

/** What a view puts in the dialog. */
export type TagsFrame = {
  /** Which content this is: a change of it moves the card. */
  readonly key: string;
  readonly title: string;
  readonly description?: ReactNode;
  readonly lead?: ReactNode;
  readonly trail?: ReactNode;
  readonly size: 'brief' | 'large';
  readonly height?: 'content' | 'tall';
  readonly body: ReactNode;
  readonly footer?: ReactNode;
};

/** What a view reads and does. */
export type TagsDialogContext = {
  readonly t: ReturnType<typeof useTranslation>['t'];
  readonly tags: readonly TagView[];
  readonly house: TagHouse;

  /** The devices' and entities' icons. */
  readonly icons: DeviceIcons;

  /** The tags' icons. */
  readonly tagIcons: DeviceIcons;
  readonly roles: readonly RoleView[];
  readonly queryClient: QueryClient;

  /** Whether the viewer may make, change and delete tags. */
  readonly canWrite: boolean;

  /**
   * A tag by id.
   *
   * @param tagId - Its id.
   * @returns The tag, or undefined once it is gone.
   */
  readonly tagOf: (tagId: string) => TagView | undefined;

  /**
   * Changes what the view holds, while it is still the one shown.
   *
   * @param kind - Which view.
   * @param change - From the view as it is to the view as it becomes.
   */
  readonly update: <TKind extends TagsView['kind']>(
    kind: TKind,
    change: (view: Extract<TagsView, { readonly kind: TKind }>) => TagsView,
  ) => void;

  /**
   * Moves to another view.
   *
   * @param view - The view.
   */
  readonly go: (view: TagsView) => void;

  /** Goes back to the view this one came from, or shuts the dialog. */
  readonly cancel: () => void;

  /** Shuts every view. */
  readonly closeAll: () => void;

  /**
   * Rings a tag's tile once.
   *
   * @param tagId - The tag.
   */
  readonly pulse: (tagId: string) => void;

  /**
   * Makes a tag.
   *
   * @param request - Its name, colour and perhaps icon.
   * @returns The tag.
   */
  readonly create: (request: TagCreate) => Promise<TagView>;

  /** A tag was made: the page clears its search, so its tile shows. */
  readonly onCreated: () => void;
};

/** What the dialog needs. */
export type TagsDialogsProps = {
  readonly opening: TagsOpening;
  readonly tags: readonly TagView[];
  readonly house: TagHouse;
  readonly icons: DeviceIcons;
  readonly tagIcons: DeviceIcons;
  readonly roles: readonly RoleView[];

  /** Shuts the dialog. */
  readonly onClose: () => void;

  /**
   * Rings a tag's tile once.
   *
   * @param tagId - The tag.
   */
  readonly onPulse: (tagId: string) => void;

  /** A tag was made. */
  readonly onCreated: () => void;
};

/**
 * Renders the dialog.
 *
 * @param props - See {@link TagsDialogsProps}.
 * @returns The dialog.
 */
export function TagsDialogs(props: TagsDialogsProps) {
  const { t } = useTranslation();

  const { opening, tags, house, icons, tagIcons, roles, onClose, onPulse, onCreated } = props;
  const queryClient = useQueryClient();
  const { create } = useTags();
  const canWrite = useSession((state) => state.can)('tag:write');
  const byId = new Map(tags.map((tag) => [tag.id, tag]));

  /**
   * A tag by id.
   *
   * @param tagId - Its id.
   * @returns The tag, or undefined once it is gone.
   */
  const tagOf = (tagId: string): TagView | undefined => byId.get(tagId);

  const [view, setView] = useState<TagsView>(opening.view);

  /** Goes back one view, or shuts the dialog when there is none. */
  const cancel = (): void => {
    if (view.back === undefined) {
      onClose();
    } else {
      setView(view.back);
    }
  };

  const context: TagsDialogContext = {
    t,
    tags,
    house,
    icons,
    tagIcons,
    roles,
    queryClient,
    canWrite,
    tagOf,
    pulse: onPulse,
    create,
    onCreated,
    closeAll: onClose,
    go: setView,
    cancel,

    /**
     * Changes what the view holds, while it is still the one shown.
     *
     * @param kind - Which view.
     * @param change - From the view as it is to the view as it becomes.
     */
    update: (kind, change) => {
      setView((current) =>
        current.kind === kind
          ? change(current as Extract<TagsView, { kind: typeof kind }>)
          : current,
      );
    },
  };

  // The tag went while it was open - deleted, here or elsewhere: nothing is left to show.
  const tag = view.tagId === null ? undefined : byId.get(view.tagId);
  const isGone = view.tagId !== null && tag === undefined;

  useEffect(() => {
    if (isGone) {
      onClose();
    }
  }, [isGone, onClose]);

  const frame =
    view.kind === 'form'
      ? tagFormFrame(view, context)
      : tag === undefined
        ? null
        : view.kind === 'contents'
          ? tagContentsFrame(view, tag, context)
          : tagPickFrame(view, tag, context);

  if (frame === null) {
    return null;
  }

  /** Escape: the delete question first, then the view before, then the dialog. */
  const onEscape = (): void => {
    if (view.kind === 'form' && view.isConfirming) {
      context.update('form', (current) => ({ ...current, isConfirming: false }));
    } else {
      cancel();
    }
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      onEscape={onEscape}
      layout="card"
      isSheetOnPhone
      origin={opening.origin}
      view={frame.key}
      size={frame.size}
      height={frame.height ?? 'content'}
      title={frame.title}
      description={frame.description}
      lead={frame.lead}
      trail={frame.trail}
      footer={frame.footer}
    >
      {frame.body}
    </Modal>
  );
}
