/**
 * The New / Edit tag view of the Tags page's dialog: a name with its icon, a colour and how the tag
 * will look (`TagFormFields`), and for a tag that exists, a way to delete it - asked in the footer,
 * naming what it comes off and the roles that lose access through it.
 */
import { useEffect, useRef } from 'react';
import { Trans } from 'react-i18next';

import type { TagColor, TagView } from '@nebulahome/contracts';
import { AppIcon, Button, FormMessage, ModalActions, toast } from '@nebulahome/ui';

import { listFormat } from '@/i18n/formatters';
import { toMessage } from '@/lib/error-message';
import { deleteTag, LIBRARY_QUERY_KEYS, updateTag } from '@/library/api';
import { ConfirmRemoval } from '@/routes/library/confirm-removal';
import {
  isTagDraftChanged,
  newTagDraft,
  storedIconOf,
  tagDraftClash,
  tagDraftOf,
  TagFormFields,
  type TagDraft,
} from '@/routes/library/tag-form';
import { tagPickView } from '@/routes/library/tags/tag-pick-view';
import type { TagsDialogContext, TagsFrame, TagsView } from '@/routes/library/tags/tags-dialogs';
import { describeTagLong, rolesCarrying } from '@/routes/library/tags/use-tag-carriers';

/** The form, as it stands. */
export type TagFormView = {
  readonly kind: 'form';

  /** The tag being edited; null for a new one. */
  readonly tagId: string | null;
  readonly draft: TagDraft;

  /** Whether the footer asks whether to delete it. */
  readonly isConfirming: boolean;
  readonly isBusy: boolean;

  /** Why the last try failed. */
  readonly problem: string | null;

  /** The view Cancel goes back to. */
  readonly back?: TagsView;
};

/** Below this width the dialog is a sheet, and the keyboard is not raised for it. */
const PHONE_QUERY = '(max-width: 639.98px)';

/**
 * The form of a new tag.
 *
 * @param tags - Every tag, for its colour.
 * @param name - The name it starts with.
 * @param preset - A colour and an icon picked for it.
 * @param preset.color - The colour.
 * @param preset.icon - The icon.
 * @returns The view.
 */
export function newTagForm(
  tags: readonly TagView[],
  name = '',
  preset?: { readonly color: TagColor; readonly icon: string },
): TagFormView {
  return {
    kind: 'form',
    tagId: null,
    draft: newTagDraft(tags, name, preset),
    isConfirming: false,
    isBusy: false,
    problem: null,
  };
}

/**
 * The form of a tag that exists.
 *
 * @param tag - The tag.
 * @param back - The view Cancel goes back to.
 * @returns The view.
 */
export function editTagForm(tag: TagView, back?: TagsView): TagFormView {
  return {
    kind: 'form',
    tagId: tag.id,
    draft: tagDraftOf(tag),
    isConfirming: false,
    isBusy: false,
    problem: null,
    ...(back === undefined ? {} : { back }),
  };
}

/**
 * The fields, with the name focused once the dialog has opened - on a desktop, where it raises no
 * keyboard.
 *
 * @param props - The view and the dialog's context.
 * @param props.view - The form.
 * @param props.context - The dialog's context.
 * @param props.onSubmit - Enter in the name.
 * @returns The body.
 */
function TagFormBody(props: {
  readonly view: TagFormView;
  readonly context: TagsDialogContext;
  readonly onSubmit: () => void;
}) {
  const { view, context, onSubmit } = props;
  const name = useRef<HTMLInputElement>(null);
  const editing = view.tagId === null ? undefined : context.tagOf(view.tagId);

  useEffect(() => {
    if (globalThis.matchMedia(PHONE_QUERY).matches) {
      return undefined;
    }

    // After the dialog has opened, which moves the focus to its first control.
    const timer = globalThis.setTimeout(() => {
      name.current?.focus();
    });

    return () => {
      globalThis.clearTimeout(timer);
    };
  }, []);

  return (
    <>
      <TagFormFields
        draft={view.draft}
        onChange={(draft) => {
          context.update('form', (current) => ({ ...current, draft, problem: null }));
        }}
        tags={context.tags}
        editing={editing}
        swatchSize="medium"
        hasPreview
        nameRef={name}
        onSubmit={onSubmit}
      />
      {view.problem === null ? null : <FormMessage>{view.problem}</FormMessage>}
    </>
  );
}

/**
 * Lays the form out in the dialog.
 *
 * @param view - The form.
 * @param context - The dialog's context.
 * @returns The frame.
 */
export function tagFormFrame(view: TagFormView, context: TagsDialogContext): TagsFrame {
  const { t } = context;
  const tag = view.tagId === null ? undefined : context.tagOf(view.tagId);
  const name = view.draft.name.trim();
  const isValid = name !== '' && tagDraftClash(view.draft, context.tags, tag) === undefined;
  const canSave = isValid && (tag === undefined || isTagDraftChanged(view.draft, tag));

  /**
   * Marks the form busy, or shows why it failed.
   *
   * @param patch - What changes.
   */
  const patch = (patch: Partial<TagFormView>): void => {
    context.update('form', (current) => ({ ...current, ...patch }));
  };

  /** Makes the tag, then asks what it groups. */
  const create = async (): Promise<void> => {
    const icon = storedIconOf(view.draft);

    patch({ isBusy: true, problem: null });

    try {
      const made = await context.create({
        name,
        color: view.draft.color,
        ...(icon === null ? {} : { icon }),
      });

      context.onCreated();
      context.pulse(made.id);
      // Made: what does it group? From here Skip shuts the dialog - there is no way back.
      context.go(tagPickView(made, context.house, { fresh: true }));
    } catch (error) {
      patch({ isBusy: false, problem: toMessage(error) });
    }
  };

  /** Sends what changed, then goes back. */
  const save = async (): Promise<void> => {
    if (tag === undefined) {
      return;
    }

    const icon = storedIconOf(view.draft, tag);

    patch({ isBusy: true, problem: null });

    try {
      await updateTag(tag.id, {
        ...(name === tag.name ? {} : { name }),
        ...(view.draft.color === tag.color ? {} : { color: view.draft.color }),
        ...(icon === tag.icon ? {} : { icon }),
      });
      await context.queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEYS.tags });
      context.pulse(tag.id);
      context.cancel();
      toast.success({ title: t('library.tags.saved', 'Saved {{name}}', { name }) });
    } catch (error) {
      patch({ isBusy: false, problem: toMessage(error) });
    }
  };

  /** Deletes the tag, and shuts every view. */
  const remove = async (): Promise<void> => {
    if (tag === undefined) {
      return;
    }

    patch({ isBusy: true, problem: null });

    try {
      await deleteTag(tag.id);
      await Promise.all([
        context.queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEYS.tags }),
        context.queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEYS.devices }),
        context.queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEYS.entities }),
      ]);
      context.closeAll();
      toast.success({ title: t('library.tags.deleted', 'Deleted {{name}}', { name: tag.name }) });
    } catch (error) {
      patch({ isBusy: false, isConfirming: false, problem: toMessage(error) });
    }
  };

  /** Creates or saves, when the draft can be. */
  const submit = (): void => {
    if (canSave && !view.isBusy) {
      void (tag === undefined ? create() : save());
    }
  };

  const roles = tag === undefined ? [] : rolesCarrying(tag, context.roles);

  const footer =
    tag === undefined ? (
      <ModalActions layout="even">
        <Button variant="ghost" disabled={view.isBusy} onClick={context.cancel}>
          {t('common.cancel', 'Cancel')}
        </Button>
        <Button disabled={!canSave} isBusy={view.isBusy} onClick={submit}>
          {t('library.tags.createTag', 'Create tag')}
        </Button>
      </ModalActions>
    ) : view.isConfirming ? (
      <ConfirmRemoval
        question={
          roles.length === 0 ? (
            <Trans
              i18nKey="library.tags.deleteQuestion"
              defaults="Delete <0>{{name}}</0>? It comes off {{use}}."
              values={{ name: tag.name, use: describeTagLong(tag) }}
              components={[<b key="name" className="font-medium text-foreground" />]}
            />
          ) : (
            <Trans
              i18nKey="library.tags.deleteQuestionWithRole"
              defaults="Delete <0>{{name}}</0>? It comes off {{use}}, and the role <1>{{role}}</1> loses access to them."
              values={{
                name: tag.name,
                use: describeTagLong(tag),
                role: listFormat({ type: 'conjunction' }).format(roles.map((role) => role.name)),
              }}
              components={[
                <b key="name" className="font-medium text-foreground" />,
                <b key="role" className="font-medium text-foreground" />,
              ]}
            />
          )
        }
        label={t('common.delete', 'Delete')}
        isBusy={view.isBusy}
        onCancel={() => {
          patch({ isConfirming: false });
        }}
        onConfirm={() => {
          void remove();
        }}
      />
    ) : (
      <ModalActions
        start={
          <Button
            variant="danger"
            disabled={view.isBusy}
            onClick={() => {
              patch({ isConfirming: true, problem: null });
            }}
          >
            <AppIcon id="trash-2" size={15} />
            {t('common.delete', 'Delete')}
          </Button>
        }
      >
        <Button variant="ghost" disabled={view.isBusy} onClick={context.cancel}>
          {t('common.cancel', 'Cancel')}
        </Button>
        <Button disabled={!canSave} isBusy={view.isBusy} onClick={submit}>
          {t('common.save', 'Save')}
        </Button>
      </ModalActions>
    );

  return {
    key: `form:${view.tagId ?? 'new'}`,
    title:
      tag === undefined
        ? t('library.tags.newTag', 'New tag')
        : t('library.tags.editTagTitle', 'Edit tag'),
    description:
      tag === undefined
        ? t(
            'library.tags.formIntro',
            'A name, an icon and a colour. Next you choose what it groups.',
          )
        : t('library.tags.onUse', 'On {{use}}.', { use: describeTagLong(tag) }),
    size: 'brief',
    body: <TagFormBody view={view} context={context} onSubmit={submit} />,
    footer,
  };
}
