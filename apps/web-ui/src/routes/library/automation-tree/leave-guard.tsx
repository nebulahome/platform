/**
 * Leaving with changes not saved (AT17, §E15.1): the editor's Back, and any link of the app pressed
 * outside the editor - the rail's included - are held while the automation has changes, and a
 * dialog asks: Keep editing, Discard changes, or Save and leave. Closing or reloading the tab gets
 * the browser's own question.
 *
 * The app runs on `<BrowserRouter>`, where React Router's blocker is not there: the browser's Back
 * and the command palette's moves are not held (owner, D15).
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, type To } from 'react-router';

import { AppIcon, Button, Modal, ModalActions } from '@nebulahome/ui';

import { isDirty, useEditorStore } from '@/routes/library/automation-tree/editor-store';

/** What the guard needs. */
export type LeaveGuardOptions = {
  /** Saves the automation; true once it is saved. */
  readonly onSave: () => Promise<boolean>;

  /** Leaves for a place: by default React Router's navigation there. */
  readonly onLeave?: (to: To, state?: unknown) => void;
};

/** What the guard gives the editor. */
export type LeaveGuard = {
  /** Leaves for a place, asking first while something is not saved. */
  readonly leave: (to: To, state?: unknown) => void;

  /** The dialog, to render. */
  readonly dialog: ReactNode;
};

/**
 * Whether a click on a link is one the app follows in this tab.
 *
 * @param event - The click.
 * @returns The link's place in the app, or null.
 */
function appLinkOf(event: MouseEvent): string | null {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  ) {
    return null;
  }

  const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null;

  if (
    !(anchor instanceof HTMLAnchorElement) ||
    (anchor.target !== '' && anchor.target !== '_self')
  ) {
    return null;
  }

  const url = new URL(anchor.href, window.location.href);

  return url.origin === window.location.origin ? `${url.pathname}${url.search}${url.hash}` : null;
}

/**
 * Holds leaving while the automation has changes not saved.
 *
 * @param options - See {@link LeaveGuardOptions}.
 * @returns The way to leave and the dialog.
 */
export function useLeaveGuard(options: LeaveGuardOptions): LeaveGuard {
  const { t } = useTranslation();
  const store = useEditorStore();
  const navigate = useNavigate();
  const [pending, setPending] = useState<{ readonly to: To; readonly state?: unknown } | null>(
    null,
  );
  const [isSaving, setSaving] = useState(false);
  const latest = useRef(options);

  useEffect(() => {
    latest.current = options;
  });

  /**
   * Leaves now.
   *
   * @param to - Where.
   * @param state - What the place is handed.
   */
  const go = (to: To, state?: unknown): void => {
    if (latest.current.onLeave === undefined) {
      void navigate(to, state === undefined ? {} : { state });
    } else {
      latest.current.onLeave(to, state);
    }
  };

  useEffect(() => {
    /**
     * Holds a link of the app pressed while something is not saved.
     *
     * @param event - The click.
     */
    const onClick = (event: MouseEvent): void => {
      const to = appLinkOf(event);

      if (to === null || !isDirty(store.getState())) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();
      setPending({ to });
    };

    /**
     * Has the browser ask before the tab closes or reloads with changes.
     *
     * @param event - The unload.
     */
    const onUnload = (event: BeforeUnloadEvent): void => {
      if (isDirty(store.getState())) {
        event.preventDefault();
      }
    };

    document.addEventListener('click', onClick, true);
    window.addEventListener('beforeunload', onUnload);

    return () => {
      document.removeEventListener('click', onClick, true);
      window.removeEventListener('beforeunload', onUnload);
    };
  }, [store]);

  const name = store.getState().draft.name;

  return {
    /**
     * Leaves for a place, asking first while something is not saved.
     *
     * @param to - Where.
     * @param state - What the place is handed.
     */
    leave: (to, state) => {
      if (isDirty(store.getState())) {
        setPending({ to, state });
      } else {
        go(to, state);
      }
    },
    dialog: (
      <Modal
        isOpen={pending !== null}
        size="brief"
        layout="card"
        title={t('automationTree.leave.title', 'Leave without saving?')}
        description={t('automationTree.leave.note', 'Your changes to {{name}} are not saved yet.', {
          name,
        })}
        onClose={() => {
          setPending(null);
        }}
        footer={
          <ModalActions>
            <Button
              variant="bare"
              onClick={() => {
                setPending(null);
              }}
            >
              {t('automationTree.leave.keep', 'Keep editing')}
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                const target = pending;

                setPending(null);

                if (target !== null) {
                  go(target.to, target.state);
                }
              }}
            >
              {t('automationTree.leave.discard', 'Discard changes')}
            </Button>
            <Button
              isBusy={isSaving}
              onClick={() => {
                const target = pending;

                setSaving(true);
                void latest.current.onSave().then((isSaved) => {
                  setSaving(false);

                  if (isSaved && target !== null) {
                    setPending(null);
                    go(target.to, target.state);
                  }
                });
              }}
            >
              {isSaving ? null : <AppIcon id="check" size={14} />}
              {t('automationTree.leave.save', 'Save and leave')}
            </Button>
          </ModalActions>
        }
      >
        {null}
      </Modal>
    ),
  };
}
