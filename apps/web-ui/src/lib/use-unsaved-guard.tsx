/**
 * Leaving with changes not saved: a page's own moves, and any link of the app pressed elsewhere -
 * the rail's included - are held while the page has changes, and a dialog asks: Keep editing,
 * Discard changes, or (when the page can save from there) Save and leave. Closing or reloading the
 * tab gets the browser's own question. The editors of automations (AT17, §E15.1) and of scenes and
 * the settings pages with a save bar use it.
 *
 * The app runs on `<BrowserRouter>`, where React Router's blocker is not there: the browser's Back
 * and the command palette's moves are not held (owner, D15).
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, type To } from 'react-router';

import { AppIcon, Button, Modal, ModalActions } from '@nebulahome/ui';

import { holdPaths } from '@/lib/open-path';

/** What the guard needs. */
export type UnsavedGuardOptions = {
  /** Whether the page holds changes not saved, read when someone leaves. */
  readonly isDirty: () => boolean;

  /** The dialog's line: what would be lost. */
  readonly note: string;

  /** Saves; true once it is saved. Without it the dialog offers only Keep editing and Discard. */
  readonly onSave?: () => Promise<boolean>;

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
export function useUnsavedGuard(options: UnsavedGuardOptions): LeaveGuard {
  const { t } = useTranslation();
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

      if (to === null || !latest.current.isDirty()) {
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
      if (latest.current.isDirty()) {
        event.preventDefault();
      }
    };

    // A toast's action opens a page without a link to press.
    const release = holdPaths((to) => {
      const isDirty = latest.current.isDirty();

      if (isDirty) {
        setPending({ to });
      }

      return isDirty;
    });

    document.addEventListener('click', onClick, true);
    window.addEventListener('beforeunload', onUnload);

    return () => {
      release();
      document.removeEventListener('click', onClick, true);
      window.removeEventListener('beforeunload', onUnload);
    };
  }, []);

  return {
    /**
     * Leaves for a place, asking first while something is not saved.
     *
     * @param to - Where.
     * @param state - What the place is handed.
     */
    leave: (to, state) => {
      if (latest.current.isDirty()) {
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
        title={t('leaveGuard.title', 'Leave without saving?')}
        description={options.note}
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
              {t('leaveGuard.keep', 'Keep editing')}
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
              {t('leaveGuard.discard', 'Discard changes')}
            </Button>
            {options.onSave === undefined ? null : (
              <Button
                isBusy={isSaving}
                onClick={() => {
                  const target = pending;

                  setSaving(true);
                  void (latest.current.onSave?.() ?? Promise.resolve(false)).then((isSaved) => {
                    setSaving(false);
                    // Refused, it goes too: why is said on the page, which it would stand over.
                    setPending(null);

                    if (isSaved && target !== null) {
                      go(target.to, target.state);
                    }
                  });
                }}
              >
                {isSaving ? null : <AppIcon id="check" size={14} />}
                {t('leaveGuard.save', 'Save and leave')}
              </Button>
            )}
          </ModalActions>
        }
      >
        {null}
      </Modal>
    ),
  };
}

/** What {@link UnsavedGuard} needs. */
export type UnsavedGuardProps = {
  /** Whether the page holds changes not saved now. */
  readonly isDirty: boolean;

  /** The dialog's line: what would be lost. */
  readonly note: string;
};

/**
 * The guard as a part of the page, for a page that only needs links held: placed where its draft
 * is known, after any early return.
 *
 * @param props - See {@link UnsavedGuardProps}.
 * @returns The dialog.
 */
export function UnsavedGuard(props: UnsavedGuardProps) {
  const { isDirty, note } = props;

  return useUnsavedGuard({
    /**
     * Reads the page as it was last drawn.
     *
     * @returns Whether it has changes.
     */
    isDirty: () => isDirty,
    note,
  }).dialog;
}
