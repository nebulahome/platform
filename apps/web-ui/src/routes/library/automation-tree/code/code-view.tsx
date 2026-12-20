/**
 * The Code view (developer mode): the automation's definition as JSON, editable, in a card over
 * the canvas (Appendix C §13.3).
 *
 * A head names the file and says whether the text holds, with Format and Copy; the editor shows
 * the selected block as a band; a row says how the text stands against the tree, and a bar in
 * mono where the caret is and whether the automation is saved. The edited text is kept in the
 * store, applied when the person goes back to the tree (`useViewSwitch`).
 */
import { lazy, Suspense, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { AppIcon, Button, copyText, playMotion, toast } from '@nebulahome/ui';

import { toKey } from '@/library/automation-draft';
import { EditorFoot, EditorHead } from '@/routes/library/aliases/editor-frame';
import {
  changedLines,
  definitionToCode,
  formatCode,
  readCode,
} from '@/routes/library/automation-tree/code/code-json';
import { isDirty, useEditor } from '@/routes/library/automation-tree/editor-store';

const CodeEditor = lazy(async () => import('@/routes/library/automation-tree/code/code-editor'));

/** How long the card takes to leave, and how long it is given before it is let go anyway. */
const LEAVE_MS = 200;

/**
 * The Code view, while the editor shows the code, and while it leaves for the tree.
 *
 * @returns The view, or nothing while the tree is shown.
 */
export function CodeView() {
  const isCode = useEditor((state) => state.view === 'code');
  // Kept a moment after the tree is back, so the card can leave (adjusted in render, RULES.md 15.2).
  const [isShown, setShown] = useState(isCode);
  const onLeft = useCallback(() => {
    setShown(false);
  }, []);

  if (isCode && !isShown) {
    setShown(true);
  }

  return isShown ? <CodeCard isLeaving={!isCode} onLeft={onLeft} /> : null;
}

/**
 * The card: head, editor, result row and status bar.
 *
 * @param props - Whether it is leaving, and what to call once it has.
 * @param props.isLeaving - The tree is back: the card fades and drops away.
 * @param props.onLeft - Called once it is gone.
 * @returns The card.
 */
function CodeCard(props: { readonly isLeaving: boolean; readonly onLeft: () => void }) {
  const { isLeaving, onLeft } = props;
  const { t } = useTranslation();
  const draft = useEditor((state) => state.draft);
  const codeText = useEditor((state) => state.codeText);
  const selectedId = useEditor((state) => state.selectedId);
  const isPanelOpen = useEditor((state) => state.selectedId !== null || state.overlay !== null);
  const panelWidth = useEditor((state) => state.panelWidth);
  const isPanelResizing = useEditor((state) => state.isPanelResizing);
  const isSaved = useEditor((state) => !isDirty(state) && state.codeText === null);
  const setCodeText = useEditor((state) => state.setCodeText);
  const [cursor, setCursor] = useState({ line: 1, column: 1 });
  const card = useRef<HTMLElement>(null);

  const own = useMemo(() => definitionToCode(draft), [draft]);
  const text = codeText ?? own.text;
  const read = useMemo(() => readCode(text), [text]);
  const changed = codeText === null ? 0 : changedLines(codeText, own.text);
  // The band only while the text is the tree's own: its lines are known only then.
  const lines = codeText === null && selectedId !== null ? own.lines.get(selectedId) : undefined;
  const fileName = `${draft.key || toKey(draft.name) || 'automation'}.json`;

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
   * Keeps edited text, or lets it go when it is the tree's own again.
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
        title: t('automationTree.code.fixFirst', 'Fix the code first'),
        message: error instanceof Error ? error.message : String(error),
      });
    }
  };

  /** Puts the text on the clipboard. */
  const copy = (): void => {
    void copyText(text).then((isCopied) => {
      if (isCopied) {
        toast.success({
          title: t('automationTree.code.copied', 'Copied'),
          message: t('automationTree.code.copiedNote', 'JSON copied to clipboard.'),
        });
      } else {
        toast.warning({
          title: t('automationTree.code.copyRefused', 'Clipboard access blocked'),
          message: t('automationTree.code.copyRefusedNote', 'Select and copy the text manually.'),
        });
      }
    });
  };

  return (
    <section
      ref={card}
      inert={isLeaving}
      aria-label={t('automationTree.code.label', 'Code')}
      /* eslint-disable-next-line react/forbid-dom-props -- tracks the resizable panel width. */
      style={{ right: isPanelOpen ? panelWidth + 32 : 16 }}
      className={`absolute top-20 bottom-4 left-[calc(var(--rail-inset,0px)+16px)] z-6 flex motion-reduce:transition-none ${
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
            {read.ok
              ? t('automationTree.code.valid', 'Valid')
              : t('automationTree.code.problem', 'Problem')}
          </span>
          <Button variant="bare" size="compact" onClick={format}>
            <AppIcon id="wand-sparkles" size={14} />
            {t('automationTree.code.format', 'Format')}
          </Button>
          <Button variant="ghost" size="compact" onClick={copy}>
            <AppIcon id="copy" size={14} />
            {t('automationTree.code.copy', 'Copy')}
          </Button>
        </EditorHead>

        <Suspense fallback={<div className="min-h-0 grow" />}>
          <CodeEditor
            value={text}
            onChange={change}
            label={t('automationTree.code.editorLabel', 'Automation as JSON')}
            band={lines === undefined ? null : [lines[0] + 1, lines[1] + 1]}
            onCursor={(line, column) => {
              setCursor({ line, column });
            }}
          />
        </Suspense>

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
              {t('automationTree.code.changed', {
                count: changed,
                defaultValue_one: '{{count}} line changed · applied on return to Tree',
                defaultValue_other: '{{count}} lines changed · applied on return to Tree',
              })}
            </>
          ) : (
            <>
              <AppIcon id="check" size={14} className="shrink-0 text-success" />
              {t('automationTree.code.same', 'Matches tree')}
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
            {read.ok
              ? t('automationTree.code.valid', 'Valid')
              : t('automationTree.code.problem', 'Problem')}
          </span>
          <span className="uppercase">
            {t('automationTree.code.position', 'Ln {{line}}, Col {{column}}', cursor)}
          </span>
          <span className="uppercase">{t('automationTree.code.json', 'JSON')}</span>
          <span className="grow" />
          <span className={`uppercase ${isSaved ? '' : 'text-warning'}`}>
            {isSaved
              ? t('automationTree.code.saved', 'Saved')
              : t('automationTree.code.unsaved', 'Unsaved')}
          </span>
        </EditorFoot>
      </div>
    </section>
  );
}
