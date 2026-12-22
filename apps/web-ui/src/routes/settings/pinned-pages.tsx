/**
 * The pages pinned on the sidebar, on the Interface page: which they are, and their order.
 *
 * Every change is on the sidebar beside it as it is made, so there is nothing to save. The row that
 * adds pages stands over the list, where it stays still as the list grows, and its menu goes up from
 * it and stays open, so several are added in one go with the list in sight.
 *
 * A pin that leads nowhere now - to a package that is stopped, a page the role may not see - is not
 * listed, and is not lost either: moving the others and clearing them leave it where it was.
 */
import { useId, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import {
  AddTile,
  AppIcon,
  BlockGrip,
  cn,
  IconButton,
  IconWell,
  PickerFooterClear,
  PickerPanel,
} from '@nebulahome/ui';

import { PackageMark, useNavGroups, usePackagePages } from '@/components/sidebar';
import { packageAppPath } from '@/extensions/package-paths';
import { text } from '@/i18n/messages';
import { useGlide } from '@/lib/use-glide';
import { useCatalogueIcons } from '@/routes/library/device-icon';
import { SettingsRow } from '@/routes/settings/settings-ui';
import { usePinDrag } from '@/routes/settings/use-pin-drag';
import { usePreferences } from '@/settings/preferences';

/** A page that can be pinned. */
type PinPage = {
  /** Its address, which is what is kept. */
  readonly to: string;
  readonly label: string;

  /** Where it lives when it is not pinned: its section, or that it is a package's. */
  readonly where: string;

  /**
   * Draws its mark.
   *
   * @param size - The side, in pixels.
   * @returns The page's glyph, or the package's icon or logo.
   */
  readonly mark: (size: number) => ReactNode;
};

/** A section of the menu. */
type PinSection = {
  readonly id: string;
  readonly heading: string;
  readonly pages: readonly PinPage[];
};

/** How wide the menu is, in pixels. */
const MENU_WIDTH = 300;

/**
 * Every page that can be pinned: the sidebar's sections, as far as the role may see them, then the
 * packages' own pages.
 *
 * @returns The sections, those with no page left out.
 */
function usePinnablePages(): readonly PinSection[] {
  const { t } = useTranslation();
  const groups = useNavGroups();
  const packages = usePackagePages();
  const icons = useCatalogueIcons(packages.map((found) => found.ui.sidebar?.icon ?? null));

  return [
    ...groups.map((group) => ({
      id: group.id,
      heading: text(group.label),
      pages: group.entries.map((entry) => ({
        to: entry.to,
        label: text(entry.label),
        where: text(group.label),

        /**
         * Draws the page's glyph.
         *
         * @param size - The side, in pixels.
         * @returns The glyph.
         */
        mark: (size: number) => <AppIcon id={entry.icon} size={size} />,
      })),
    })),
    {
      id: 'packages',
      heading: t('nav.packages', 'Packages'),
      pages: packages.map((found) => ({
        to: packageAppPath(found.id),
        label: found.ui.sidebar?.label ?? found.name,
        where: t('settings.interface.pins.package', 'Package'),

        /**
         * Draws the package's icon or logo.
         *
         * @param size - The side, in pixels.
         * @returns The mark.
         */
        mark: (size: number) => <PackageMark found={found} icons={icons} size={size} />,
      })),
    },
  ].filter((section) => section.pages.length > 0);
}

/** What the row that adds pages needs. */
type AddPagesProps = {
  /** Every page there is to pin. */
  readonly sections: readonly PinSection[];

  /** The pages pinned, of those. */
  readonly shown: readonly string[];
};

/**
 * The row that adds pages, and its menu: every page, ticked when it is pinned.
 *
 * @param props - See {@link AddPagesProps}.
 * @returns The row.
 */
function AddPages(props: AddPagesProps) {
  const { t } = useTranslation();
  const { sections, shown } = props;
  const pinned = usePreferences((state) => state.pinnedPages);
  const change = usePreferences((state) => state.set);
  const [isOpen, setOpen] = useState(false);
  const row = useRef<HTMLButtonElement>(null);
  const listId = useId();

  return (
    <>
      <AddTile
        ref={row}
        look="row"
        label={t('settings.interface.pins.add', 'Add a page')}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={listId}
        onPress={() => {
          setOpen(!isOpen);
        }}
      />
      <PickerPanel
        anchor={row}
        side="above"
        width={MENU_WIDTH}
        isOpen={isOpen}
        onClose={() => {
          setOpen(false);
        }}
        listId={listId}
        label={t('settings.interface.pins.title', 'Pinned pages')}
        hasSearch={false}
        sections={sections.map(({ id, heading, pages }) => ({
          id,
          heading,
          options: pages.map((page) => ({
            value: page.to,
            label: page.label,
            lead: <IconWell size={28}>{page.mark(16)}</IconWell>,
          })),
        }))}
        selection={{ mode: 'multiple', values: new Set(shown) }}
        onActivate={({ value }) => {
          change({
            pinnedPages: pinned.includes(value)
              ? pinned.filter((to) => to !== value)
              : [...pinned, value],
          });
        }}
        footer={
          <PickerFooterClear
            count={shown.length}
            onClear={() => {
              change({ pinnedPages: pinned.filter((to) => !shown.includes(to)) });
            }}
          />
        }
      />
    </>
  );
}

/**
 * Renders the setting: the row that adds pages, then those pinned, each with its grip and the button
 * that takes it off.
 *
 * @returns The settings row.
 */
export function PinnedPages() {
  const { t } = useTranslation();
  const pinned = usePreferences((state) => state.pinnedPages);
  const change = usePreferences((state) => state.set);
  const sections = usePinnablePages();
  const pages = sections.flatMap((section) => section.pages);
  const shown = pinned.flatMap((to) => pages.find((page) => page.to === to) ?? []);
  const shownPaths = shown.map((page) => page.to);
  const [said, setSaid] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);

  const { held, onGripDown, onGripKey } = usePinDrag(list, shownPaths, (to, at) => {
    setSaid(
      t('settings.interface.pins.moved', '{{name}}: place {{place}} of {{total}}', {
        name: shown.find((page) => page.to === to)?.label ?? '',
        place: at + 1,
        total: shown.length,
      }),
    );
  });

  useGlide(box, pinned, held?.to);

  return (
    <SettingsRow
      searchId="pinned-pages"
      title={t('settings.interface.pins.title', 'Pinned pages')}
      note={t(
        'settings.interface.pins.note',
        'Always at the top, under Dashboards, in the order you choose. Only in this browser.',
      )}
    >
      <div ref={box} className="relative mt-3.5 mb-1 flex flex-col gap-1.5">
        <AddPages sections={sections} shown={shownPaths} />

        {shown.length === 0 ? null : (
          <ul
            ref={list}
            aria-label={t('settings.interface.pins.title', 'Pinned pages')}
            className="flex flex-col gap-1.5"
          >
            {shown.map((page) => {
              const isHeld = held?.to === page.to;

              return (
                <li
                  key={page.to}
                  data-glide={page.to}
                  className={cn(
                    'flex h-12 items-center gap-2 rounded-tile border pr-2 pl-1.5 transition-[background-color,border-color,box-shadow] duration-150 max-sm:gap-1 max-sm:pr-1',
                    isHeld
                      ? 'z-10 border-primary/55 bg-surface-high shadow-float'
                      : 'border-border bg-surface-raised',
                  )}
                  // eslint-disable-next-line react/forbid-dom-props -- how far the pointer has taken the row, measured as it moves
                  style={isHeld ? { transform: `translateY(${String(held.offset)}px)` } : undefined}
                >
                  <BlockGrip
                    size="large"
                    label={t('settings.interface.pins.move', 'Move {{name}}', { name: page.label })}
                    hint={t(
                      'settings.interface.pins.moveHint',
                      'Drag to move it, or use the arrow keys',
                    )}
                    onPointerDown={(event) => {
                      onGripDown(event, page.to);
                    }}
                    onKeyDown={(event) => {
                      onGripKey(event, page.to);
                    }}
                  />
                  <span className="flex size-5 shrink-0 items-center justify-center text-foreground-muted">
                    {page.mark(18)}
                  </span>
                  <span className="ml-1 flex min-w-0 grow items-baseline gap-2">
                    <span className="truncate text-ui font-medium text-foreground">
                      {page.label}
                    </span>
                    <span className="shrink-0 text-ui-sm text-foreground-subtle max-sm:hidden">
                      {page.where}
                    </span>
                  </span>
                  <IconButton
                    label={t('settings.interface.pins.remove', 'Unpin {{name}}', {
                      name: page.label,
                    })}
                    onClick={() => {
                      change({ pinnedPages: pinned.filter((to) => to !== page.to) });
                    }}
                  >
                    <AppIcon id="x" size={15} />
                  </IconButton>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <p aria-live="polite" className="sr-only">
        {said}
      </p>
    </SettingsRow>
  );
}
