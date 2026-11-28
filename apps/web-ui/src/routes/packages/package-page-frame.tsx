/**
 * The frame of a package's own page: the library pages' header - `Packages / Music`, the page's
 * actions - over what the package draws, in a column laid out for the page contract (SDK 1.17,
 * `packages/page-frame.tsx`).
 *
 * The column is the one every page scrolls in (`page-scroll`), reaching back under the rail. It
 * holds, besides the header and the package:
 *
 * - a place for a backdrop that scrolls with the page, filling the column's box behind
 *   everything (`-z-1` in an isolated column): from its top, behind the header, and from the
 *   window's left edge, under the rail;
 * - a place for one that stays put: a sticky line at the column's top, pulled out over its padding
 *   to the same edges;
 * - a place for the bar, stuck to the foot of the page while it scrolls.
 *
 * A `fill` layout makes the column a flex column (`page-scroll`'s `fill` form) and the package's
 * place a one-row grid as tall as the room left: whatever the package draws at its root stretches
 * to that height without asking. The room is at least 320 px; on a shorter window the column
 * scrolls. A scheme sets `data-theme` on the column, with the page's ground and text, so the
 * header, the backdrop, the bar and the package's dialogs (its portal node is in the column) all
 * follow; the rail and the interface's own layers do not.
 */
import { useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { AppIcon, cn, PageHeader } from '@nebulahome/ui';

import { toMessage } from '@/lib/error-message';
import {
  layoutOf,
  PageFrameProvider,
  schemeOf,
  usePageDeclarations,
  type PageFrame,
} from '@/packages/page-frame';
import { DetailPlaceholder } from '@/routes/library/detail-page';
import { Refusal } from '@/routes/library/library-page';

/** What the frame needs. */
export type PackagePageFrameProps = {
  /** The page's title: the package's sidebar label or name. */
  readonly title: string;

  /** The page it is inside: the packages. */
  readonly parent: { readonly to: string; readonly label: string };

  /** Controls in the header. */
  readonly action?: ReactNode;

  /** Whether the packages are still being read. */
  readonly isPending: boolean;

  /** Why reading them failed, when it did. */
  readonly error?: unknown;

  /**
   * What is under the header; as a function, given the classes its place takes in the frame's
   * layout - the package's slot puts them on its own element.
   */
  readonly children: ReactNode | ((bodyClassName: string | undefined) => ReactNode);
};

/**
 * Renders a package's page frame.
 *
 * @param props - See {@link PackagePageFrameProps}.
 * @returns The frame.
 */
export function PackagePageFrame(props: PackagePageFrameProps) {
  const { t } = useTranslation();

  const { title, parent, action, isPending, error, children } = props;
  const { declared, declare } = usePageDeclarations();
  const [column, setColumn] = useState<HTMLDivElement | null>(null);
  const [scrollPlace, setScrollPlace] = useState<HTMLDivElement | null>(null);
  const [fixedPlace, setFixedPlace] = useState<HTMLDivElement | null>(null);
  const [barPlace, setBarPlace] = useState<HTMLDivElement | null>(null);
  const layout = layoutOf(declared);
  const scheme = schemeOf(declared);
  const isFilling = layout === 'fill';
  const hasError = error !== undefined && error !== null;

  const frame = useMemo(
    (): PageFrame => ({
      column,
      backdrop: { scroll: scrollPlace, fixed: fixedPlace },
      bar: barPlace,
      declared,
      declare,
    }),
    [column, scrollPlace, fixedPlace, barPlace, declared, declare],
  );

  let body: ReactNode;

  if (isPending) {
    body = <DetailPlaceholder>{t('library.library.reading', 'Reading…')}</DetailPlaceholder>;
  } else if (hasError) {
    body = <Refusal>{toMessage(error)}</Refusal>;
  } else {
    body =
      typeof children === 'function'
        ? children(isFilling ? 'grid min-h-80 flex-1 grid-rows-[minmax(0,1fr)_auto]' : undefined)
        : children;
  }

  return (
    <PageFrameProvider value={frame}>
      <div
        ref={setColumn}
        data-page-layout={layout}
        data-theme={scheme === 'auto' ? undefined : scheme}
        className={cn(
          'relative isolate page-scroll min-h-0 min-w-0 grow py-7',
          scheme === 'auto' ? undefined : 'bg-canvas text-foreground',
        )}
      >
        <div
          ref={setScrollPlace}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-1"
        />
        {/* At the column's top edge whatever it is scrolled to - a sticky box keeps clear of its
            scroller's padding, hence `-top-7` - and out over that padding to the window's left edge
            and the scrollbar's, then back, so it takes no room. */}
        <div
          aria-hidden="true"
          className="pointer-events-none sticky -top-7 -z-1 -mt-7 mr-[calc(var(--scrollbar-size)-var(--page-gutter))] mb-7 ml-[calc(-1*(var(--rail-inset,0px)+var(--page-gutter)))] h-0"
        >
          <div ref={setFixedPlace} className="absolute inset-x-0 top-0" />
        </div>

        <div className={cn('flex flex-col gap-5', isFilling ? 'min-h-0 flex-1' : undefined)}>
          <PageHeader
            title={title}
            crumb={
              <Link
                to={parent.to}
                className="flex items-center gap-1 rounded-chip normal-case transition-colors hover:text-foreground"
              >
                <AppIcon id="chevron-left" size={14} />
                <span className="font-sans text-ui-sm tracking-normal">{parent.label}</span>
              </Link>
            }
            actions={action}
          />
          {body}
        </div>

        <div ref={setBarPlace} className="sticky bottom-4 z-10 mt-5 empty:hidden" />
      </div>
    </PageFrameProvider>
  );
}
