/**
 * The page a package draws in, and what the package says about it (SDK 1.17, the page contract):
 * a package never reads or styles the interface's elements - it says what it wants, and the frame
 * of its page (`routes/packages/package-page-frame.tsx`) does it.
 *
 * The frame lends its places - behind the page for a backdrop, at its foot for a bar, the column
 * that scrolls - and keeps what the package declared: a backdrop, a bar, a layout, a scheme. Each
 * kind is a stack: the last one drawn wins, and when it goes the one before it is back, so a
 * screen of the package can say `fill` and the page is `flow` again when it is left.
 *
 * Off a page - a card, an entity view, a background, a floating window - there is no frame, and
 * every piece draws nothing and changes nothing.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';

import type {
  PageBackdropProps,
  PageBarProps,
  PageLayout,
  PageScheme,
  PageScroller,
  PageScrollProps,
  ThemeColors,
} from '@nebulahome/package-sdk/ui';
import { cn } from '@nebulahome/ui';
import { scopeOf } from '@nebulahome/ui-contract';

/** What can be declared, each kind a stack of its own. */
type Kind = 'backdrop' | 'bar' | 'layout' | 'scheme';

/** One declaration: who made it, of what, and what it says. */
type Declared = {
  readonly id: string;
  readonly kind: Kind;
  readonly value: string;
};

/** What a page frame lends the package drawn in it. */
export type PageFrame = {
  /** The page's column, the box that scrolls it. */
  readonly column: HTMLElement | null;

  /** Where a backdrop goes: scrolling with the page, or staying put. */
  readonly backdrop: { readonly scroll: HTMLElement | null; readonly fixed: HTMLElement | null };

  /** Where the bar goes. */
  readonly bar: HTMLElement | null;

  /** What has been declared, oldest first. */
  readonly declared: readonly Declared[];

  /** Declares something; the function it returns takes it back. */
  readonly declare: (entry: Declared) => () => void;
};

const PageFrameContext = createContext<PageFrame | null>(null);

/** The `PageScroll` around a caller, which scrolls before the page does. */
const PageScrollContext = createContext<HTMLElement | null>(null);

/**
 * Lends a package's page its frame.
 *
 * @param props - The frame, and the page.
 * @param props.value - The frame.
 * @param props.children - The page.
 * @returns The provider.
 */
export function PageFrameProvider(props: {
  readonly value: PageFrame;
  readonly children: ReactNode;
}) {
  return <PageFrameContext value={props.value}>{props.children}</PageFrameContext>;
}

/**
 * Keeps what a page's package declares, for the frame that draws it.
 *
 * @returns The declarations, and how one is made.
 */
export function usePageDeclarations(): Pick<PageFrame, 'declared' | 'declare'> {
  const [declared, setDeclared] = useState<readonly Declared[]>([]);

  const declare = useCallback((entry: Declared) => {
    // Said again with another value, it goes to the top: it is the newest word on the matter.
    setDeclared((list) => [...list.filter((each) => each.id !== entry.id), entry]);

    return (): void => {
      setDeclared((list) => list.filter((each) => each.id !== entry.id));
    };
  }, []);

  return { declared, declare };
}

/**
 * The declaration of a kind that holds: the newest.
 *
 * @param declared - What has been declared.
 * @param kind - Of what.
 * @returns It, or undefined when nothing of that kind is.
 */
function topOf(declared: readonly Declared[], kind: Kind): Declared | undefined {
  return declared.findLast((each) => each.kind === kind);
}

/**
 * How the page takes its room.
 *
 * @param declared - What has been declared.
 * @returns The newest layout, `flow` when none.
 */
export function layoutOf(declared: readonly Declared[]): PageLayout {
  return topOf(declared, 'layout')?.value === 'fill' ? 'fill' : 'flow';
}

/**
 * The theme the page is held in.
 *
 * @param declared - What has been declared.
 * @returns The newest scheme, `auto` when none.
 */
export function schemeOf(declared: readonly Declared[]): PageScheme {
  const value = topOf(declared, 'scheme')?.value;

  return value === 'dark' || value === 'light' ? value : 'auto';
}

/**
 * Declares something for as long as the caller is drawn.
 *
 * Before the paint, so a page that fills, or is dark, is never drawn once the other way first.
 *
 * @param kind - Of what.
 * @param value - What it says.
 * @returns Whether the caller's is the declaration that holds; false off a page.
 */
function useDeclared(kind: Kind, value: string): boolean {
  const frame = useContext(PageFrameContext);
  const id = useId();
  const declare = frame?.declare;

  useLayoutEffect(() => declare?.({ id, kind, value }), [declare, id, kind, value]);

  return frame !== null && topOf(frame.declared, kind)?.id === id;
}

/** How far the backdrop's foot fades into the page's ground. */
const FADE = '[mask-image:linear-gradient(to_bottom,#000_55%,transparent)]';

/**
 * A package's backdrop, behind its page: in the frame's place, inside the package's style scope.
 * Never taller than the page shows, so it never makes the page scroll: `100%` of the page's box
 * when it scrolls with it, the window's height (the page's) when it stays put.
 *
 * @param props - See `PageBackdropProps`.
 * @param props.packageId - Whose scope it is drawn in.
 * @returns The portal, or nothing when another backdrop holds or off a page.
 */
export function FramePageBackdrop(props: PageBackdropProps & { readonly packageId: string }) {
  const frame = useContext(PageFrameContext);
  const attach = props.attach ?? 'scroll';
  const isShown = useDeclared('backdrop', attach);
  const target = attach === 'fixed' ? frame?.backdrop.fixed : frame?.backdrop.scroll;
  const height = `${String(props.height ?? 640)}px`;

  if (!isShown || target == null) {
    return null;
  }

  return createPortal(
    <div
      data-nebula-extension={scopeOf({ kind: 'package', id: props.packageId })}
      className={cn(
        'absolute inset-x-0 top-0 overflow-hidden',
        props.fade === false ? undefined : FADE,
      )}
      /* eslint-disable-next-line react/forbid-dom-props -- the package's own height, held to the page's. */
      style={{ height: attach === 'fixed' ? `min(${height}, 100vh)` : `min(${height}, 100%)` }}
    >
      {props.children}
    </div>,
    target,
  );
}

/**
 * A package's bar at the foot of its page, in the interface's look for one: the same as the save
 * bars of the settings.
 *
 * @param props - See `PageBarProps`.
 * @param props.packageId - Whose scope it is drawn in.
 * @returns The portal, or nothing when another bar holds or off a page.
 */
export function FramePageBar(props: PageBarProps & { readonly packageId: string }) {
  const frame = useContext(PageFrameContext);
  const isShown = useDeclared('bar', 'bar');

  if (!isShown || frame?.bar == null) {
    return null;
  }

  return createPortal(
    <div
      data-nebula-extension={scopeOf({ kind: 'package', id: props.packageId })}
      className="flex animate-rise items-center justify-end gap-2.5 rounded-card border border-border-strong bg-surface-raised px-4 py-3 shadow-popover"
    >
      {props.children}
    </div>,
    frame.bar,
  );
}

/**
 * The part of a `fill` page that scrolls: the rest of its parent's height, its box reaching the
 * page's gutters - and its bottom padding, so what scrolls runs to the window's foot - with what
 * it holds where the page's content stands. In a `flow` page, or off a page, a plain box.
 *
 * @param props - See `PageScrollProps`.
 * @returns The box.
 */
export function FramePageScroll(props: PageScrollProps) {
  const frame = useContext(PageFrameContext);
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const isFilling = frame !== null && layoutOf(frame.declared) === 'fill';

  return (
    <div
      ref={setElement}
      className={cn(
        isFilling &&
          // The frame's column pads its foot by 1.75rem (`py-7`): the box takes it over.
          'page-scroll-part -mb-7 min-h-0 flex-1 pb-7',
        props.className,
      )}
    >
      <PageScrollContext value={element}>{props.children}</PageScrollContext>
    </div>
  );
}

/**
 * What scrolls the page where the caller is.
 *
 * @returns The `PageScroll` around it, else the page's column; nothing off a page.
 */
export function useFramePageScroller(): PageScroller {
  const inner = useContext(PageScrollContext);
  const frame = useContext(PageFrameContext);
  const element = inner ?? frame?.column ?? null;

  return useMemo(
    () => ({
      element,

      /**
       * Scrolls it.
       *
       * @param options - As `Element.scrollTo` takes them.
       */
      scrollTo: (options: ScrollToOptions): void => {
        element?.scrollTo(options);
      },
    }),
    [element],
  );
}

/**
 * Says how the page takes its room, while the caller is drawn.
 *
 * @param layout - `flow` or `fill`.
 */
export function useFramePageLayout(layout: PageLayout): void {
  useDeclared('layout', layout);
}

/**
 * Holds the page in one theme, while the caller is drawn.
 *
 * @param scheme - `auto`, `dark` or `light`.
 */
export function useFramePageScheme(scheme: PageScheme): void {
  useDeclared('scheme', scheme);
}

/**
 * The names of the interface's colour tokens: every `--color-*` its stylesheets set, inside
 * layers and media rules too. A computed style does not list custom properties in Chromium, so
 * they are read from the rules; a stylesheet of another origin cannot be read, and is skipped.
 *
 * @returns The names, once each.
 */
function colorTokenNames(): readonly string[] {
  const names = new Set<string>();

  /**
   * Collects the names a list of rules sets.
   *
   * @param rules - The rules.
   */
  const visit = (rules: CSSRuleList): void => {
    for (const rule of rules) {
      if (rule instanceof CSSStyleRule) {
        for (const property of rule.style) {
          if (property.startsWith('--color-')) {
            names.add(property);
          }
        }
      }

      if ('cssRules' in rule && rule.cssRules instanceof CSSRuleList) {
        visit(rule.cssRules);
      }
    }
  };

  for (const sheet of document.styleSheets) {
    try {
      visit(sheet.cssRules);
    } catch {
      // Another origin's stylesheet: it sets none of the interface's tokens.
    }
  }

  return [...names];
}

/**
 * The interface's colours as drawn at an element: every `--color-*` token, resolved through a
 * probe's `color` - a token written as `color-mix()` or another token comes back as a colour a
 * canvas takes, which reading the property itself would not give.
 *
 * @param host - Where they are read: inside the package's scope, so its page's scheme counts.
 * @param viewerScheme - The viewer's theme, read again when it changes.
 * @returns Token to colour; empty until read.
 */
export function useThemeColorsAt(host: HTMLElement | null, viewerScheme: string): ThemeColors {
  const frame = useContext(PageFrameContext);
  const pageScheme = frame === null ? 'auto' : schemeOf(frame.declared);
  const [colors, setColors] = useState<ThemeColors>({});

  useLayoutEffect(() => {
    const at = host ?? document.body;
    const probe = document.createElement('span');
    const next: Record<string, string> = {};

    probe.style.display = 'none';
    at.append(probe);

    for (const name of colorTokenNames()) {
      probe.style.color = `var(${name})`;
      next[name] = getComputedStyle(probe).color;
    }

    probe.remove();
    // Read after the commit, which set the page's scheme on the column: before it the values
    // would be the old theme's. Measuring the DOM is what a layout effect setting state is for.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- see above.
    setColors(next);
  }, [host, viewerScheme, pageScheme]);

  return colors;
}

/**
 * Asks before the tab is closed or reloaded while something is unsaved - what the interface's own
 * editors do; moving to another page keeps the draft, as theirs does.
 *
 * @param isDirty - Whether there is something unsaved.
 */
export function useFrameUnsavedGuard(isDirty: boolean): void {
  useEffect(() => {
    if (!isDirty) {
      return undefined;
    }

    /**
     * Makes the browser ask.
     *
     * @param event - The leaving.
     */
    const onLeave = (event: BeforeUnloadEvent): void => {
      event.preventDefault();
    };

    globalThis.addEventListener('beforeunload', onLeave);

    return (): void => {
      globalThis.removeEventListener('beforeunload', onLeave);
    };
  }, [isDirty]);
}
