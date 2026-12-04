/**
 * A package's page frame and the page contract (SDK 1.17): what a package declares lands in the
 * frame's places, inside its style scope; the newest declaration of a kind holds and the one before
 * it is back when it goes; nothing happens off a page.
 */
import { act, render, screen } from '@testing-library/react';
import { useState, type ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';

import type { PageLayout, PageScheme } from '@nebulahome/package-sdk/ui';

import {
  FramePageBackdrop,
  FramePageBar,
  FramePageScroll,
  useFramePageLayout,
  useFramePageScheme,
  useFramePageScroller,
  useFrameUnsavedGuard,
} from '@/extensions/page-frame';
import { PackagePageFrame } from '@/routes/packages/package-page-frame';

/**
 * Draws a package's page in the frame.
 *
 * @param page - What the package draws.
 * @returns The rendered frame.
 */
function drawPage(page: ReactNode) {
  return render(
    <MemoryRouter>
      <PackagePageFrame
        title="Music"
        parent={{ to: '/packages', label: 'Packages' }}
        isPending={false}
      >
        {(bodyClassName) => (
          <div data-testid="body" className={bodyClassName}>
            {page}
          </div>
        )}
      </PackagePageFrame>
    </MemoryRouter>,
  );
}

/**
 * The frame's column.
 *
 * @returns The element that scrolls the page.
 * @throws {Error} When the frame drew none.
 */
function columnOf(): HTMLElement {
  const column = document.querySelector<HTMLElement>('[data-page-layout]');

  if (column === null) {
    throw new Error('No column');
  }

  return column;
}

/**
 * Declares a layout and a scheme.
 *
 * @param props - What to declare.
 * @param props.layout - The layout.
 * @param props.scheme - The scheme.
 * @returns Nothing drawn.
 */
function Declares(props: { readonly layout?: PageLayout; readonly scheme?: PageScheme }) {
  useFramePageLayout(props.layout ?? 'flow');
  useFramePageScheme(props.scheme ?? 'auto');

  return null;
}

/** What each `Scroller` was last told scrolls it, by name. */
const scrollers = new Map<string, HTMLElement | null>();

/**
 * Notes what scrolls the page where it is drawn.
 *
 * @param props - Its name.
 * @param props.name - Its name.
 * @returns Nothing drawn.
 */
function Scroller(props: { readonly name: string }) {
  const { element } = useFramePageScroller();

  scrollers.set(props.name, element);

  return null;
}

describe('PackagePageFrame', () => {
  it('draws a backdrop behind the page, in the package scope; the newest one holds', () => {
    /**
     * A page with one backdrop, and a second one that comes and goes.
     *
     * @returns The page.
     */
    function Page() {
      const [isSecond, setSecond] = useState(true);

      return (
        <>
          <FramePageBackdrop packageId="music" height={500}>
            <span>first</span>
          </FramePageBackdrop>
          {isSecond ? (
            <FramePageBackdrop packageId="music" attach="fixed" fade={false}>
              <span>second</span>
            </FramePageBackdrop>
          ) : null}
          <button
            type="button"
            onClick={() => {
              setSecond(false);
            }}
          >
            Drop
          </button>
        </>
      );
    }

    drawPage(<Page />);

    const second = screen.getByText('second').parentElement;

    expect(screen.queryByText('first')).toBeNull();
    expect(second?.dataset['nebulaExtension']).toBe('package:music');
    expect(second?.style.height).toBe('min(640px, 100vh)');
    expect(second?.className).not.toContain('mask-image');
    // Not under the header and the package: in a place of the column's own, behind them.
    expect(screen.getByTestId('body').contains(second ?? null)).toBe(false);
    expect(columnOf().contains(second ?? null)).toBe(true);

    act(() => {
      screen.getByRole('button', { name: 'Drop' }).click();
    });

    const first = screen.getByText('first').parentElement;

    expect(screen.queryByText('second')).toBeNull();
    expect(first?.style.height).toBe('min(500px, 100%)');
    expect(first?.className).toContain('mask-image');
  });

  it('fills the room and holds the theme while a screen says so, and lets go after', () => {
    /**
     * A page that declares, then stops.
     *
     * @returns The page.
     */
    function Page() {
      const [isDeclaring, setDeclaring] = useState(true);

      return (
        <>
          {isDeclaring ? <Declares layout="fill" scheme="dark" /> : null}
          <button
            type="button"
            onClick={() => {
              setDeclaring(false);
            }}
          >
            Leave
          </button>
        </>
      );
    }

    drawPage(<Page />);

    expect(columnOf().dataset['pageLayout']).toBe('fill');
    expect(columnOf().dataset['theme']).toBe('dark');
    expect(columnOf().className).toContain('bg-canvas');
    expect(screen.getByTestId('body').className).toContain('grid');

    act(() => {
      screen.getByRole('button', { name: 'Leave' }).click();
    });

    expect(columnOf().dataset['pageLayout']).toBe('flow');
    expect(columnOf().dataset['theme']).toBeUndefined();
    expect(screen.getByTestId('body').className).toBe('');
  });

  it('draws the bar at the foot of the page, in the package scope', () => {
    drawPage(
      <FramePageBar packageId="energy">
        <button type="button">Save</button>
      </FramePageBar>,
    );

    const bar = screen.getByRole('button', { name: 'Save' }).parentElement;

    expect(bar?.dataset['nebulaExtension']).toBe('package:energy');
    expect(screen.getByTestId('body').contains(bar ?? null)).toBe(false);
  });

  it('scrolls a fill page in its PageScroll, and a flow page in its column', () => {
    drawPage(
      <>
        <Declares layout="fill" />
        <Scroller name="outside" />
        <FramePageScroll className="mine">
          <Scroller name="inside" />
        </FramePageScroll>
      </>,
    );

    const part = document.querySelector('.mine');

    expect(scrollers.get('outside')).toBe(columnOf());
    expect(scrollers.get('inside')).toBe(part);
    expect(part?.className).toContain('page-scroll-part');
  });
});

describe('off a page', () => {
  it('draws nothing and changes nothing', () => {
    const { container } = render(
      <>
        <Declares layout="fill" scheme="dark" />
        <FramePageBackdrop packageId="music">
          <span>backdrop</span>
        </FramePageBackdrop>
        <FramePageBar packageId="music">
          <span>bar</span>
        </FramePageBar>
        <FramePageScroll className="off">
          <Scroller name="off" />
        </FramePageScroll>
      </>,
    );

    expect(screen.queryByText('backdrop')).toBeNull();
    expect(screen.queryByText('bar')).toBeNull();
    // A plain box; what a caller inside it scrolls is that box, never the interface's.
    expect(container.querySelector('.page-scroll-part')).toBeNull();
    expect(scrollers.get('off')).toBe(container.querySelector('.off'));
  });
});

describe('useFrameUnsavedGuard', () => {
  it('asks before the tab is left only while something is unsaved', () => {
    /**
     * Holds a draft.
     *
     * @param props - Whether it is unsaved.
     * @param props.isDirty - Whether it is unsaved.
     * @returns Nothing drawn.
     */
    function Draft(props: { readonly isDirty: boolean }) {
      useFrameUnsavedGuard(props.isDirty);

      return null;
    }

    const leave = (): boolean => {
      const event = new Event('beforeunload', { cancelable: true });

      globalThis.dispatchEvent(event);

      return event.defaultPrevented;
    };

    const { rerender, unmount } = render(<Draft isDirty />);

    expect(leave()).toBe(true);

    rerender(<Draft isDirty={false} />);

    expect(leave()).toBe(false);

    rerender(<Draft isDirty />);
    unmount();

    expect(leave()).toBe(false);
  });
});
