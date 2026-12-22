/**
 * The signed-in frame: the rail, and whatever page is open beside it - or, at an address no page
 * answers, a plain word that there is nothing there.
 */
import { Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { Outlet } from 'react-router';

import { PageHeader } from '@nebulahome/ui';

import { AppWindowsLayer } from '@/app-windows/app-windows-layer';
import { useSession } from '@/auth/session-store';
import { Sidebar } from '@/components/sidebar';
import { FloatingLayer } from '@/extensions/floating/floating-layer';
import { PackageBackgrounds } from '@/extensions/package-backgrounds';
import { useBackTrail } from '@/lib/back-trail';
import { useRevealHighlight } from '@/lib/use-reveal-highlight';
import { useLiveChannel } from '@/live/use-live-channel';
import { CommandPalette } from '@/palette/command-palette';
import { usePaletteShortcut } from '@/palette/use-palette-shortcut';
import { FirewallToasts } from '@/routes/firewall/firewall-toasts';
import { EntityDialogHost } from '@/routes/library/entity/entity-dialog-host';

/**
 * Renders the page for an address no page answers.
 *
 * @returns The page.
 */
export function PagePlaceholder() {
  const { t } = useTranslation();

  return (
    <div className="flex grow flex-col">
      <PageHeader
        className="shrink-0 px-8 pt-7"
        title={t('shell.notFound.title', 'Nothing here')}
      />

      <div className="flex grow items-center justify-center p-6">
        <div className="flex max-w-md flex-col gap-3 rounded-panel border border-dashed border-border-strong p-8 text-center">
          <p className="text-title text-foreground-muted">
            {t('shell.notFound.summary', 'No page is registered for this address.')}
          </p>
          <p className="text-caption text-foreground-subtle">
            {t('shell.notFound.hint', 'Pick a page from the rail on the left.')}
          </p>
        </div>
      </div>
    </div>
  );
}

/**
 * Renders the signed-in frame.
 *
 * `relative overflow-hidden` is the general form of a bug the settings section found: an
 * absolutely positioned descendant with no positioned ancestor is laid out against the document
 * and clipped by nothing, so one stray hidden label anywhere inside can give the window a
 * scrollbar the page does not want. The frame is exactly one viewport tall by design, and this
 * says so in a way that holds for whatever gets built inside it.
 *
 * The live channel is opened here, once, for every page inside: it is one socket per tab by
 * design, and the shell is the one component that is mounted for exactly as long as somebody is
 * signed in.
 *
 * The page sits in a box of its own beside the rail, and the packages' floating windows in a layer
 * over that box: a window is held to the page and never covers the rail, however wide the rail is
 * or is becoming. The integrations' app windows - a container's own page - are in a layer of their
 * own between the two. The page's scrolling column reaches back under the rail all the same
 * (`page-scroll`, by the `--rail-inset` the sidebar sets here), so what a page paints behind itself
 * runs on behind the card instead of stopping at its edge.
 *
 * An entity opens in a dialog over any page, named in the address (`?entity=`): its host is here,
 * so every page, card and package opens it the same way. So is the command palette's, which Ctrl+K
 * opens from anywhere inside.
 *
 * Every move between pages is recorded here too, so a page's way back can go where it was opened
 * from (`lib/back-trail.ts`).
 *
 * @returns The shell.
 */
export function Shell() {
  useLiveChannel();
  useRevealHighlight();
  usePaletteShortcut();
  useBackTrail();

  // Readings are written by plain functions, which nothing tells of a change: when the house
  // changes its units, the page and an open entity are drawn afresh.
  const temperature = useSession((state) => state.user?.houseUnits?.temperature);
  const system = useSession((state) => state.user?.houseUnits?.system);
  const units = `${String(temperature)} ${String(system)}`;

  return (
    <div className="relative flex h-screen overflow-hidden bg-canvas text-foreground">
      <Sidebar />
      <div className="relative flex min-w-0 grow">
        <FloatingLayer>
          {/* A page is read when first opened; until then its place stays empty, the rail on. */}
          <Suspense fallback={null}>
            <Outlet key={units} />
          </Suspense>
          <AppWindowsLayer />
          <PackageBackgrounds />
        </FloatingLayer>
      </div>
      <EntityDialogHost key={units} />
      <CommandPalette />
      <FirewallToasts />
    </div>
  );
}
