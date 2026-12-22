/**
 * What stands in place of the interface when it cannot be drawn: a plain page that says so, and a
 * way to try again. Without it a failure while drawing leaves an empty screen.
 */
import { Component, type ReactNode } from 'react';

import { AppIcon, Button, buttonFace, IconWell } from '@nebulahome/ui';

import { translate } from '@/i18n/messages';
import { reportCrash } from '@/lib/report-crash';

/** What the boundary holds. */
export type CrashBoundaryProps = { readonly children: ReactNode };

/** Draws what it holds, or the plain page once that failed. */
export class CrashBoundary extends Component<CrashBoundaryProps, { readonly hasCrashed: boolean }> {
  public override state = { hasCrashed: false };

  /**
   * Turns to the plain page.
   *
   * @returns The state from now on.
   */
  public static getDerivedStateFromError(): { readonly hasCrashed: boolean } {
    return { hasCrashed: true };
  }

  /**
   * Has it written down.
   *
   * @param error - What was thrown.
   */
  public override componentDidCatch(error: unknown): void {
    reportCrash(error);
  }

  /**
   * Draws what it holds, or the plain page.
   *
   * @returns Either.
   */
  public override render(): ReactNode {
    if (!this.state.hasCrashed) {
      return this.props.children;
    }

    return (
      <main
        role="alert"
        className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center"
      >
        <IconWell size={40} tone="danger">
          <AppIcon id="triangle-alert" size={20} />
        </IconWell>
        <div className="flex max-w-105 flex-col gap-1.5">
          <h1 className="text-headline-sm font-medium text-foreground">
            {translate('crash.title', 'This page could not be shown')}
          </h1>
          <p className="text-ui text-foreground-muted">
            {translate(
              'crash.text',
              'Something in the interface failed. Your house goes on working.',
            )}
          </p>
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          <Button
            onClick={() => {
              globalThis.location.reload();
            }}
          >
            {translate('crash.reload', 'Reload')}
          </Button>
          {/* Not the router's link: it is part of what could not be drawn. */}
          <a href="/" className={buttonFace({ variant: 'ghost' })}>
            {translate('crash.home', 'Go to the home page')}
          </a>
        </div>
      </main>
    );
  }
}
