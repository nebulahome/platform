/**
 * A card a package or an integration draws (ROOT PLAN_INTEGRATIONS_V2.md §5.11).
 *
 * The interface draws the frame - the same cell, border, radius and background as every other
 * card, and its padding unless the card asks for none - and the extension draws what is inside:
 * any React, any CSS, scoped to its own elements (PACKAGES_DOCS.md 6.2). The card is given whose
 * it is, its declared name, its title, its size, its options with their defaults, and whether the
 * dashboard is being edited.
 *
 * The layout keeps an extension's card whether or not the extension is there to draw it: removing
 * a package or an integration, stopping a package, or restoring onto an installation without it
 * leaves a card that says whose it is and why it cannot be drawn, rather than a hole in the grid or
 * a layout that no longer loads. So does a card whose device was removed, with a way to its
 * settings to pick another. The extension's own drawing takes its place once it can draw again.
 */
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import type {
  DashboardExtensionCard,
  DeviceView,
  JsonObject,
  JsonValue,
  PackageCardSize,
  PackageState,
} from '@nebulahome/contracts';
import type { CardProps } from '@nebulahome/package-sdk/ui';
import { AppIcon, Button } from '@nebulahome/ui';

import { ExtensionSlot, type ExtensionSlotProps } from '@/extensions/extension-slot';
import { integrationExtensionOf } from '@/extensions/loader';
import { useInstalledPackages } from '@/extensions/use-packages';
import { useInstalledVendors } from '@/extensions/use-vendors';
import { defineMessage, type Message, text, translate } from '@/i18n/messages';
import { signalled } from '@/lib/signalled';
import { fetchDevices, LIBRARY_QUERY_KEYS } from '@/library/api';
import { CardFrame } from '@/routes/dashboard/cards/card-parts';
import { useCardSample } from '@/routes/dashboard/cards/card-sample';
import type { DeclaredExtensionCard } from '@/routes/dashboard/use-dashboard-data';

/** What an extension's card needs. */
export type ExtensionCardProps = {
  /** The card as the layout stores it. */
  readonly card: DashboardExtensionCard;

  /** Whether the dashboard is being edited: the card is drawn, never used. */
  readonly isEditing?: boolean;

  /** Opens the card's settings in the editor; not given where the dashboard cannot be edited. */
  readonly onEdit?: ((cardId: string) => void) | undefined;
};

/** What each state that is not running says about a package's card. */
const NOT_RUNNING: Readonly<Record<Exclude<PackageState, 'running'>, Message>> = {
  installed: defineMessage(
    'dashboard.cards.extensionCard.hasNotStartedYet',
    '{{name}} has not started yet.',
  ),
  starting: defineMessage('dashboard.cards.extensionCard.isStarting', '{{name}} is starting.'),
  stopped: defineMessage('dashboard.cards.extensionCard.isStopped', '{{name}} is stopped.'),
  failed: defineMessage('dashboard.cards.extensionCard.hasFailed', '{{name}} has failed.'),
  disabled: defineMessage(
    'dashboard.cards.extensionCard.isSwitchedOff',
    '{{name}} is switched off.',
  ),
  'waiting-dependency': defineMessage(
    'dashboard.cards.extensionCard.isWaitingForA',
    '{{name}} is waiting for a package it needs.',
  ),
};

/**
 * The size an extension's card is drawn at, by the cells it covers.
 *
 * @param card - The card.
 * @returns The declared word for it.
 */
export function extensionCardSizeOf(
  card: Pick<DashboardExtensionCard, 'w' | 'h'>,
): PackageCardSize {
  if (card.w === 1 && card.h === 1) {
    return 'small';
  }

  if (card.h === 1) {
    return 'wide';
  }

  return card.h >= 3 ? 'large' : 'medium';
}

/**
 * A card's options as its inspector left them, each one not set given its declared default.
 *
 * @param declared - The card, as its extension declares it.
 * @param options - What the layout stores.
 * @returns The options.
 */
export function extensionCardOptionsOf(
  declared: DeclaredExtensionCard,
  options: JsonObject,
): JsonObject {
  const filled: Record<string, JsonValue> = { ...options };

  for (const field of declared.options) {
    if (filled[field.key] === undefined && 'default' in field && field.default !== undefined) {
      filled[field.key] = field.default;
    }
  }

  return filled;
}

/**
 * Says whether a card's `device` option names a device that is no longer there.
 *
 * @param declared - The card, as its extension declares it.
 * @param options - What the layout stores.
 * @param devices - The house's devices; undefined while they are being read.
 * @returns True when a device it was set to is gone.
 */
export function isDeviceMissing(
  declared: Pick<DeclaredExtensionCard, 'options'>,
  options: JsonObject,
  devices: readonly Pick<DeviceView, 'id'>[] | undefined,
): boolean {
  return (
    devices !== undefined &&
    declared.options.some((field) => {
      const chosen = options[field.key];

      return (
        field.type === 'device' &&
        typeof chosen === 'string' &&
        !devices.some((device) => device.id === chosen)
      );
    })
  );
}

/**
 * What the card says in place of the extension's drawing.
 *
 * @param props - Its title, why, and what can be done.
 * @param props.title - What the card is called.
 * @param props.note - Why it is not drawn.
 * @param props.icon - Whose kind of card it is: a package's, an integration's.
 * @param props.action - What can be done about it, if anything.
 * @returns The card.
 */
function Placeholder(props: {
  readonly title: string;
  readonly note: string;
  readonly icon: 'package' | 'library';
  readonly action?: ReactNode;
}) {
  const { title, note, icon, action } = props;

  return (
    <CardFrame label={title} tone="faint">
      <div className="flex h-full min-w-0 items-center gap-3">
        <span
          aria-hidden="true"
          className="flex size-10 shrink-0 items-center justify-center rounded-tile border border-border bg-surface-raised text-foreground-subtle"
        >
          <AppIcon id={icon} size={18} />
        </span>
        <span className="flex min-w-0 grow flex-col gap-0.5">
          <span className="truncate text-title font-medium tracking-tight">{title}</span>
          <span className="line-clamp-2 text-caption text-foreground-subtle">{note}</span>
        </span>
        {action}
      </div>
    </CardFrame>
  );
}

/** Whose a card is, as far as it can be drawn: the extension, its card, or why neither. */
type Resolved = {
  readonly found: ExtensionSlotProps['found'] | undefined;
  readonly declared: DeclaredExtensionCard | undefined;

  /** Why it cannot be drawn now, or null when it can. */
  readonly why: string | null;
};

/**
 * Finds the package or the integration a card is of, and its card.
 *
 * @param card - The card.
 * @returns Whose, and why it cannot be drawn if it cannot.
 */
function useResolved(card: DashboardExtensionCard): Resolved & {
  readonly canRead: boolean;
  readonly isPending: boolean;
} {
  const isIntegration = card.source.kind === 'integration';
  const packages = useInstalledPackages();
  const vendors = useInstalledVendors(isIntegration);

  if (isIntegration) {
    const vendor = vendors.vendors.find((each) => each.id === card.source.id);
    const declared = vendor?.cards.find((each) => each.id === card.cardId);

    return {
      canRead: vendors.canRead,
      isPending: vendors.isPending,
      found:
        vendor === undefined
          ? undefined
          : { ...integrationExtensionOf(vendor), name: vendor.name, version: vendor.version },
      declared,
      why:
        vendor === undefined
          ? translate(
              'dashboard.cards.extensionCard.isNotInstalled',
              '{{name}} is not installed.',
              {
                name: card.source.id,
              },
            )
          : declared === undefined || vendor.ui === null
            ? translate(
                'dashboard.cards.extensionCard.nameVersionNoLonger',
                '{{name}} {{version}} no longer has this card.',
                { name: vendor.name, version: vendor.version },
              )
            : null,
    };
  }

  const found = packages.packages.find((each) => each.id === card.source.id);
  const declared = found?.ui?.cards.find((each) => each.id === card.cardId);
  let why: string | null = null;

  if (found === undefined) {
    why = translate(
      'dashboard.cards.extensionCard.cardOfThePackageid',
      'A card of the {{packageId}} package, which is not installed.',
      { packageId: card.source.id },
    );
  } else if (found.state !== 'running') {
    why = text(NOT_RUNNING[found.state], { name: found.name });
  } else if (declared === undefined) {
    why = translate(
      'dashboard.cards.extensionCard.nameVersionNoLonger',
      '{{name}} {{version}} no longer has this card.',
      { name: found.name, version: found.version },
    );
  }

  return {
    canRead: packages.canRead,
    isPending: packages.isPending,
    found: found === undefined ? undefined : { kind: 'package', ...found },
    declared,
    why,
  };
}

/**
 * Renders an extension's card.
 *
 * @param props - See {@link ExtensionCardProps}.
 * @returns The card.
 */
export function ExtensionCard(props: ExtensionCardProps) {
  const { t } = useTranslation();

  const { card, isEditing = false, onEdit } = props;
  // Under the samples' source the card is a tile of the Add card catalogue: the extension draws
  // it with sample values, and only a card that declared it can is drawn there at all.
  const isPreview = useCardSample() !== null;
  const { canRead, isPending, found, declared, why } = useResolved(card);
  const devices = useQuery({
    queryKey: LIBRARY_QUERY_KEYS.devices,
    queryFn: signalled(fetchDevices),
  });
  const title = card.title ?? declared?.name ?? `${card.source.id} · ${card.cardId}`;
  const icon = card.source.kind === 'package' ? 'package' : 'library';

  if (!canRead) {
    return (
      <Placeholder
        title={title}
        icon={icon}
        note={
          card.source.kind === 'package'
            ? t(
                'dashboard.cards.extensionCard.packageSCardWhich',
                "A package's card, which your role does not show.",
              )
            : t(
                'dashboard.cards.extensionCard.integrationSCardWhich',
                "An integration's card, which your role does not show.",
              )
        }
      />
    );
  }

  if (isPending) {
    return <Placeholder title={title} icon={icon} note={t('common.loading', 'Loading…')} />;
  }

  if (why !== null || found === undefined || declared === undefined) {
    return <Placeholder title={title} icon={icon} note={why ?? ''} />;
  }

  // A sample's options name no device of this house: it is drawn as it is.
  if (!isPreview && isDeviceMissing(declared, card.options, devices.data)) {
    return (
      <Placeholder
        title={title}
        icon={icon}
        note={t(
          'dashboard.cards.extensionCard.deviceRemoved',
          'The device this card shows was removed.',
        )}
        action={
          onEdit === undefined || isEditing ? undefined : (
            <Button
              variant="ghost"
              size="compact"
              className="shrink-0"
              onClick={() => {
                onEdit(card.id);
              }}
            >
              {t('dashboard.cards.extensionCard.editCard', 'Edit card')}
            </Button>
          )
        }
      />
    );
  }

  return (
    <CardFrame label={title} {...(declared.padding === 'none' ? { className: 'p-0' } : {})}>
      <ExtensionSlot
        found={found}
        className="h-full"
        target={{
          kind: 'card',
          props: {
            source: card.source,
            cardId: card.cardId,
            name: declared.name,
            title: card.title,
            size: extensionCardSizeOf(card),
            // The options are the card's own fields, which its inspector holds to their types.
            options: extensionCardOptionsOf(declared, card.options) as CardProps['options'],
            isEditing,
            isPreview,
          },
        }}
        loading={
          <span className="sr-only">
            {t('dashboard.cards.extensionCard.loadingTitle', 'Loading {{title}}…', { title })}
          </span>
        }
        renderProblem={(message) => (
          <p role="alert" className="line-clamp-4 text-caption text-danger">
            {t(
              'dashboard.cards.extensionCard.nameCouldNotDraw',
              '{{name}} could not draw this card: {{message}}',
              { name: found.name, message },
            )}
          </p>
        )}
      />
    </CardFrame>
  );
}
