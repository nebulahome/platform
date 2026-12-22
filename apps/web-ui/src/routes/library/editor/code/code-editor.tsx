/**
 * The Code view's editor: CodeMirror with JSON, two-space indents and bracket matching, in the
 * design system's colours (Appendix C §13.3: keys blue, strings green, numbers amber, true, false
 * and null pink). The selected block is a band over its lines, scrolled to about 80 px from the
 * top; typing takes the band away.
 *
 * Set up as the alias page's editor is. Loaded only when the Code view opens; the default export
 * is what `React.lazy` loads.
 */
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { json } from '@codemirror/lang-json';
import {
  bracketMatching,
  HighlightStyle,
  indentOnInput,
  indentUnit,
  syntaxHighlighting,
} from '@codemirror/language';
import { EditorState, StateEffect, StateField, type Range } from '@codemirror/state';
import {
  Decoration,
  drawSelection,
  EditorView,
  keymap,
  lineNumbers,
  type DecorationSet,
} from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { useEffect, useLayoutEffect, useRef } from 'react';

/** What the editor needs. */
export type CodeEditorProps = {
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly label: string;

  /** Whether it is only to be read; it does not change while the editor is open. */
  readonly isReadOnly?: boolean;

  /** The selected block's first and last line, 1-based, or null for no band. */
  readonly band: readonly [first: number, last: number] | null;

  /** Where the caret is, 1-based. */
  readonly onCursor: (line: number, column: number) => void;
};

/** The colours of the syntax: the design system's. */
const HIGHLIGHT = HighlightStyle.define([
  { tag: tags.propertyName, color: 'var(--color-tag-blue)' },
  { tag: tags.string, color: 'var(--color-success)' },
  { tag: tags.number, color: 'var(--color-warning)' },
  { tag: [tags.bool, tags.null], color: 'var(--color-tag-pink)' },
]);

/** The frame: the code card's dark ground, mono type, the gutter, the band. */
const THEME = EditorView.theme({
  '&': {
    height: '100%',
    backgroundColor: 'transparent',
    color: 'var(--color-foreground-subtle)',
    fontSize: '12.5px',
  },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--font-mono)', lineHeight: '20px' },
  '.cm-content': { caretColor: 'var(--color-foreground)', padding: '8px 0 40px' },
  '.cm-line': { padding: '0 24px 0 4px' },
  // drawSelection hides the native caret and draws its own, black unless told otherwise.
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--color-foreground)' },
  '.cm-gutters': {
    backgroundColor: 'var(--color-well)',
    color: 'color-mix(in srgb, var(--color-foreground-subtle) 80%, transparent)',
    border: 'none',
  },
  '.cm-lineNumbers .cm-gutterElement': {
    boxSizing: 'border-box',
    minWidth: '56px',
    padding: '0 24px 0 0',
  },
  '.cm-selectionBackground, &.cm-focused .cm-selectionBackground, ::selection': {
    backgroundColor: 'color-mix(in srgb, var(--color-primary) 30%, transparent) !important',
  },
  '.cm-band': {
    backgroundColor: 'color-mix(in srgb, var(--color-primary) 8%, transparent)',
    boxShadow: 'inset 2px 0 0 var(--color-primary)',
  },
});

/** Sets the band: the first and last line, or null. */
const setBand = StateEffect.define<readonly [number, number] | null>();

/** The band, as a field: replaced by `setBand`, dropped when the text is typed in. */
const bandField = StateField.define<DecorationSet>({
  /**
   * Starts with no band.
   *
   * @returns No decorations.
   */
  create: () => Decoration.none,

  /**
   * Follows the effects and the edits.
   *
   * @param value - The band as it was.
   * @param transaction - What happened.
   * @returns The band as it is.
   */
  update: (value, transaction) => {
    for (const effect of transaction.effects) {
      if (effect.is(setBand)) {
        if (effect.value === null) {
          return Decoration.none;
        }

        const { doc } = transaction.state;
        const last = Math.min(effect.value[1], doc.lines);
        const ranges: Range<Decoration>[] = [];

        for (let number = effect.value[0]; number <= last; number += 1) {
          ranges.push(Decoration.line({ class: 'cm-band' }).range(doc.line(number).from));
        }

        return Decoration.set(ranges);
      }
    }

    return transaction.docChanged ? Decoration.none : value;
  },

  /**
   * Gives the decorations to the view.
   *
   * @param field - The field.
   * @returns The decorations provider.
   */
  provide: (field) => EditorView.decorations.from(field),
});

/**
 * The editor.
 *
 * @param props - See {@link CodeEditorProps}.
 * @returns The editor.
 */
export default function CodeEditor(props: CodeEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  // The latest props, for the extensions made once.
  const latest = useRef(props);

  useLayoutEffect(() => {
    latest.current = props;
  });

  useEffect(() => {
    if (host.current === null) {
      return undefined;
    }

    const editor = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: props.value,
        extensions: [
          lineNumbers(),
          history(),
          drawSelection(),
          indentOnInput(),
          indentUnit.of('  '),
          EditorState.tabSize.of(2),
          bracketMatching(),
          json(),
          syntaxHighlighting(HIGHLIGHT),
          bandField,
          keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
          EditorState.readOnly.of(props.isReadOnly ?? false),
          EditorView.contentAttributes.of({ 'aria-label': props.label }),
          THEME,
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              latest.current.onChange(update.state.doc.toString());
            }

            if (update.selectionSet || update.docChanged) {
              const head = update.state.selection.main.head;
              const line = update.state.doc.lineAt(head);
              latest.current.onCursor(line.number, head - line.from + 1);
            }
          }),
        ],
      }),
    });

    view.current = editor;

    return () => {
      editor.destroy();
      view.current = null;
    };
    // Made once: the props are read through `latest`, the value and the band below.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- see above
  }, []);

  // The value from outside (Format, the tree changed by Undo) replaces what is shown.
  useEffect(() => {
    const editor = view.current;

    if (editor !== null && editor.state.doc.toString() !== props.value) {
      editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: props.value } });
    }
  }, [props.value]);

  const [first, last] = props.band ?? [0, 0];

  useEffect(() => {
    const editor = view.current;

    if (editor === null) {
      return;
    }

    if (first === 0 || first > editor.state.doc.lines) {
      editor.dispatch({ effects: setBand.of(null) });
      return;
    }

    editor.dispatch({
      effects: [
        setBand.of([first, last]),
        EditorView.scrollIntoView(editor.state.doc.line(first).from, { y: 'start', yMargin: 80 }),
      ],
    });
  }, [first, last]);

  return <div ref={host} className="min-h-0 grow" />;
}
