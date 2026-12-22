/**
 * The Code view (developer mode): an editor's document as JSON, editable, in a card over the
 * canvas (Appendix C §13.3).
 *
 * A head names the file and says whether the text holds, with Format and Copy; the editor shows
 * the selected block as a band; a row says how the text stands against the document, and a bar in
 * mono where the caret is and whether it is saved. The edited text is kept in the store, applied
 * when the person goes back to the drawn view or saves (`useCodeSwitch`).
 */
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { AppIcon, Button, copyText, Loading, playMotion, toast, useIsPhone } from '@nebulahome/ui';

import { loadable } from '@/lib/loadable';
import {
  changedLines,
  formatCode,
  notJson,
  type CodeText,
} from '@/routes/library/editor/code/code-text';
import { EditorFoot, EditorHead } from '@/routes/library/editor/code/editor-frame';
import { isDirty, useEditorShell } from '@/routes/library/editor/document-store';

/** The editor, read when the code is first shown. */
const CodeEditor = loadable(
  async () => (await import('@/routes/library/editor/code/code-editor')).default,
  () => <Loading className="min-h-0 grow" />,
);

/** How long the card takes to leave, and how long it is given before it is let go anyway. */
const LEAVE_MS = 200;

/** What the view needs. */
export type CodeViewProps = {
  /** Writes the document as it now is: a new function for each version of it. */
  readonly toCode: () => CodeText;

  /** Whether edited text holds, and what is wrong with it. */
  readonly check: (
    text: string,
  ) => { readonly ok: true } | { readonly ok: false; readonly message: string };

  /** The file's name: `evening.json`. */
  readonly fileName: string;

  /** What the text is, to a screen reader: "Automation as JSON". */
  readonly label: string;

  /** "3 lines changed · applied on return to Tree", for a number of lines. */
  readonly changedWords: (count: number) => string;

  /** "Matches tree". */
  readonly sameWords: string;

  /** Whether it is only to be read: the document is not this person's to change. */
  readonly isReadOnly?: boolean;
};

/**
 * The Code view, while the editor shows the code, and while it leaves for the canvas.
 *
 * @param props - See {@link CodeViewProps}.
 * @returns The view, or nothing while the canvas is shown.
 */
export function CodeView(props: CodeViewProps) {
  const isCode = useEditorShell((state) => state.view === 'code');
  // Kept a moment after the canvas is back, so the card can leave (adjusted in render, RULES.md 15.2).
  const [isShown, setShown] = useState(isCode);
  const onLeft = useCallback(() => {
    setShown(false);
  }, []);

  if (isCode && !isShown) {
    setShown(true);
  }

  return isShown ? <CodeCard {...props} isLeaving={!isCode} onLeft={onLeft} /> : null;
}

/**
 * The card: head, editor, result row and status bar.
 *
 * @param props - What the view needs, whether it is leaving, and what to call once it has.
 * @returns The card.
 */
function CodeCard(
  props: CodeViewProps & {
    /** The canvas is back: the card fades and drops away. */
    readonly isLeaving: boolean;

    /** Called once it is gone. */
    readonly onLeft: () => void;
  },
) {
  const {
    toCode,
    check,
    fileName,
    label,
    changedWords,
    sameWords,
    isReadOnly = false,
    isLeaving,
    onLeft,
  } = props;
  const { t } = useTranslation();
  const codeText = useEditorShell((state) => state.codeText);
  const selectedId = useEditorShell((state) => state.selectedId);
  const isPanelOpen = useEditorShell(
    (state) => state.selectedId !== null || state.overlay !== null,
  );
  const panelWidth = useEditorShell((state) => state.panelWidth);
  const isPhone = useIsPhone();
  const isPanelResizing = useEditorShell((state) => state.isPanelResizing);
  const isSaved = useEditorShell((state) => !isDirty(state));
  const setCodeText = useEditorShell((state) => state.setCodeText);
  const [cursor, setCursor] = useState({ line: 1, column: 1 });
  const card = useRef<HTMLElement>(null);

  const own = useMemo(() => toCode(), [toCode]);
  const text = codeText ?? own.text;
  const read = useMemo(() => check(text), [check, text]);
  const changed = codeText === null ? 0 : changedLines(codeText, own.text);
  // The band only while the text is the document's own: its lines are known only then.
  const lines = codeText === null && selectedId !== null ? own.lines.get(selectedId) : undefined;

  useLayoutEffect(() => {
    if (card.current !== null) {
      playMotion(
        card.current,
        [
          { opacity: 0, transform: 'translateY(20px) scale(.985)' },
          { opacity: 1, transform: 'none' },
        ],
        { duration: 420, delay: 90, easing: 'cubic-bezier(.16,1,.3,1)', fill: 'backwards' },
      );
    }
  }, []);

  // Leaving: 200 ms down and out (Appendix C §13.3), then let go; at once with reduced motion.
  useLayoutEffect(() => {
    if (!isLeaving || card.current === null) {
      return;
    }

    const motion = playMotion(
      card.current,
      [
        { opacity: 1, transform: 'none' },
        { opacity: 0, transform: 'translateY(12px) scale(.99)' },
      ],
      { duration: LEAVE_MS, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' },
    );

    if (motion === null) {
      onLeft();

      return;
    }

    // A hidden page never finishes its animations: the timer lets the card go anyway.
    const timer = setTimeout(onLeft, LEAVE_MS + 60);

    /** Lets the card go once it has left. */
    motion.onfinish = () => {
      clearTimeout(timer);
      onLeft();
    };

    return () => {
      clearTimeout(timer);
    };
  }, [isLeaving, onLeft]);

  /**
   * Keeps edited text, or lets it go when it is the document's own again.
   *
   * @param next - The text.
   */
  const change = (next: string): void => {
    setCodeText(next === own.text ? null : next);
  };

  /** Writes the text out again, two-space; text that is not JSON is said instead. */
  const format = (): void => {
    try {
      change(formatCode(text));
    } catch (error) {
      toast.error({
        title: t('editor.code.fixFirst', 'Fix the code first'),
        message: notJson(text, error),
      });
    }
  };

  /** Puts the text on the clipboard. */
  const copy = (): void => {
    void copyText(text).then((isCopied) => {
      if (isCopied) {
        toast.success({
          title: t('editor.code.copied', 'Copied'),
          message: t('editor.code.copiedNote', 'JSON copied to clipboard.'),
        });
      } else {
        toast.warning({
          title: t('editor.code.copyRefused', 'Clipboard access blocked'),
          message: t('editor.code.copyRefusedNote', 'Select and copy the text manually.'),
        });
      }
    });
  };

  return (
    <section
      ref={card}
      inert={isLeaving}
      aria-label={t('editor.code.label', 'Code')}
      /* eslint-disable-next-line react/forbid-dom-props -- tracks the resizable panel width. */
      style={{ right: isPanelOpen && !isPhone ? panelWidth + 32 : isPhone ? 10 : 16 }}
      className={`absolute top-20 bottom-4 left-[calc(var(--rail-inset,0px)+16px)] z-6 flex motion-reduce:transition-none max-sm:bottom-22 max-sm:left-[calc(var(--rail-inset,0px)+10px)] ${
        isPanelResizing
          ? ''
          : 'transition-[right] duration-[420ms] ease-[cubic-bezier(0.16,1,0.3,1)]'
      }`}
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-panel border border-border-strong bg-well shadow-float">
        <EditorHead>
          <AppIcon id="braces" size={14} className="text-foreground-subtle" />
          <span className="min-w-0 truncate font-mono text-[12.5px] text-foreground">
            {fileName}
          </span>
          <span className="grow" />
          <span
            className={`mr-1 flex items-center gap-1.5 text-caption ${
              read.ok ? 'text-success' : 'text-danger'
            }`}
          >
            <AppIcon id={read.ok ? 'check' : 'circle-x'} size={14} />
            {read.ok ? t('editor.code.valid', 'Valid') : t('editor.code.problem', 'Problem')}
          </span>
          {isReadOnly ? null : (
            <Button variant="bare" size="compact" onClick={format}>
              <AppIcon id="wand-sparkles" size={14} />
              {t('editor.code.format', 'Format')}
            </Button>
          )}
          <Button variant="ghost" size="compact" onClick={copy}>
            <AppIcon id="copy" size={14} />
            {t('editor.code.copy', 'Copy')}
          </Button>
        </EditorHead>
        <CodeEditor
          value={text}
          onChange={change}
          label={label}
          isReadOnly={isReadOnly}
          band={lines === undefined ? null : [lines[0] + 1, lines[1] + 1]}
          onCursor={(line, column) => {
            setCursor({ line, column });
          }}
        />

        <div
          className={`flex shrink-0 items-center gap-2 border-t border-border bg-canvas px-4 py-2.5 text-ui-sm ${
            read.ok ? 'text-foreground-muted' : 'text-tag-red'
          }`}
        >
          {!read.ok ? (
            <>
              <AppIcon id="circle-x" size={14} className="shrink-0 text-danger" />
              <span className="min-w-0 truncate">{read.message}</span>
            </>
          ) : changed > 0 ? (
            <>
              <AppIcon id="pencil" size={14} className="shrink-0 text-warning" />
              {changedWords(changed)}
            </>
          ) : (
            <>
              <AppIcon id="check" size={14} className="shrink-0 text-success" />
              {sameWords}
            </>
          )}
        </div>

        <EditorFoot>
          <span
            className={`flex items-center gap-1.5 uppercase ${
              read.ok ? 'text-success' : 'text-danger'
            }`}
          >
            <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
            {read.ok ? t('editor.code.valid', 'Valid') : t('editor.code.problem', 'Problem')}
          </span>
          <span className="uppercase">
            {t('editor.code.position', 'Ln {{line}}, Col {{column}}', cursor)}
          </span>
          <span className="uppercase">{t('editor.code.json', 'JSON')}</span>
          <span className="grow" />
          <span className={`uppercase ${isSaved ? '' : 'text-warning'}`}>
            {isSaved ? t('editor.code.saved', 'Saved') : t('editor.code.unsaved', 'Unsaved')}
          </span>
        </EditorFoot>
      </div>
    </section>
  );
}
